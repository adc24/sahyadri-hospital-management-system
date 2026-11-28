import hmac
import re

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy import select

from ..auth import Actor
from ..database import Config, DB
from ..models import Appointment, Notification, Patient, utcnow
from ..schemas import NotificationOut, NotificationSettings, Page, PageRequest
from ..services.notifications import configuration, notification_out
from ..services.records import count, paginated


router = APIRouter(prefix="/notifications", tags=["Notifications"])


class BrevoReport(BaseModel):
    event: str = Field(max_length=30)
    provider_id: str = Field(default="", max_length=180, alias="message-id")
    custom: str = Field(default="", max_length=500, alias="X-Mailin-custom")
    email: str = Field(default="", max_length=254)


class Msg91Report(BaseModel):
    status: str | int
    request_id: str = Field(default="", max_length=180, alias="requestId")
    receipt_key: str = Field(default="", max_length=100, alias="CRQID")
    mobile: str = Field(default="", max_length=20, alias="telNum")


def verify_callback(request, token):
    secret = token.get_secret_value()
    if not secret:
        raise HTTPException(404, "Delivery webhook is disabled.")
    received = request.headers.get("x-sahyadri-delivery-token", "")
    if not hmac.compare_digest(received.encode("utf-8"), secret.encode("utf-8")):
        raise HTTPException(401, "Webhook authentication failed.")


def apply_report(db, channel, receipt, provider_id, recipient, state):
    if not recipient or not state or (not receipt and not provider_id):
        return
    query = select(Notification).where(Notification.channel == channel)
    if receipt:
        query = query.where(Notification.receipt_key == receipt)
    else:
        query = query.where(Notification.provider_id == provider_id)
    matches = db.scalars(query.limit(2).with_for_update()).all()
    if len(matches) != 1:
        return
    row = matches[0]
    if row.status not in ("processing", "accepted", "unknown", "delivery_failed") or (
        row.provider_id and provider_id and row.provider_id != provider_id
    ):
        return
    field = Patient.email if channel == "email" else Patient.mobile
    expected = db.scalar(
        select(field)
        .join(Appointment, Appointment.patient_id == Patient.id)
        .where(Appointment.id == row.appointment_id)
    )
    matches_recipient = (
        expected.lower() == recipient.lower()
        if channel == "email"
        else f"91{expected}" == recipient.removeprefix("+")
    )
    if not matches_recipient:
        return
    row.status = state
    row.failure_code = "delivery_report" if state == "delivery_failed" else None
    row.provider_id = row.provider_id or provider_id or None
    row.updated_at = utcnow()
    db.commit()


@router.post("/webhooks/brevo", status_code=204)
def brevo_report(payload: BrevoReport, request: Request, settings: Config, db: DB):
    verify_callback(request, settings.brevo_webhook_token)
    event = re.sub(r"[^a-z]", "", payload.event.lower())
    state = (
        "delivered"
        if event == "delivered"
        else "delivery_failed"
        if event in ("hardbounce", "blocked", "invalid", "error")
        else None
    )
    receipt = re.search(r"\bsahyadri:([0-9a-f]{32})\b", payload.custom)
    apply_report(
        db,
        "email",
        receipt[1] if receipt else None,
        payload.provider_id,
        payload.email,
        state,
    )


@router.post("/webhooks/msg91", status_code=204)
def msg91_report(payload: Msg91Report, request: Request, settings: Config, db: DB):
    verify_callback(request, settings.msg91_webhook_token)
    status = str(payload.status)
    state = (
        "delivered"
        if status == "1"
        else "delivery_failed"
        if status in ("2", "9", "16", "17", "20", "25")
        else None
    )
    receipt = (
        payload.receipt_key
        if re.fullmatch(r"[0-9a-f]{32}", payload.receipt_key)
        else None
    )
    apply_report(db, "sms", receipt, payload.request_id, payload.mobile, state)


@router.get("/settings", response_model=NotificationSettings)
def notification_configuration(actor: Actor, settings: Config):
    return configuration(settings)


@router.get("", response_model=Page[NotificationOut])
def notification_log(actor: Actor, db: DB, paging: PageRequest = Query()):
    if actor.role != "admin":
        raise HTTPException(403, "Notification logs require administrator access.")
    query = (
        select(Notification)
        .where(
            Notification.status.not_in(
                ("disabled", "not_configured", "partly_configured")
            )
        )
        .order_by(Notification.id.desc())
    )
    return Page[NotificationOut](
        items=[notification_out(n) for n in db.scalars(paginated(query, paging))],
        total=count(db, query),
        page=paging.page,
        limit=paging.limit,
    )
