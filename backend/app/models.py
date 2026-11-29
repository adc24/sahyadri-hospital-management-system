from datetime import date, datetime, timezone

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base


def utcnow():
    return datetime.now(timezone.utc).replace(tzinfo=None)


MYSQL = {
    "mysql_engine": "InnoDB",
    "mysql_charset": "utf8mb4",
    "mysql_collate": "utf8mb4_unicode_ci",
}


class Timestamps:
    created_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, server_default=func.current_timestamp()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime,
        default=utcnow,
        onupdate=utcnow,
        server_default=func.current_timestamp(),
    )


class Doctor(Base, Timestamps):
    __tablename__ = "doctors"
    __table_args__ = (
        CheckConstraint("role IN ('doctor','admin')", name="role"),
        CheckConstraint("fee >= 0", name="fee"),
        MYSQL,
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    name: Mapped[str] = mapped_column(String(100))
    mobile: Mapped[str] = mapped_column(String(10), unique=True)
    email: Mapped[str | None] = mapped_column(String(254))
    password_hash: Mapped[str] = mapped_column(String(255))
    specialty: Mapped[str] = mapped_column(String(120), index=True)
    qualifications: Mapped[str] = mapped_column(String(200))
    experience: Mapped[int] = mapped_column(Integer, default=0)
    registration: Mapped[str] = mapped_column(String(64), unique=True)
    fee: Mapped[int] = mapped_column(Integer, default=0)
    color: Mapped[str] = mapped_column(String(16), default="sage")
    role: Mapped[str] = mapped_column(String(12), default="doctor")
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    slots: Mapped[list["Availability"]] = relationship(
        cascade="all, delete-orphan", lazy="selectin", order_by="Availability.time"
    )


class Availability(Base, Timestamps):
    __tablename__ = "doctor_availability"
    __table_args__ = MYSQL
    doctor_id: Mapped[str] = mapped_column(
        ForeignKey("doctors.id", ondelete="CASCADE"), primary_key=True
    )
    time: Mapped[str] = mapped_column(String(5), primary_key=True)


class Patient(Base, Timestamps):
    __tablename__ = "patients"
    __table_args__ = (
        CheckConstraint("age_at_registration BETWEEN 0 AND 120", name="age"),
        MYSQL,
    )
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    name: Mapped[str] = mapped_column(String(100), index=True)
    mobile: Mapped[str] = mapped_column(String(10), unique=True)
    email: Mapped[str] = mapped_column(String(254), unique=True)
    dob: Mapped[date | None] = mapped_column(Date)
    age_at_registration: Mapped[int] = mapped_column(Integer)
    gender: Mapped[str] = mapped_column(String(24))
    blood_group: Mapped[str] = mapped_column(String(12), default="")
    address: Mapped[str] = mapped_column(String(500))
    access_hash: Mapped[str] = mapped_column(String(64), unique=True)


class Appointment(Base, Timestamps):
    __tablename__ = "appointments"
    __table_args__ = (
        UniqueConstraint(
            "doctor_id",
            "date",
            "time",
            "active_slot",
            name="uq_appointment_active_slot",
        ),
        UniqueConstraint(
            "patient_id", "date", "time", "active_slot", name="uq_patient_active_slot"
        ),
        CheckConstraint(
            "(status = 'Cancelled' AND active_slot IS NULL) OR (status IN ('Scheduled','Completed') AND active_slot IS NOT NULL AND active_slot = 1)",
            name="status_slot",
        ),
        Index("ix_appointment_patient_date", "patient_id", "date"),
        MYSQL,
    )
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    doctor_id: Mapped[str] = mapped_column(
        ForeignKey("doctors.id", ondelete="RESTRICT")
    )
    patient_id: Mapped[str] = mapped_column(
        ForeignKey("patients.id", ondelete="RESTRICT")
    )
    date: Mapped[date] = mapped_column(Date, index=True)
    time: Mapped[str] = mapped_column(String(5))
    reason: Mapped[str] = mapped_column(String(1000), default="")
    fee: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(12), default="Scheduled")
    active_slot: Mapped[int | None] = mapped_column(Integer, default=1)
    patient: Mapped[Patient] = relationship(lazy="joined")
    doctor: Mapped[Doctor] = relationship(lazy="joined")
    note: Mapped["ConsultationNote | None"] = relationship(
        back_populates="appointment", lazy="selectin"
    )
    changes: Mapped[list["AppointmentChange"]] = relationship(
        lazy="selectin", order_by="AppointmentChange.id"
    )


class AppointmentChange(Base, Timestamps):
    __tablename__ = "appointment_changes"
    __table_args__ = MYSQL
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    appointment_id: Mapped[str] = mapped_column(
        ForeignKey("appointments.id"), index=True
    )
    actor_id: Mapped[str | None] = mapped_column(ForeignKey("doctors.id"))
    event: Mapped[str] = mapped_column(String(20))
    snapshot: Mapped[dict] = mapped_column(JSON)


class ConsultationNote(Base, Timestamps):
    __tablename__ = "consultation_notes"
    __table_args__ = MYSQL
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    appointment_id: Mapped[str] = mapped_column(
        ForeignKey("appointments.id", ondelete="RESTRICT"), unique=True
    )
    author_id: Mapped[str] = mapped_column(ForeignKey("doctors.id"))
    version: Mapped[int] = mapped_column(Integer, default=1)
    symptoms: Mapped[str] = mapped_column(Text)
    examination: Mapped[str] = mapped_column(Text)
    diagnosis: Mapped[str] = mapped_column(Text)
    notes: Mapped[str] = mapped_column(Text)
    advice: Mapped[str] = mapped_column(Text)
    follow_up: Mapped[date | None] = mapped_column(Date)
    consultation_date: Mapped[date] = mapped_column(Date)
    appointment: Mapped[Appointment] = relationship(back_populates="note")
    treatment: Mapped["Treatment | None"] = relationship(
        lazy="selectin", cascade="all, delete-orphan"
    )
    prescription: Mapped["Prescription | None"] = relationship(
        lazy="selectin", cascade="all, delete-orphan"
    )


class NoteRevision(Base, Timestamps):
    __tablename__ = "consultation_note_revisions"
    __table_args__ = (
        UniqueConstraint("note_id", "version", name="uq_note_version"),
        MYSQL,
    )
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    note_id: Mapped[int] = mapped_column(
        ForeignKey("consultation_notes.id", ondelete="RESTRICT")
    )
    editor_id: Mapped[str] = mapped_column(ForeignKey("doctors.id"))
    version: Mapped[int] = mapped_column(Integer)
    snapshot: Mapped[dict] = mapped_column(JSON)


class Treatment(Base, Timestamps):
    __tablename__ = "treatments"
    __table_args__ = MYSQL
    note_id: Mapped[int] = mapped_column(
        ForeignKey("consultation_notes.id", ondelete="RESTRICT"), primary_key=True
    )
    recommendation: Mapped[str] = mapped_column(String(500))


class Prescription(Base, Timestamps):
    __tablename__ = "prescriptions"
    __table_args__ = MYSQL
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    note_id: Mapped[int] = mapped_column(
        ForeignKey("consultation_notes.id", ondelete="RESTRICT"), unique=True
    )
    medicines: Mapped[list["PrescriptionMedicine"]] = relationship(
        lazy="selectin",
        cascade="all, delete-orphan",
        order_by="PrescriptionMedicine.position",
    )


class PrescriptionRevision(Base, Timestamps):
    __tablename__ = "prescription_revisions"
    __table_args__ = (
        UniqueConstraint("prescription_id", "version", name="uq_prescription_version"),
        MYSQL,
    )
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    prescription_id: Mapped[str] = mapped_column(
        ForeignKey("prescriptions.id", ondelete="RESTRICT")
    )
    editor_id: Mapped[str] = mapped_column(ForeignKey("doctors.id"))
    version: Mapped[int] = mapped_column(Integer)
    snapshot: Mapped[dict] = mapped_column(JSON)


class Medicine(Base, Timestamps):
    __tablename__ = "medicines"
    __table_args__ = MYSQL
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(150))
    normalized_name: Mapped[str] = mapped_column(String(200), unique=True)


class PrescriptionMedicine(Base, Timestamps):
    __tablename__ = "prescription_medicines"
    __table_args__ = MYSQL
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    prescription_id: Mapped[str] = mapped_column(
        ForeignKey("prescriptions.id", ondelete="RESTRICT"), index=True
    )
    medicine_id: Mapped[int] = mapped_column(ForeignKey("medicines.id"), index=True)
    position: Mapped[int] = mapped_column(Integer)
    name: Mapped[str] = mapped_column(String(150))
    dosage: Mapped[str] = mapped_column(String(100))
    frequency: Mapped[str] = mapped_column(String(100))
    duration: Mapped[str] = mapped_column(String(100))
    instructions: Mapped[str] = mapped_column(String(500), default="")


class Notification(Base, Timestamps):
    __tablename__ = "notifications"
    __table_args__ = (
        Index("ix_notification_queue", "status", "id"),
        Index("ix_notification_appointment", "appointment_id", "created_at"),
        Index("ix_notification_provider", "channel", "provider_id"),
        MYSQL,
    )
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    appointment_id: Mapped[str] = mapped_column(
        ForeignKey("appointments.id", ondelete="RESTRICT")
    )
    channel: Mapped[str] = mapped_column(String(5))
    event: Mapped[str] = mapped_column(String(20))
    status: Mapped[str] = mapped_column(String(24))
    payload: Mapped[dict] = mapped_column(JSON)
    receipt_key: Mapped[str | None] = mapped_column(String(32), unique=True)
    provider_id: Mapped[str | None] = mapped_column(String(180))
    failure_code: Mapped[str | None] = mapped_column(String(32))


class AuthSession(Base, Timestamps):
    __tablename__ = "auth_sessions"
    __table_args__ = MYSQL

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    doctor_id: Mapped[str | None] = mapped_column(
        ForeignKey("doctors.id"), index=True, nullable=True
    )
    patient_id: Mapped[str | None] = mapped_column(
        ForeignKey("patients.id"), index=True, nullable=True
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime, index=True)


class PatientLoginCode(Base):
    __tablename__ = "patient_login_codes"
    __table_args__ = MYSQL

    patient_id: Mapped[str] = mapped_column(
        ForeignKey("patients.id", ondelete="CASCADE"), primary_key=True
    )
    code_hash: Mapped[str] = mapped_column(String(64))
    expires_at: Mapped[datetime] = mapped_column(DateTime, index=True)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    sent_at: Mapped[datetime] = mapped_column(DateTime)

class RateLimit(Base):
    __tablename__ = "rate_limits"
    __table_args__ = MYSQL
    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime, index=True)
    hits: Mapped[int] = mapped_column(Integer)
