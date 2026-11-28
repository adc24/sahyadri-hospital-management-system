"""Operator commands. Run from backend/:  python -m app.manage <command>"""

import argparse
import logging
import secrets
from getpass import getpass
from sys import exit
from uuid import uuid4

from pydantic import TypeAdapter, ValidationError
from sqlalchemy import delete, select
from sqlalchemy.engine import make_url
from sqlalchemy.exc import IntegrityError

from .auth import PASSWORDS, key_hash
from .config import get_settings
from .database import Base, build_engine, make_sessions
from .models import AuthSession, Availability, Doctor, Patient
from .schemas import DoctorAccount, Password

log = logging.getLogger("sahyadri.setup")
UNUSABLE = "!"  # Hash placeholder: the account exists but cannot sign in yet.

# id, name, specialty, qualifications, years, fee, mobile, colour, daily slots (IST)
DOCTORS = [
    (
        "d01",
        "Dr. Anjali Deshpande",
        "General Medicine",
        "MBBS, MD (General Medicine)",
        18,
        650,
        "9000000001",
        "sage",
        "09:00 09:30 10:00 10:30 11:30 14:00 16:00 16:30",
    ),
    (
        "d02",
        "Dr. Rajesh Kulkarni",
        "Cardiology",
        "MBBS, MD, DM (Cardiology)",
        22,
        1000,
        "9000000002",
        "blue",
        "09:30 10:30 11:30 14:30 15:30 16:00",
    ),
    (
        "d03",
        "Dr. Amit Joshi",
        "Orthopaedics",
        "MBBS, MS (Orthopaedics)",
        16,
        800,
        "9000000003",
        "sand",
        "09:00 10:00 10:30 14:00 15:00 16:30",
    ),
    (
        "d04",
        "Dr. Meera Shah",
        "Paediatrics",
        "MBBS, MD (Paediatrics)",
        14,
        650,
        "9000000004",
        "peach",
        "09:30 10:00 11:00 11:30 14:30 16:00",
    ),
    (
        "d05",
        "Dr. Neha Kulkarni",
        "Dermatology",
        "MBBS, MD (Dermatology)",
        12,
        650,
        "9000000005",
        "lavender",
        "09:00 10:30 11:30 14:00 15:00 17:00",
    ),
    (
        "d06",
        "Dr. Sneha Deshmukh",
        "Obstetrics & Gynaecology",
        "MBBS, MS (Obstetrics & Gynaecology)",
        17,
        750,
        "9000000006",
        "sage",
        "10:00 10:30 11:30 14:00 15:00 16:30",
    ),
    (
        "d07",
        "Dr. Rahul Patwardhan",
        "Neurology",
        "MBBS, MD, DM (Neurology)",
        19,
        900,
        "9000000007",
        "blue",
        "09:00 10:00 11:30 14:30 16:00",
    ),
    (
        "d08",
        "Dr. Priya Nair",
        "Ophthalmology",
        "MBBS, MS (Ophthalmology)",
        11,
        600,
        "9000000008",
        "peach",
        "09:30 10:30 11:30 14:00 16:00 17:00",
    ),
    (
        "d09",
        "Dr. Smita Bhosale",
        "Psychiatry",
        "MBBS, MD (Psychiatry)",
        15,
        900,
        "9000000009",
        "lavender",
        "10:30 11:30 14:30 16:00 16:30",
    ),
    (
        "d10",
        "Dr. Suresh Patil",
        "ENT",
        "MBBS, MS (ENT)",
        20,
        600,
        "9000000010",
        "sand",
        "09:30 10:30 11:30 14:30 16:00",
    ),
]


def password_prompt():
    value = getpass("Password (at least 12 characters): ")
    if value != getpass("Repeat password: "):
        exit("Passwords do not match.")
    return TypeAdapter(Password).validate_python(value)


def add_doctor(
    db, data: DoctorAccount, *, doctor_id=None, color="sage", password_hash=None
):
    values = data.model_dump(exclude={"slots", "password"})
    doctor = Doctor(
        **values,
        id=doctor_id or str(uuid4()),
        color=color,
        password_hash=password_hash or PASSWORDS.hash(data.password),
        slots=[Availability(time=slot) for slot in sorted(set(data.slots))],
    )
    db.add(doctor)
    return doctor


def ensure_account(db, doctor_id, account: DoctorAccount, password: str, color="sage"):
    """Create the account if missing; set a password only if none was ever set."""
    existing = db.get(Doctor, doctor_id) or db.scalar(
        select(Doctor).where(Doctor.mobile == account.mobile)
    )
    if existing:
        if existing.password_hash == UNUSABLE and password:
            existing.password_hash = PASSWORDS.hash(password)
            return "activated"
        return None
    add_doctor(
        db,
        account,
        doctor_id=doctor_id,
        color=color,
        password_hash=PASSWORDS.hash(password) if password else UNUSABLE,
    )
    return "created"


def bootstrap(db, settings, doctor_password=None, admin_password=None):
    doctor_password = (
        doctor_password
        if doctor_password is not None
        else settings.doctor_initial_password.get_secret_value()
    )
    admin_password = (
        admin_password
        if admin_password is not None
        else settings.admin_initial_password.get_secret_value()
    )
    changes = {"created": 0, "activated": 0}
    for doctor_id, name, specialty, quals, years, fee, mobile, color, slots in DOCTORS:
        account = DoctorAccount(
            name=name,
            mobile=mobile,
            specialty=specialty,
            qualifications=quals,
            experience=years,
            registration=f"SMH-{doctor_id.upper()}-{mobile[-4:]}",
            fee=fee,
            slots=slots.split(),
            password="x" * 12,
        )
        result = ensure_account(db, doctor_id, account, doctor_password, color)
        if result:
            changes[result] += 1
    if settings.admin_mobile and admin_password:
        account = DoctorAccount(
            name="Hospital Administrator",
            mobile=settings.admin_mobile,
            specialty="Administration",
            qualifications="Hospital administration",
            registration="SMH-ADMIN",
            role="admin",
            password="x" * 12,
        )
        result = ensure_account(db, "admin", account, admin_password)
        if result:
            changes[result] += 1
    db.commit()
    return changes


def reset_test_tables(db, settings):
    if settings.app_env != "test" or not make_url(
        settings.database_url.get_secret_value()
    ).database.endswith("_test"):
        exit(
            "Refusing to reset: requires APP_ENV=test and a database name ending in _test."
        )
    for table in reversed(Base.metadata.sorted_tables):
        db.execute(table.delete())
    db.commit()


def main():
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    parser = argparse.ArgumentParser(
        description="Sahyadri operator commands (run from backend/)."
    )
    commands = parser.add_subparsers(dest="command", required=True)
    setup = commands.add_parser(
        "bootstrap", help="Create the hospital doctor directory if missing."
    )
    setup.add_argument("--test-reset", action="store_true", help=argparse.SUPPRESS)
    create = commands.add_parser(
        "create-doctor", help="Add another doctor or administrator."
    )
    for field in ("name", "mobile", "specialty", "qualifications", "registration"):
        create.add_argument(f"--{field}", required=True)
    create.add_argument("--email")
    create.add_argument("--experience", type=int, default=0)
    create.add_argument("--fee", type=int, default=0)
    create.add_argument("--role", choices=["doctor", "admin"], default="doctor")
    create.add_argument("--slots", nargs="*", default=[])
    commands.add_parser("reset-doctor-password").add_argument("--mobile", required=True)
    commands.add_parser("rotate-patient-key").add_argument(
        "--patient-id", required=True
    )
    args = parser.parse_args()
    settings = get_settings()
    engine = build_engine(settings)
    try:
        with make_sessions(engine)() as db:
            if args.command == "bootstrap":
                if args.test_reset:
                    reset_test_tables(db, settings)
                changes = bootstrap(db, settings)
                log.info(
                    "Doctor directory ready (%s created, %s activated).",
                    changes["created"],
                    changes["activated"],
                )
                if not settings.doctor_initial_password.get_secret_value():
                    log.info(
                        "Doctor sign-in is not active yet: set DOCTOR_INITIAL_PASSWORD and restart."
                    )
            elif args.command == "create-doctor":
                values = vars(args).copy()
                del values["command"]
                doctor = add_doctor(
                    db, DoctorAccount(**values, password=password_prompt())
                )
                db.commit()
                print(f"Account created ({doctor.role}): {doctor.id}")
            elif args.command == "reset-doctor-password":
                doctor = db.scalar(
                    select(Doctor).where(Doctor.mobile == args.mobile).with_for_update()
                )
                if not doctor:
                    exit("Doctor not found.")
                doctor.password_hash = PASSWORDS.hash(password_prompt())
                db.execute(
                    delete(AuthSession).where(AuthSession.doctor_id == doctor.id)
                )
                db.commit()
                print("Password changed and sessions revoked.")
            elif args.command == "rotate-patient-key":
                patient = db.get(Patient, args.patient_id)
                if (
                    not patient
                    or input("Patient identity verified in person? Type yes: ") != "yes"
                ):
                    exit("No change made.")
                new_key = secrets.token_urlsafe(32)
                patient.access_hash = key_hash(new_key)
                db.commit()
                print(
                    f"New booking access code (share securely; not recoverable): {new_key}"
                )
    except ValidationError as exc:
        exit(
            "; ".join(
                f"{'.'.join(map(str, e['loc']))}: {e['msg']}"
                for e in exc.errors(include_input=False)
            )
        )
    except IntegrityError:
        exit("A unique mobile number or registration number is already in use.")
    finally:
        engine.dispose()


if __name__ == "__main__":
    main()
