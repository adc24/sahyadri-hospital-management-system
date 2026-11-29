
import logging
import re
from datetime import timedelta
from html import escape
from uuid import uuid4

import httpx
from sqlalchemy import delete, select, update

from ..models import Appointment, AuthSession, Notification, Patient, RateLimit, utcnow
from ..schemas import NotificationOut, NotificationSettings
from .records import iso


EVENTS = {
    "registered": "Patient registration complete",
    "booked": "Appointment confirmed",
    "rescheduled": "Appointment rescheduled",
    "cancelled": "Appointment cancelled",
}
BREVO_URL = "https://api.brevo.com/v3/smtp/email"
MSG91_URL = "https://control.msg91.com/api/v5/flow/"
log = logging.getLogger(__name__)


def configure_channel(settings, channel, event=None):
    if channel == "email":
        if not settings.email_enabled:
            return "disabled"
        return (
            "configured"
            if settings.brevo_api_key.get_secret_value() and settings.email_from
            else "not_configured"
        )
    if not settings.sms_enabled:
        return "disabled"
    templates = [
        getattr(settings, f"msg91_{name}_template")
        for name in ([event] if event else EVENTS)
    ]
    if not settings.msg91_auth_key.get_secret_value() or not settings.msg91_sender_id:
        return "not_configured"
    return (
        "configured"
        if all(templates)
        else "partly_configured"
        if any(templates)
        else "not_configured"
    )


def configuration(settings):
    return NotificationSettings(
        email=configure_channel(settings, "email"),
        sms=configure_channel(settings, "sms"),
        email_delivery_reports=bool(settings.brevo_webhook_token.get_secret_value()),
        sms_delivery_reports=bool(settings.msg91_webhook_token.get_secret_value()),
    )


def notification_out(row):
    return NotificationOut(
        id=row.id,
        event=row.event,
        channel=row.channel,
        status=row.status,
        updated_at=iso(row.updated_at),
    )


def enqueue(db, settings, appointment, event):
    payload = {
        "patient": appointment.patient.name,
        "patient_id": appointment.patient_id,
        "doctor": appointment.doctor.name,
        "specialty": appointment.doctor.specialty,
        "date": appointment.date.isoformat(),
        "time": appointment.time,
        "appointment_id": appointment.id,
        "hospital": settings.hospital_name,
        "location": settings.hospital_location,
    }
    for channel in ("email", "sms"):
        config = configure_channel(settings, channel, event)
        db.add(
            Notification(
                appointment_id=appointment.id,
                event=event,
                channel=channel,
                status="pending" if config == "configured" else config,
                payload=payload,
                receipt_key=uuid4().hex,
            )
        )


def email_content(event, data):
    subject = EVENTS[event]
    items = [
        ("Patient", data["patient"]),
        ("Patient ID", data["patient_id"]),
        ("Doctor", data["doctor"]),
        ("Specialization", data["specialty"]),
        ("Date", data["date"]),
        ("Time (IST)", data["time"]),
        ("Appointment ID", data["appointment_id"]),
    ]
    text = "\n".join(
        [
            subject,
            "",
            *(f"{label}: {value}" for label, value in items),
            "",
            data["hospital"],
            data["location"],
        ]
    )
    rows = "".join(
        f'<tr><th align="left" style="padding:9px 14px;color:#49606c">{label}</th>'
        f'<td style="padding:9px 14px">{escape(value)}</td></tr>'
        for label, value in items
    )
    html = f"""<!doctype html><html lang="en"><body style="background:#f3f7f5;margin:0;padding:28px;font-family:Arial,sans-serif;color:#173748">
    <div style="max-width:620px;margin:auto;background:#fff;border:1px solid #dae8e3;border-radius:8px;overflow:hidden">
    <header style="padding:25px;background:#173748;color:white"><strong>{escape(data["hospital"])}</strong></header>
    <main style="padding:26px"><p style="letter-spacing:2px;font-size:11px;color:#09685b">PATIENT SERVICES</p><h1 style="font-size:24px">{subject}</h1>
    <p>Hello {escape(data["patient"])}, here are the details recorded for your visit.</p>
    <table style="width:100%;background:#f1f7f4;border-collapse:collapse">{rows}</table>
    <p style="font-size:12px;padding-top:12px">{escape(data["hospital"])}<br>{escape(data["location"])}</p></main></div></body></html>"""
    return subject, text, html


def send(client, settings, channel, event, data, recipient, receipt_key):
    if channel == "email":
        subject, text, html = email_content(event, data)
        response = client.post(
            BREVO_URL,
            headers={"api-key": settings.brevo_api_key.get_secret_value()},
            json={
                "sender": {"name": data["hospital"], "email": settings.email_from},
                "to": [{"email": recipient}],
                "subject": subject,
                "textContent": text,
                "htmlContent": html,
                **(
                    {"headers": {"X-Mailin-custom": f"sahyadri:{receipt_key}"}}
                    if receipt_key
                    else {}
                ),
            },
        )
        response.raise_for_status()
        provider_id = response.json().get("messageId")
    else:
        response = client.post(
            MSG91_URL,
            headers={"authkey": settings.msg91_auth_key.get_secret_value()},
            json={
                "template_id": getattr(settings, f"msg91_{event}_template"),
                "sender": settings.msg91_sender_id,
                "short_url": "0",
                "recipients": [
                    {
                        "mobiles": f"91{recipient}",
                        "VAR1": data["patient"],
                        "VAR2": data["patient_id"],
                        "VAR3": data["doctor"],
                        "VAR4": data["specialty"],
                        "VAR5": data["date"],
                        "VAR6": data["time"],
                        "VAR7": data["appointment_id"],
                        **({"CRQID": receipt_key} if receipt_key else {}),
                    }
                ],
            },
        )
        response.raise_for_status()
        result = response.json()
        if result.get("type") != "success":
            return "failed", None, "provider_rejected"
        provider_id = result.get("request_id") or result.get("message")
    if not isinstance(provider_id, str) or not re.fullmatch(
        r"[\x21-\x7e]{1,180}", provider_id
    ):
        return (
            ("accepted", None, None)
            if channel == "sms"
            else ("unknown", None, "missing_receipt")
        )
    return "accepted", provider_id, None


def send_patient_login_otp(settings, recipient: str, code: str):
    """Send a patient login verification code through the existing Brevo account."""
    if configure_channel(settings, "email") != "configured":
        raise RuntimeError("Patient login email is not configured.")

    hospital = escape(settings.hospital_name)
    subject = "Your Sahyadri Hospital login verification code"

    text = (
        f"Your patient login verification code is {code}.\n\n"
        "This code expires in 5 minutes. Do not share it with anyone.\n\n"
        f"{settings.hospital_name}"
    )

    html = f"""
    <!doctype html>
    <html>
    <body style="font-family:Arial,sans-serif;color:#173748;padding:24px">
      <h2>{hospital}</h2>
      <h3>Patient Login Verification</h3>
      <p>Your verification code is:</p>
      <h1 style="letter-spacing:8px">{code}</h1>
      <p>This code expires in 5 minutes.</p>
      <p>Do not share this code with anyone.</p>
    </body>
    </html>
    """

    with httpx.Client(
        timeout=8,
        follow_redirects=False,
        trust_env=False,
    ) as client:
        response = client.post(
            BREVO_URL,
            headers={"api-key": settings.brevo_api_key.get_secret_value()},
            json={
                "sender": {
                    "name": settings.hospital_name,
                    "email": settings.email_from,
                },
                "to": [{"email": recipient}],
                "subject": subject,
                "textContent": text,
                "htmlContent": html,
            },
        )
        response.raise_for_status()


def process_one(sessions, settings, client):
    with sessions() as db:
        row = db.scalar(
            select(Notification)
            .where(Notification.status == "pending")
            .order_by(Notification.id)
            .limit(1)
            .with_for_update(skip_locked=True)
        )
        if not row:
            return False
        row.status = "processing"
        row.updated_at = utcnow()
        job_id, channel, event, data, receipt_key = (
            row.id,
            row.channel,
            row.event,
            row.payload,
            row.receipt_key,
        )
        contact = Patient.email if channel == "email" else Patient.mobile
        recipient = db.scalar(
            select(contact)
            .join(Appointment, Appointment.patient_id == Patient.id)
            .where(Appointment.id == row.appointment_id)
        )
        db.commit()

    # Never hold a booking transaction open while waiting for an external service.
    state = configure_channel(settings, channel, event)
    provider_id = failure = None
    if state == "configured":
        try:
            state, provider_id, failure = send(
                client, settings, channel, event, data, recipient, receipt_key
            )
        except httpx.HTTPStatusError as exc:
            state = "unknown" if exc.response.status_code >= 500 else "failed"
            failure = "provider_error"
        except (httpx.HTTPError, ValueError, AttributeError, TypeError):
            state, failure = "unknown", "provider_unavailable"
    with sessions() as db:
        db.execute(
            update(Notification)
            .where(Notification.id == job_id, Notification.status == "processing")
            .values(
                status=state,
                provider_id=provider_id,
                failure_code=failure,
                updated_at=utcnow(),
            )
        )
        db.commit()
    return True


def maintain_outbox(sessions):
    now = utcnow()
    with sessions() as db:
        db.execute(
            update(Notification)
            .where(
                Notification.status == "processing",
                Notification.updated_at < now - timedelta(minutes=5),
            )
            .values(status="unknown", failure_code="interrupted", updated_at=now)
        )
        db.execute(delete(AuthSession).where(AuthSession.expires_at < now))
        db.execute(
            delete(RateLimit).where(RateLimit.expires_at < now - timedelta(minutes=1))
        )
        db.commit()


def run_worker(stop, sessions, settings):
    import time

    maintenance = 0.0
    with httpx.Client(timeout=8, follow_redirects=False, trust_env=False) as client:
        while not stop.is_set():
            try:
                if time.monotonic() >= maintenance:
                    maintain_outbox(sessions)
                    maintenance = time.monotonic() + 300
                if (settings.email_enabled or settings.sms_enabled) and process_one(
                    sessions, settings, client
                ):
                    continue
            except Exception:
                log.warning("Notification worker temporarily unavailable.")
            stop.wait(2)
