from fastapi import APIRouter, HTTPException
from sqlalchemy import case, func, select

from ..auth import Actor
from ..database import Config, DB
from ..models import (
    Appointment,
    ConsultationNote,
    Patient,
    Prescription,
    PrescriptionMedicine,
    Treatment,
)
from ..schemas import ReportFilter, ReportPage, ReportRow
from ..services.documents import patient_pdf, report_csv, report_pdf
from ..services.records import (
    appointment_out,
    history_out,
    last_consultations,
    paginated,
    patient_out,
    patient_with_scope,
    safe_search,
    scope,
)


router = APIRouter(prefix="/reports", tags=["Medical reporting"])
EXPORT_LIMIT = 1000


def report_query(data, actor):
    query = select(Appointment).join(Patient).where(*scope(actor))
    if data.doctor_id:
        if actor.role != "admin" and data.doctor_id != actor.id:
            raise HTTPException(403, "You may only report on your assigned patients.")
        query = query.where(Appointment.doctor_id == data.doctor_id)
    if data.search:
        query = query.where(safe_search(data.search))
    if data.treatment:
        query = query.where(
            select(ConsultationNote.id)
            .join(Treatment)
            .where(
                ConsultationNote.appointment_id == Appointment.id,
                func.lower(Treatment.recommendation).contains(
                    data.treatment.lower(), autoescape=True
                ),
            )
            .exists()
        )
    if data.medicine:
        query = query.where(
            select(ConsultationNote.id)
            .join(Prescription)
            .join(PrescriptionMedicine)
            .where(
                ConsultationNote.appointment_id == Appointment.id,
                func.lower(PrescriptionMedicine.name).contains(
                    data.medicine.lower(), autoescape=True
                ),
            )
            .exists()
        )
    if data.from_date:
        query = query.where(Appointment.date >= data.from_date)
    if data.to_date:
        query = query.where(Appointment.date <= data.to_date)
    return query.order_by(
        Patient.name, Appointment.date.desc(), Appointment.time.desc(), Appointment.id
    )


def rows(db, visits, actor, data):
    recent = (
        last_consultations(db, [a.patient_id for a in visits], actor) if visits else {}
    )
    result = []
    for visit in visits:
        a = appointment_out(visit)
        note = a.clinical
        if data.group_by == "treatment":
            groups = (
                [note.treatment]
                if note and note.treatment
                else ["No treatment recorded"]
            )
        elif data.group_by == "medicine":
            groups = (
                list(
                    dict.fromkeys(
                        m.name
                        for m in note.medicines
                        if data.medicine.lower() in m.name.lower()
                    )
                )
                if note
                else []
            )
            groups = groups or ["No medicine recorded"]
        else:
            groups = [a.patient_id]
        result.append(
            ReportRow(
                **a.model_dump(),
                last_consultation_date=recent.get(a.patient_id),
                groups=groups,
            )
        )
    return result


@router.post("/search", response_model=ReportPage)
def reports(data: ReportFilter, actor: Actor, db: DB):
    query = report_query(data, actor)
    base = query.order_by(None).subquery()
    completed = case((base.c.status == "Completed", 1), else_=0)
    total, finished, fees = db.execute(
        select(func.count(), func.sum(completed), func.sum(completed * base.c.fee))
    ).one()
    return ReportPage(
        items=rows(db, db.scalars(paginated(query, data)).all(), actor, data),
        total=total,
        page=data.page,
        limit=data.limit,
        completed=finished or 0,
        completed_fees=fees or 0,
    )


@router.post("/export/{kind}")
def export(
    kind: str,
    data: ReportFilter,
    actor: Actor,
    db: DB,
    settings: Config,
    inline: bool = False,
):
    if kind not in ("pdf", "csv"):
        raise HTTPException(404, "Export format not found.")
    visits = db.scalars(report_query(data, actor).limit(EXPORT_LIMIT + 1)).all()
    if len(visits) > EXPORT_LIMIT:
        raise HTTPException(
            413, "Narrow your filters to export at most 1,000 appointments."
        )
    data_rows = rows(db, visits, actor, data)
    return (
        report_csv(data_rows, data.group_by)
        if kind == "csv"
        else report_pdf(settings, data_rows, data.group_by, inline)
    )


@router.get("/patients/{patient_id}/pdf")
def individual_pdf(
    patient_id: str, actor: Actor, db: DB, settings: Config, inline: bool = False
):
    patient = patient_with_scope(db, patient_id, actor)
    visits = db.scalars(
        select(Appointment)
        .where(Appointment.patient_id == patient.id, *scope(actor))
        .order_by(Appointment.date.desc(), Appointment.time.desc(), Appointment.id)
        .limit(EXPORT_LIMIT + 1)
    ).all()
    if len(visits) > EXPORT_LIMIT:
        raise HTTPException(
            413,
            "This history is too large for a single PDF. Use a date-filtered report.",
        )
    return patient_pdf(settings, patient_out(patient), history_out(db, visits), inline)
