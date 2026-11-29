import hashlib
import hmac
import ipaddress
from datetime import timedelta, timezone
from functools import lru_cache
from typing import Annotated
from uuid import uuid4

import jwt
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.security import APIKeyCookie
from pwdlib import PasswordHash
from sqlalchemy import case, delete, select
from sqlalchemy.dialects.mysql import insert

from .database import Config, DB
from .models import AuthSession, Doctor, Patient, RateLimit, utcnow
from .schemas import DoctorProfile, Login, PasswordUpdate


router = APIRouter(prefix="/auth", tags=["Authentication"])
AUTH_COOKIE = "sahyadri_access"
PATIENT_COOKIE = "sahyadri_patient"
ISSUER = "sahyadri-hospital"
PASSWORDS = PasswordHash.recommended()
cookie = APIKeyCookie(name=AUTH_COOKIE, auto_error=False)


@lru_cache(maxsize=1)
def dummy_hash():
    return PASSWORDS.hash(uuid4().hex)


def key_hash(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def browser_cookie(response, settings, name, value, max_age):
    response.set_cookie(
        name,
        value,
        max_age=max_age,
        path="/api",
        httponly=True,
        secure=settings.app_env == "production",
        samesite="lax",
    )


def clear_cookie(response, settings, name):
    response.delete_cookie(
        name,
        path="/api",
        httponly=True,
        secure=settings.app_env == "production",
        samesite="lax",
    )


def client_ip(request: Request) -> str:
    # Behind Vercel/Render every request arrives from a proxy; use the visitor address.
    for header in ("x-real-ip", "x-forwarded-for"):
        candidate = request.headers.get(header, "").split(",")[0].strip()
        try:
            return str(ipaddress.ip_address(candidate))
        except ValueError:
            continue
    return request.client.host if request.client else "unknown"


def password_matches(doctor, password: str) -> bool:
    # Accounts created without an initial password ("!") can never sign in.
    if not doctor or doctor.password_hash.startswith("!"):
        PASSWORDS.verify(password, dummy_hash())
        return False
    return PASSWORDS.verify(password, doctor.password_hash)


def throttle(
    db, settings, request: Request, action: str, limit: int, identity: str = ""
):
    # Persist counters across workers. HMAC avoids storing mobile numbers or raw IP addresses.
    source = identity or client_ip(request)
    digest = hmac.new(
        settings.secret_key.get_secret_value().encode(),
        f"{action}:{source}".encode(),
        "sha256",
    ).hexdigest()
    now = utcnow().replace(microsecond=0)
    expiry = now + timedelta(minutes=10)
    expired = RateLimit.expires_at <= now
    statement = insert(RateLimit).values(key=digest, expires_at=expiry, hits=1)
    # MySQL evaluates upsert assignments left to right; test the old expiry before replacing it.
    db.execute(
        statement.on_duplicate_key_update(
            [
                ("hits", case((expired, 1), else_=RateLimit.hits + 1)),
                ("expires_at", case((expired, expiry), else_=RateLimit.expires_at)),
            ]
        )
    )
    hits, resets_at = db.execute(
        select(RateLimit.hits, RateLimit.expires_at).where(RateLimit.key == digest)
    ).one()
    db.commit()
    if hits > limit:
        raise HTTPException(
            429,
            "Too many attempts. Please wait before trying again.",
            headers={
                "Retry-After": str(max(1, int((resets_at - now).total_seconds())))
            },
        )


def claims(token: str | None, settings):
    if not token:
        return None
    try:
        return jwt.decode(
            token,
            settings.secret_key.get_secret_value(),
            algorithms=["HS256"],
            issuer=ISSUER,
            audience="clinical-workspace",
            options={"require": ["exp", "iat", "jti", "sub"]},
        )
    except jwt.InvalidTokenError:
        return None


def current_doctor(
    db: DB, settings: Config, token: Annotated[str | None, Depends(cookie)]
) -> Doctor:
    data = claims(token, settings)
    doctor = None
    if data:
        doctor = db.scalar(
            select(Doctor)
            .join(AuthSession, AuthSession.doctor_id == Doctor.id)
            .where(
                AuthSession.id == data["jti"],
                AuthSession.expires_at > utcnow(),
                Doctor.id == data["sub"],
                Doctor.active.is_(True),
            )
        )
    if not doctor:
        raise HTTPException(401, "Sign in to access the clinical workspace.")
    return doctor


Actor = Annotated[Doctor, Depends(current_doctor)]


def current_patient(db: DB, settings: Config, request: Request) -> Patient:
    token = request.cookies.get(PATIENT_COOKIE, "")
    data = claims(token, settings)

    # New OTP-based patient session.
    if data:
        patient = db.scalar(
            select(Patient)
            .join(AuthSession, AuthSession.patient_id == Patient.id)
            .where(
                AuthSession.id == data["jti"],
                AuthSession.patient_id == data["sub"],
                AuthSession.expires_at > utcnow(),
            )
        )
        if patient:
            return patient

    # Backward compatibility with existing 43-character access keys.
    patient = (
        db.scalar(select(Patient).where(Patient.access_hash == key_hash(token)))
        if len(token) == 43
        else None
    )

    if not patient:
        raise HTTPException(
            401, "Please sign in using your patient ID and email verification code."
        )

    return patient

PatientActor = Annotated[Patient, Depends(current_patient)]


def doctor_profile(doctor):
    from .services.records import doctor_out

    return DoctorProfile(
        **doctor_out(doctor).model_dump(),
        mobile=doctor.mobile,
        email=doctor.email,
        role=doctor.role,
    )


@router.post("/login", response_model=DoctorProfile)
def login(data: Login, db: DB, settings: Config, request: Request, response: Response):
    throttle(db, settings, request, "login-ip", 120)
    throttle(db, settings, request, "login-account", 10, data.mobile)
    doctor = db.scalar(
        select(Doctor)
        .where(Doctor.mobile == data.mobile, Doctor.active.is_(True))
        .with_for_update()
    )
    verified = password_matches(doctor, data.password)
    if not doctor or not verified:
        raise HTTPException(401, "The mobile number or password is incorrect.")
    previous = claims(request.cookies.get(AUTH_COOKIE), settings)
    if previous:
        db.execute(delete(AuthSession).where(AuthSession.id == previous["jti"]))
    issued = utcnow()
    expires = issued + timedelta(minutes=settings.access_token_expire_minutes)
    session_id = str(uuid4())
    db.add(AuthSession(id=session_id, doctor_id=doctor.id, expires_at=expires))
    db.commit()
    token = jwt.encode(
        {
            "sub": doctor.id,
            "jti": session_id,
            "iss": ISSUER,
            "aud": "clinical-workspace",
            "iat": issued.replace(tzinfo=timezone.utc),
            "exp": expires.replace(tzinfo=timezone.utc),
        },
        settings.secret_key.get_secret_value(),
        algorithm="HS256",
    )
    browser_cookie(
        response,
        settings,
        AUTH_COOKIE,
        token,
        settings.access_token_expire_minutes * 60,
    )
    return doctor_profile(doctor)


@router.get("/me", response_model=DoctorProfile)
def me(actor: Actor):
    return doctor_profile(actor)


@router.post("/logout", status_code=204)
def logout(db: DB, settings: Config, request: Request, response: Response):
    data = claims(request.cookies.get(AUTH_COOKIE), settings)
    if data:
        db.execute(delete(AuthSession).where(AuthSession.id == data["jti"]))
        db.commit()
    clear_cookie(response, settings, AUTH_COOKIE)


@router.put("/password", status_code=204)
def change_password(
    data: PasswordUpdate,
    actor: Actor,
    db: DB,
    settings: Config,
    request: Request,
    response: Response,
):
    throttle(db, settings, request, "password-change", 8, actor.id)
    doctor = db.scalar(
        select(Doctor)
        .where(Doctor.id == actor.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if not password_matches(doctor, data.current_password):
        raise HTTPException(400, "The current password is incorrect.")
    if data.new_password == data.current_password:
        raise HTTPException(422, "Choose a different password.")
    doctor.password_hash = PASSWORDS.hash(data.new_password)
    db.execute(delete(AuthSession).where(AuthSession.doctor_id == actor.id))
    db.commit()
    clear_cookie(response, settings, AUTH_COOKIE)
