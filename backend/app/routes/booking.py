
import hashlib
import hmac
import secrets
from datetime import date, datetime, time, timedelta, timezone
from uuid import uuid4

import jwt
from fastapi import APIRouter, HTTPException, Query, Request, Response
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.orm import lazyload, raiseload

from ..auth import (
    Actor,
    ISSUER,
    PATIENT_COOKIE,
    PatientActor,
    browser_cookie,
    clear_cookie,
    key_hash,
    throttle,
)
from ..database import Config, DB
from ..models import (
    Appointment,
    AppointmentChange,
    AuthSession,
    ConsultationNote,
    Doctor,
    Notification,
    Patient,
    PatientLoginCode,
    Prescription,
    utcnow,
)
from ..schemas import (
    IST,
    AppointmentOut,
    BookingOut,
    DoctorOut,
    MoveSlot,
    NewAppointment,
    Overview,
    Page,
    PageRequest,
    PatientAccess,
    PatientOTPVerify,
    PatientSummary,
    Registration,
    VisitSearch,
    age_on,
    today,
)
from ..services.documents import appointment_pdf
from ..services.notifications import (
    enqueue,
    notification_out,
    send_patient_login_otp,
)
from ..services.records import (
    appointment_out,
    appointment_summary,
    count,
    doctor_out,
    paginated,
    patient_with_scope,
    public_id,
    public_visit,
    safe_search,
    scope,
    scoped_visit,
)


router = APIRouter()
PATIENT_COOKIE_AGE = 30 * 24 * 3600
PATIENT_OTP_EXPIRY_MINUTES = 5
PATIENT_OTP_RESEND_SECONDS = 60
PATIENT_OTP_MAX_ATTEMPTS = 5


def otp_hash(settings, patient_id, code):
    secret = settings.secret_key.get_secret_value().encode()
    value = f"patient-login:{patient_id}:{code}".encode()
    return hmac.new(secret, value, hashlib.sha256).hexdigest()


def active_doctor(db, doctor_id, lock=False):
    query = select(Doctor).where(
        Doctor.id == doctor_id, Doctor.active.is_(True), Doctor.role == "doctor"
    )
    doctor = db.scalar(
        query.with_for_update().execution_options(populate_existing=True)
        if lock
        else query
    )
    if not doctor:
        raise HTTPException(404, "Specialist unavailable.")
    return doctor


def in_future(day, slot):
    return datetime.combine(day, time.fromisoformat(slot), IST) > datetime.now(IST)


def require_slot(db, doctor, day, slot, exclude=None):
    if slot not in [entry.time for entry in doctor.slots] or not in_future(day, slot):
        raise HTTPException(409, "This appointment time is no longer available.")
    booked = db.scalar(
        select(Appointment.id).where(
            Appointment.doctor_id == doctor.id,
            Appointment.date == day,
            Appointment.time == slot,
            Appointment.active_slot == 1,
            Appointment.id != (exclude or ""),
        )
    )
    if booked:
        raise HTTPException(
            409, "This appointment time was just booked. Choose a different time."
        )


def commit_booking(db):
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            409,
            "A conflicting registration or appointment exists. Refresh the available times and try again.",
        ) from None
    except OperationalError as exc:
        db.rollback()
        if getattr(exc.orig, "args", (None,))[0] in (1205, 1213):
            raise HTTPException(
                409, "The schedule changed. Refresh the available times and try again."
            ) from None
        raise


def add_visit(db, settings, patient, doctor, data, *, is_new=False, actor=None):
    require_slot(db, doctor, data.date, data.time)
    if not is_new and db.scalar(
        select(Appointment.id).where(
            Appointment.patient_id == patient.id,
            Appointment.date == data.date,
            Appointment.time == data.time,
            Appointment.active_slot == 1,
        )
    ):
        raise HTTPException(
            409, "This patient already has an appointment at that time."
        )
    if data.quoted_fee is not None and data.quoted_fee != doctor.fee:
        raise HTTPException(
            409, "The consultation fee changed. Review the updated fee before booking."
        )
    visit = Appointment(
        id=public_id("APT"),
        patient=patient,
        patient_id=patient.id,
        doctor=doctor,
        doctor_id=doctor.id,
        date=data.date,
        time=data.time,
        reason=data.reason,
        fee=doctor.fee,
        status="Scheduled",
    )
    db.add(visit)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            409,
            "A conflicting registration or appointment exists. Check your details and try again.",
        ) from None
    log_change(db, visit, "booked", actor)
    if is_new:
        enqueue(db, settings, visit, "registered")
    enqueue(db, settings, visit, "booked")
    commit_booking(db)
    return visit


def log_change(db, visit, event, actor=None, previous=None):
    snapshot = {
        "date": visit.date.isoformat(),
        "time": visit.time,
        "status": visit.status,
    }
    if previous:
        snapshot["previous"] = previous
    db.add(
        AppointmentChange(
            appointment_id=visit.id,
            actor_id=actor.id if actor else None,
            event=event,
            snapshot=snapshot,
        )
    )


def booking_out(db, visit, *, access_key=None):
    notifications = db.scalars(
        select(Notification)
        .where(Notification.appointment_id == visit.id)
        .order_by(Notification.id.desc())
        .limit(20)
    ).all()
    return BookingOut(
        appointment=appointment_summary(visit),
        doctor=doctor_out(visit.doctor),
        access_key=access_key,
        notifications=[notification_out(row) for row in reversed(notifications)],
    )


@router.get("/doctors", response_model=list[DoctorOut], tags=["Doctors"])
def doctors(db: DB, day: date | None = Query(default=None, alias="date")):
    if day is not None and not today() <= day <= today() + timedelta(days=90):
        raise HTTPException(422, "Choose a date in the next 90 days.")
    roster = db.scalars(
        select(Doctor)
        .where(Doctor.active.is_(True), Doctor.role == "doctor")
        .order_by(Doctor.created_at, Doctor.id)
    ).all()
    booked = (
        set(
            db.execute(
                select(Appointment.doctor_id, Appointment.time).where(
                    Appointment.date == day, Appointment.active_slot == 1
                )
            ).all()
        )
        if day
        else set()
    )
    result = []
    for doctor in roster:
        public = doctor_out(doctor)
        if day:
            public.slots = [
                t
                for t in public.slots
                if (doctor.id, t) not in booked and in_future(day, t)
            ]
        result.append(public)
    return result


@router.post(
    "/patients/register", response_model=BookingOut, status_code=201, tags=["Patients"]
)
def register(
    data: Registration, db: DB, settings: Config, request: Request, response: Response
):
    throttle(db, settings, request, "register-ip", 40)
    doctor = active_doctor(db, data.appointment.doctor_id, lock=True)
    email = str(data.email).lower()
    if db.scalar(
        select(Patient.id).where(
            or_(Patient.mobile == data.mobile, Patient.email == email)
        )
    ):
        raise HTTPException(
            409,
            "A registration already uses these contact details. Use the returning patient option or contact registration staff.",
        )
    key = secrets.token_urlsafe(32)
    patient = Patient(
        id=public_id("SH"),
        name=data.name,
        mobile=data.mobile,
        email=email,
        dob=data.dob,
        age_at_registration=age_on(data.dob, today()) if data.dob else data.age,
        gender=data.gender,
        blood_group=data.blood_group,
        address=data.address,
        access_hash=key_hash(key),
    )
    visit = add_visit(db, settings, patient, doctor, data.appointment, is_new=True)
    browser_cookie(response, settings, PATIENT_COOKIE, key, PATIENT_COOKIE_AGE)
    return booking_out(db, visit, access_key=key)


@router.post(
    "/patients/access/request-otp",
    tags=["Patients"],
)
def patient_request_otp(
    data: PatientAccess,
    db: DB,
    settings: Config,
    request: Request,
):
    throttle(db, settings, request, "patient-otp-request-ip", 20)
    throttle(
        db,
        settings,
        request,
        "patient-otp-request-identity",
        5,
        f"{data.patient_id}:{str(data.email).lower()}",
    )

    generic_response = {
        "message": "If the details match, a verification code has been sent."
    }

    patient = db.scalar(
        select(Patient).where(
            Patient.id == data.patient_id,
            func.lower(Patient.email) == str(data.email).lower(),
        )
    )

    if not patient:
        return generic_response

    now = utcnow()
    existing = db.scalar(
        select(PatientLoginCode)
        .where(PatientLoginCode.patient_id == patient.id)
        .with_for_update()
    )

    if existing and existing.sent_at > now - timedelta(
        seconds=PATIENT_OTP_RESEND_SECONDS
    ):
        return generic_response

    code = f"{secrets.randbelow(1_000_000):06d}"
    expires_at = now + timedelta(minutes=PATIENT_OTP_EXPIRY_MINUTES)

    if existing:
        existing.code_hash = otp_hash(settings, patient.id, code)
        existing.expires_at = expires_at
        existing.attempts = 0
        existing.sent_at = now
    else:
        db.add(
            PatientLoginCode(
                patient_id=patient.id,
                code_hash=otp_hash(settings, patient.id, code),
                expires_at=expires_at,
                attempts=0,
                sent_at=now,
            )
        )

    db.commit()

    try:
        send_patient_login_otp(settings, patient.email, code)
    except Exception:
        db.query(PatientLoginCode).filter(
            PatientLoginCode.patient_id == patient.id
        ).delete(synchronize_session=False)
        db.commit()
        raise HTTPException(
            503, "Unable to send a verification code right now. Please try again."
        ) from None

    return generic_response


@router.post(
    "/patients/access/verify-otp",
    response_model=PatientSummary,
    tags=["Patients"],
)
def patient_verify_otp(
    data: PatientOTPVerify,
    db: DB,
    settings: Config,
    response: Response,
    request: Request,
):
    throttle(db, settings, request, "patient-otp-verify-ip", 30)
    throttle(
        db,
        settings,
        request,
        "patient-otp-verify-identity",
        10,
        data.patient_id,
    )

    row = db.scalar(
        select(PatientLoginCode)
        .where(PatientLoginCode.patient_id == data.patient_id)
        .with_for_update()
    )

    invalid_message = "The verification code is invalid or has expired."

    if not row:
        raise HTTPException(401, invalid_message)

    now = utcnow()

    if (
        row.expires_at <= now
        or row.attempts >= PATIENT_OTP_MAX_ATTEMPTS
    ):
        db.delete(row)
        db.commit()
        raise HTTPException(401, invalid_message)

    expected_hash = otp_hash(settings, data.patient_id, data.code)

    if not hmac.compare_digest(row.code_hash, expected_hash):
        row.attempts += 1
        if row.attempts >= PATIENT_OTP_MAX_ATTEMPTS:
            db.delete(row)
        db.commit()
        raise HTTPException(401, invalid_message)

    patient = db.get(Patient, data.patient_id)
    if not patient:
        db.delete(row)
        db.commit()
        raise HTTPException(401, invalid_message)

    session_id = str(uuid4())
    expires_at = now + timedelta(seconds=PATIENT_COOKIE_AGE)

    db.add(
        AuthSession(
            id=session_id,
            patient_id=patient.id,
            doctor_id=None,
            expires_at=expires_at,
        )
    )
    db.delete(row)
    db.commit()

    issued_at = datetime.now(timezone.utc)
    token = jwt.encode(
        {
            "sub": patient.id,
            "jti": session_id,
            "iat": issued_at,
            "exp": issued_at + timedelta(seconds=PATIENT_COOKIE_AGE),
            "iss": ISSUER,
            "aud": "clinical-workspace",
        },
        settings.secret_key.get_secret_value(),
        algorithm="HS256",
    )

    browser_cookie(
        response, settings, PATIENT_COOKIE, token, PATIENT_COOKIE_AGE
    )

    return PatientSummary(id=patient.id, name=patient.name)


@router.post("/patients/access/logout", status_code=204, tags=["Patients"])
def patient_logout(settings: Config, response: Response):
    clear_cookie(response, settings, PATIENT_COOKIE)


@router.get("/patients/access", response_model=PatientSummary, tags=["Patients"])
def patient_me(patient: PatientActor):
    return PatientSummary(id=patient.id, name=patient.name)


@router.post(
    "/patients/access/appointments",
    response_model=BookingOut,
    status_code=201,
    tags=["Patients"],
)
def returning_booking(
    data: NewAppointment,
    patient: PatientActor,
    db: DB,
    settings: Config,
    request: Request,
):
    throttle(db, settings, request, "return-book", 12, patient.id)
    doctor = active_doctor(db, data.doctor_id, lock=True)
    return booking_out(db, add_visit(db, settings, patient, doctor, data))


@router.get(
    "/patients/access/appointments", response_model=Page[BookingOut], tags=["Patients"]
)
def my_bookings(db: DB, patient: PatientActor, paging: PageRequest = Query()):
    query = (
        select(Appointment)
        .where(Appointment.patient_id == patient.id)
        .options(raiseload(Appointment.note), raiseload(Appointment.changes))
    )
    visits = db.scalars(
        paginated(
            query.order_by(
                Appointment.date.desc(), Appointment.time.desc(), Appointment.id
            ),
            paging,
        )
    ).all()
    return Page[BookingOut](
        items=[
            BookingOut(appointment=appointment_summary(v), doctor=doctor_out(v.doctor))
            for v in visits
        ],
        total=count(db, query),
        page=paging.page,
        limit=paging.limit,
    )


@router.post(
    "/patients/{patient_id}/appointments",
    response_model=AppointmentOut,
    status_code=201,
    tags=["Appointments"],
)
def staff_booking(
    patient_id: str, data: NewAppointment, actor: Actor, db: DB, settings: Config
):
    if actor.role != "doctor" or actor.id != data.doctor_id:
        raise HTTPException(
            403, "You may only book an appointment in your own schedule."
        )
    patient = patient_with_scope(db, patient_id, actor)
    doctor = active_doctor(db, actor.id, lock=True)
    visit = add_visit(db, settings, patient, doctor, data, actor=actor)
    return appointment_out(visit)


@router.get(
    "/appointments/public/{appointment_id}",
    response_model=BookingOut,
    tags=["Appointments"],
)
def public_booking(appointment_id: str, patient: PatientActor, db: DB):
    return booking_out(db, public_visit(db, appointment_id, patient))


@router.get("/appointments/public/{appointment_id}/pdf", tags=["Appointments"])
def booking_pdf(
    appointment_id: str,
    patient: PatientActor,
    db: DB,
    settings: Config,
    inline: bool = False,
):
    return appointment_pdf(settings, public_visit(db, appointment_id, patient), inline)


def modify_visit(db, settings, visit, data=None, actor=None):
    if data:
        doctor = active_doctor(db, visit.doctor_id, lock=True)
    locked = db.scalar(
        select(Appointment)
        .where(Appointment.id == visit.id)
        .options(
            raiseload(Appointment.note),
            raiseload(Appointment.changes),
            lazyload(Appointment.patient),
            lazyload(Appointment.doctor),
        )
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if locked.status != "Scheduled":
        raise HTTPException(
            409, "Only scheduled appointments can be changed or cancelled."
        )
    if not actor and not in_future(locked.date, locked.time):
        raise HTTPException(
            409, "This appointment has already started. Contact the registration desk."
        )
    previous = {
        "date": locked.date.isoformat(),
        "time": locked.time,
        "status": locked.status,
    }
    if data:
        if data.date == locked.date and data.time == locked.time:
            return locked
        require_slot(db, doctor, data.date, data.time, locked.id)
        locked.date, locked.time = data.date, data.time
        event = "rescheduled"
    else:
        locked.status, locked.active_slot = "Cancelled", None
        event = "cancelled"
    log_change(db, locked, event, actor, previous)
    enqueue(db, settings, locked, event)
    commit_booking(db)
    return locked


@router.put(
    "/appointments/public/{appointment_id}/reschedule",
    response_model=BookingOut,
    tags=["Appointments"],
)
def patient_reschedule(
    appointment_id: str,
    data: MoveSlot,
    patient: PatientActor,
    db: DB,
    settings: Config,
    request: Request,
):
    throttle(db, settings, request, "patient-change", 16, patient.id)
    return booking_out(
        db, modify_visit(db, settings, public_visit(db, appointment_id, patient), data)
    )


@router.post(
    "/appointments/public/{appointment_id}/cancel",
    response_model=BookingOut,
    tags=["Appointments"],
)
def patient_cancel(
    appointment_id: str,
    patient: PatientActor,
    db: DB,
    settings: Config,
    request: Request,
):
    throttle(db, settings, request, "patient-change", 16, patient.id)
    return booking_out(
        db, modify_visit(db, settings, public_visit(db, appointment_id, patient))
    )


@router.post(
    "/appointments/search", response_model=Page[AppointmentOut], tags=["Appointments"]
)
def visit_search(data: VisitSearch, actor: Actor, db: DB):
    if data.doctor_id and actor.role != "admin" and actor.id != data.doctor_id:
        raise HTTPException(403, "You can only view visits in your own schedule.")
    query = select(Appointment).join(Patient).where(*scope(actor))
    if data.doctor_id:
        query = query.where(Appointment.doctor_id == data.doctor_id)
    if data.search:
        query = query.where(safe_search(data.search))
    if data.status:
        query = query.where(Appointment.status == data.status)
    if data.visit_date:
        query = query.where(Appointment.date == data.visit_date)
    if data.record_type == "notes":
        query = query.join(ConsultationNote)
    elif data.record_type == "prescriptions":
        query = query.join(ConsultationNote).join(Prescription)
    items = db.scalars(
        paginated(
            query.order_by(Appointment.date.desc(), Appointment.time, Appointment.id),
            data,
        )
    ).all()
    return Page[AppointmentOut](
        items=[appointment_out(a) for a in items],
        total=count(db, query),
        page=data.page,
        limit=data.limit,
    )


@router.get("/appointments/overview", response_model=Overview, tags=["Appointments"])
def overview(actor: Actor, db: DB):
    groups = dict(
        db.execute(
            select(Appointment.status, func.count())
            .where(*scope(actor))
            .group_by(Appointment.status)
        ).all()
    )
    return Overview(
        today=db.scalar(
            select(func.count())
            .select_from(Appointment)
            .where(
                *scope(actor), Appointment.date == today(), Appointment.active_slot == 1
            )
        ),
        scheduled=groups.get("Scheduled", 0),
        completed=groups.get("Completed", 0),
        patients=db.scalar(
            select(func.count(func.distinct(Appointment.patient_id))).where(
                *scope(actor)
            )
        ),
    )


@router.put(
    "/appointments/{appointment_id}/reschedule", status_code=204, tags=["Appointments"]
)
def staff_reschedule(
    appointment_id: str, data: MoveSlot, actor: Actor, db: DB, settings: Config
):
    modify_visit(
        db, settings, scoped_visit(db, appointment_id, actor, writing=True), data, actor
    )


@router.post(
    "/appointments/{appointment_id}/cancel", status_code=204, tags=["Appointments"]
)
def staff_cancel(appointment_id: str, actor: Actor, db: DB, settings: Config):
    modify_visit(
        db, settings, scoped_visit(db, appointment_id, actor, writing=True), actor=actor
    )
