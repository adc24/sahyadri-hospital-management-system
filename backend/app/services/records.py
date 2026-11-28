from datetime import timezone
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import func, or_, select
from sqlalchemy.orm import lazyload, raiseload

from ..models import Appointment, ConsultationNote, NoteRevision, Patient
from ..schemas import (
    AppointmentOut,
    AppointmentSummary,
    ClinicalOut,
    DoctorOut,
    MedicineOut,
    PatientOut,
    age_on,
    today,
)


def public_id(prefix):
    return f"{prefix}-{uuid4().hex[:20].upper()}"


def iso(dt):
    return dt.replace(tzinfo=timezone.utc)


def doctor_out(doctor):
    names = doctor.name.removeprefix("Dr. ").split()
    return DoctorOut(
        id=doctor.id,
        name=doctor.name,
        initials="".join(p[0] for p in names[:2]).upper(),
        specialty=doctor.specialty,
        qualifications=doctor.qualifications,
        experience=doctor.experience,
        registration=doctor.registration,
        color=doctor.color,
        fee=doctor.fee,
        slots=[s.time for s in doctor.slots],
    )


def patient_age(patient):
    if patient.dob:
        return age_on(patient.dob, today())
    # When only age is known, preserve the recorded age rather than implying an exact birthday.
    return patient.age_at_registration


def patient_out(patient):
    return PatientOut(
        id=patient.id,
        name=patient.name,
        dob=patient.dob,
        age=patient_age(patient),
        gender=patient.gender,
        blood_group=patient.blood_group,
        address=patient.address,
        age_at_registration=patient.age_at_registration,
        mobile=patient.mobile,
        email=patient.email,
        created_at=iso(patient.created_at),
    )


def appointment_summary(a):
    return AppointmentSummary(
        id=a.id,
        patient_id=a.patient_id,
        doctor_id=a.doctor_id,
        name=a.patient.name,
        age=patient_age(a.patient),
        gender=a.patient.gender,
        date=a.date,
        time=a.time,
        status=a.status,
        fee=a.fee,
        created_at=iso(a.created_at),
    )


def clinical_out(note):
    if not note:
        return None
    prescription = note.prescription
    return ClinicalOut(
        version=note.version,
        author_id=note.author_id,
        symptoms=note.symptoms,
        examination=note.examination,
        diagnosis=note.diagnosis,
        treatment=note.treatment.recommendation if note.treatment else "",
        notes=note.notes,
        advice=note.advice,
        follow_up=note.follow_up,
        consultation_date=note.consultation_date,
        updated_at=iso(note.updated_at),
        prescription_id=prescription.id if prescription else None,
        medicines=[
            MedicineOut(
                id=str(m.id),
                name=m.name,
                dosage=m.dosage,
                frequency=m.frequency,
                duration=m.duration,
                instructions=m.instructions,
            )
            for m in prescription.medicines
        ]
        if prescription
        else [],
    )


def appointment_out(a, history=None):
    return AppointmentOut(
        **appointment_summary(a).model_dump(),
        email=a.patient.email,
        mobile=a.patient.mobile,
        reason=a.reason,
        doctor_name=a.doctor.name,
        specialty=a.doctor.specialty,
        registration=a.doctor.registration,
        clinical=clinical_out(a.note),
        history=history or [],
        changes=[
            {
                "event": ch.event,
                "snapshot": ch.snapshot,
                "created_at": iso(ch.created_at),
            }
            for ch in a.changes
        ],
    )


def scope(actor):
    return [] if actor.role == "admin" else [Appointment.doctor_id == actor.id]


def safe_search(text):
    return or_(
        *(
            func.lower(field).contains(text.lower(), autoescape=True)
            for field in (Patient.name, Patient.id, Patient.mobile)
        )
    )


def count(db, statement):
    return (
        db.scalar(select(func.count()).select_from(statement.order_by(None).subquery()))
        or 0
    )


def paginated(statement, query):
    return statement.offset((query.page - 1) * query.limit).limit(query.limit)


def scoped_visit(db, appointment_id, actor, *, writing=False, lock=False):
    if writing and actor.role != "doctor":
        raise HTTPException(
            403, "Only the treating doctor may change a clinical record or appointment."
        )
    statement = select(Appointment).where(
        Appointment.id == appointment_id, *scope(actor)
    )
    if lock:
        statement = statement.options(
            lazyload(Appointment.doctor), lazyload(Appointment.patient)
        ).with_for_update()
    appointment = db.scalar(statement)
    if not appointment:
        raise HTTPException(404, "Appointment not found.")
    return appointment


def public_visit(db, appointment_id, patient):
    visit = db.scalar(
        select(Appointment)
        .where(Appointment.id == appointment_id, Appointment.patient_id == patient.id)
        .options(raiseload(Appointment.note), raiseload(Appointment.changes))
    )
    if not visit:
        raise HTTPException(404, "Appointment not found.")
    return visit


def history_map(db, visits):
    notes = [a.note.id for a in visits if a.note]
    result = {}
    if notes:
        rows = db.scalars(
            select(NoteRevision)
            .where(NoteRevision.note_id.in_(notes))
            .order_by(NoteRevision.version)
        ).all()
        for row in rows:
            result.setdefault(row.note_id, []).append(
                ClinicalOut.model_validate(row.snapshot)
            )
    return result


def history_out(db, visits):
    revisions = history_map(db, visits)
    return [
        appointment_out(a, revisions.get(a.note.id, []) if a.note else [])
        for a in visits
    ]


def patient_with_scope(db, patient_id, actor):
    patient = db.scalar(
        select(Patient).where(
            Patient.id == patient_id,
            select(Appointment.id)
            .where(Appointment.patient_id == Patient.id, *scope(actor))
            .exists(),
        )
    )
    if not patient:
        raise HTTPException(404, "Patient not found.")
    return patient


def last_consultations(db, patient_ids, actor):
    return dict(
        db.execute(
            select(Appointment.patient_id, func.max(ConsultationNote.consultation_date))
            .join(ConsultationNote)
            .where(Appointment.patient_id.in_(patient_ids), *scope(actor))
            .group_by(Appointment.patient_id)
        ).all()
    )
