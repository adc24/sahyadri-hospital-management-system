from fastapi import APIRouter, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.dialects.mysql import insert

from ..auth import Actor, doctor_profile
from ..database import Config, DB
from ..models import (
    Appointment,
    Availability,
    ConsultationNote,
    Doctor,
    Medicine,
    NoteRevision,
    Patient,
    Prescription,
    PrescriptionMedicine,
    PrescriptionRevision,
    Treatment,
    utcnow,
)
from ..schemas import (
    AppointmentOut,
    AvailabilityUpdate,
    ClinicalOut,
    ClinicalWrite,
    DoctorOut,
    DoctorProfile,
    Page,
    PageRequest,
    PatientHistory,
    PatientOut,
    PatientSearch,
    ProfileUpdate,
)
from ..services.documents import prescription_pdf
from ..services.records import (
    appointment_out,
    clinical_out,
    count,
    doctor_out,
    history_map,
    history_out,
    paginated,
    patient_out,
    patient_with_scope,
    public_id,
    safe_search,
    scope,
    scoped_visit,
)
from .booking import log_change


router = APIRouter()


@router.get("/doctors/report-scope", response_model=list[DoctorOut], tags=["Doctors"])
def report_doctors(actor: Actor, db: DB):
    if actor.role != "admin":
        return [doctor_out(actor)]
    doctors = db.scalars(
        select(Doctor).where(Doctor.role == "doctor").order_by(Doctor.name, Doctor.id)
    ).all()
    return [doctor_out(doctor) for doctor in doctors]


@router.put("/doctors/me/profile", response_model=DoctorProfile, tags=["Doctors"])
def profile(data: ProfileUpdate, actor: Actor, db: DB):
    actor.name = data.name
    actor.email = str(data.email).lower() if data.email else None
    actor.qualifications = data.qualifications
    actor.experience = data.experience
    db.commit()
    return doctor_profile(actor)


@router.put("/doctors/me/availability", response_model=DoctorProfile, tags=["Doctors"])
def availability(data: AvailabilityUpdate, actor: Actor, db: DB):
    if actor.role != "doctor":
        raise HTTPException(403, "Administrators do not have a booking schedule.")
    doctor = db.scalar(
        select(Doctor)
        .where(Doctor.id == actor.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    doctor.fee = data.fee
    retain = set(data.slots)
    existing = {slot.time: slot for slot in doctor.slots}
    doctor.slots = [
        existing[t] if t in existing else Availability(time=t) for t in sorted(retain)
    ]
    db.commit()
    return doctor_profile(doctor)


@router.post("/patients/search", response_model=Page[PatientOut], tags=["Patients"])
def patients(data: PatientSearch, actor: Actor, db: DB):
    query = select(Patient).where(
        select(Appointment.id)
        .where(Appointment.patient_id == Patient.id, *scope(actor))
        .exists()
    )
    if data.search:
        query = query.where(safe_search(data.search))
    items = db.scalars(paginated(query.order_by(Patient.name, Patient.id), data)).all()
    return Page[PatientOut](
        items=[patient_out(p) for p in items],
        total=count(db, query),
        page=data.page,
        limit=data.limit,
    )


@router.get("/patients/{patient_id}", response_model=PatientHistory, tags=["Patients"])
def patient_profile(
    patient_id: str, actor: Actor, db: DB, paging: PageRequest = Query()
):
    patient = patient_with_scope(db, patient_id, actor)
    query = select(Appointment).where(
        Appointment.patient_id == patient_id, *scope(actor)
    )
    visits = db.scalars(
        paginated(
            query.order_by(
                Appointment.date.desc(), Appointment.time.desc(), Appointment.id
            ),
            paging,
        )
    ).all()
    return PatientHistory(
        patient=patient_out(patient),
        appointments=history_out(db, visits),
        total=count(db, query),
        page=paging.page,
        limit=paging.limit,
    )


@router.get(
    "/notes/{appointment_id}",
    response_model=AppointmentOut,
    tags=["Consultation notes"],
)
def read_note(appointment_id: str, actor: Actor, db: DB):
    appointment = scoped_visit(db, appointment_id, actor)
    return history_out(db, [appointment])[0]


@router.get("/notes/{appointment_id}/pdf", tags=["Consultation notes"])
def download_note(
    appointment_id: str, actor: Actor, db: DB, settings: Config, inline: bool = False
):
    visit = scoped_visit(db, appointment_id, actor)
    note = clinical_out(visit.note)
    if not note:
        raise HTTPException(404, "Consultation not found.")
    return prescription_pdf(settings, visit, note, inline)


def save_medicines(db, note, entries):
    if not note.prescription and entries:
        note.prescription = Prescription(id=public_id("RX"), medicines=[])
    prescription = note.prescription
    if not prescription:
        return
    names = {
        " ".join(entry.name.casefold().split())[:200]: entry.name for entry in entries
    }
    catalog = {}
    for normalized, name in sorted(names.items()):
        stmt = insert(Medicine).values(name=name, normalized_name=normalized)
        db.execute(stmt.on_duplicate_key_update(id=Medicine.id))
        catalog[normalized] = db.scalar(
            select(Medicine.id).where(Medicine.normalized_name == normalized)
        )
    prescription.medicines = [
        PrescriptionMedicine(
            medicine_id=catalog[" ".join(m.name.casefold().split())[:200]],
            position=i,
            **m.model_dump(),
        )
        for i, m in enumerate(entries)
    ]


@router.put(
    "/notes/{appointment_id}",
    response_model=AppointmentOut,
    tags=["Consultation notes"],
)
def save_note(appointment_id: str, data: ClinicalWrite, actor: Actor, db: DB):
    visit = scoped_visit(db, appointment_id, actor, writing=True, lock=True)
    if visit.status == "Cancelled":
        raise HTTPException(409, "Cancelled visits cannot be edited.")
    note = visit.note
    if (note.version if note else 0) != data.version:
        raise HTTPException(
            409,
            "This record has changed since it was opened. Reopen it before editing.",
        )
    if note:
        previous = clinical_out(note).model_dump(mode="json")
        db.add(
            NoteRevision(
                note_id=note.id,
                editor_id=actor.id,
                version=note.version,
                snapshot=previous,
            )
        )
        if note.prescription:
            db.add(
                PrescriptionRevision(
                    prescription_id=note.prescription.id,
                    editor_id=actor.id,
                    version=note.version,
                    snapshot=previous,
                )
            )
        note.version += 1
    else:
        note = ConsultationNote(
            author_id=actor.id, version=1, consultation_date=visit.date
        )
        visit.note = note
    for field in (
        "symptoms",
        "examination",
        "diagnosis",
        "notes",
        "advice",
        "follow_up",
    ):
        setattr(note, field, getattr(data, field))
    note.updated_at = utcnow()
    if note.treatment:
        note.treatment.recommendation = data.treatment
    elif data.treatment:
        note.treatment = Treatment(recommendation=data.treatment)
    save_medicines(db, note, data.medicines)
    if data.complete and visit.status == "Scheduled":
        visit.status = "Completed"
        log_change(db, visit, "completed", actor)
    db.commit()
    db.expire(visit, ["changes"])
    return appointment_out(visit, history_map(db, [visit]).get(note.id, []))


def saved_prescription(db, appointment_id, actor, revision):
    visit = scoped_visit(db, appointment_id, actor)
    current = clinical_out(visit.note)
    if not current or not current.prescription_id:
        raise HTTPException(404, "Prescription not found.")
    if revision is None or revision == current.version:
        return visit, current
    row = db.scalar(
        select(PrescriptionRevision).where(
            PrescriptionRevision.prescription_id == current.prescription_id,
            PrescriptionRevision.version == revision,
        )
    )
    if not row:
        raise HTTPException(404, "Prescription revision not found.")
    return visit, ClinicalOut.model_validate(row.snapshot)


@router.get(
    "/prescriptions/{appointment_id}",
    response_model=ClinicalOut,
    tags=["Prescriptions"],
)
def get_prescription(
    appointment_id: str,
    actor: Actor,
    db: DB,
    revision: int | None = Query(default=None, ge=1),
):
    return saved_prescription(db, appointment_id, actor, revision)[1]


@router.get(
    "/prescriptions/{appointment_id}/history",
    response_model=Page[ClinicalOut],
    tags=["Prescriptions"],
)
def prescription_history(
    appointment_id: str, actor: Actor, db: DB, paging: PageRequest = Query()
):
    _, note = saved_prescription(db, appointment_id, actor, None)
    query = select(PrescriptionRevision).where(
        PrescriptionRevision.prescription_id == note.prescription_id
    )
    rows = db.scalars(
        paginated(query.order_by(PrescriptionRevision.version.desc()), paging)
    ).all()
    return Page[ClinicalOut](
        items=[ClinicalOut.model_validate(row.snapshot) for row in rows],
        total=count(db, query),
        page=paging.page,
        limit=paging.limit,
    )


@router.get("/prescriptions/{appointment_id}/pdf", tags=["Prescriptions"])
def download_prescription(
    appointment_id: str,
    actor: Actor,
    db: DB,
    settings: Config,
    inline: bool = False,
    revision: int | None = Query(default=None, ge=1),
):
    visit, note = saved_prescription(db, appointment_id, actor, revision)
    return prescription_pdf(settings, visit, note, inline)
