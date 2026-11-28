from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from io import BytesIO, StringIO
import csv
import json

import httpx
from fastapi.testclient import TestClient
from pypdf import PdfReader
from sqlalchemy import func, select, update

from app.auth import AUTH_COOKIE, PATIENT_COOKIE
from app.models import AuthSession, Doctor, Notification, Patient, RateLimit, utcnow
from app.schemas import today
from app.services.notifications import BREVO_URL, MSG91_URL, process_one
from conftest import MOBILE, PASSWORD


def day(offset=2):
    return (today() + timedelta(days=offset)).isoformat()


def payload(index=1, doctor="d01", slot="09:00", offset=2, **overrides):
    return {
        "name": f"Test Patient {index}",
        "mobile": f"8100000{index:03d}",
        "email": f"test{index}@example.com",
        "age": 36,
        "gender": "Female",
        "address": "32 Example Street, Pune 411001",
        "consent": True,
        "appointment": {
            "doctorId": doctor,
            "date": day(offset),
            "time": slot,
            "reason": "Assessment visit",
            "quotedFee": 650,
        },
    } | overrides


def register(client, **kwargs):
    response = client.post("/api/patients/register", json=payload(**kwargs))
    assert response.status_code == 201, response.text
    return response.json()


def login(client, doctor="d01"):
    response = client.post(
        "/api/auth/login", json={"mobile": MOBILE[doctor], "password": PASSWORD}
    )
    assert response.status_code == 200, response.text
    assert response.json()["id"] == doctor
    return response


def med(name):
    return {
        "name": name,
        "dosage": "Test dosage",
        "frequency": "Test frequency",
        "duration": "Test duration",
        "instructions": "Assessment only",
    }


def note(version=0, **overrides):
    return {
        "version": version,
        "symptoms": "Sample symptoms",
        "examination": "Exam example",
        "diagnosis": "Example diagnosis",
        "treatment": "Example physiotherapy plan",
        "notes": "Previous consultation notes",
        "advice": "Sample advice",
        "followUp": day(9),
        "medicines": [med("Sample medicine A"), med("Sample medicine B")],
    } | overrides


def assert_pdf(response, *expected):
    assert response.status_code == 200, response.text[:200]
    assert response.content.startswith(b"%PDF-")
    assert response.headers["cache-control"] == "private, no-store"
    document = PdfReader(BytesIO(response.content))
    text = "\n".join(page.extract_text() for page in document.pages)
    for value in expected:
        assert value in text, text


def test_health_validation_duplicate_and_real_storage(client, app):
    assert client.get("/api/health").json() == {"status": "ok", "database": "mysql"}
    assert client.get("/openapi.json").status_code == 200
    for field in ("mobile", "email", "address"):
        missing = payload()
        del missing[field]
        result = client.post("/api/patients/register", json=missing)
        assert result.status_code == 422
        assert result.json()["fields"][0]["field"] == field
    assert (
        client.post(
            "/api/patients/register", json=payload(mobile="1234567890")
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/patients/register", json=payload(email="not-an-email")
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/patients/register", json=payload(dob="2001-01-01")
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/patients/register", json=payload(doctor="missing")
        ).status_code
        == 404
    )
    booking = register(client, age=None, dob="2001-05-10")
    appointment = booking["appointment"]
    assert len(booking["accessKey"]) == 43 and appointment["patientId"].startswith(
        "SH-"
    )
    assert len(booking["notifications"]) == 4 and {
        n["status"] for n in booking["notifications"]
    } == {"disabled"}
    assert "email" not in appointment and "clinical" not in appointment
    assert (
        client.post(
            "/api/patients/register",
            json=payload(index=2, slot="09:30", email="TEST1@example.COM"),
        ).status_code
        == 409
    )
    assert (
        client.post(
            "/api/patients/register",
            json=payload(index=2, slot="09:30", mobile="8100000001"),
        ).status_code
        == 409
    )
    with app.state.sessions() as db:
        patient = db.get(Patient, appointment["patientId"])
        assert (
            patient
            and patient.address.startswith("32 Example Street")
            and str(patient.dob) == "2001-05-10"
        )
        assert patient.access_hash != booking["accessKey"]
        assert db.scalar(select(func.count()).select_from(Patient)) == 1
    assert {"09:30", "10:00"} == set(
        client.get(f"/api/doctors?date={day()}").json()[0]["slots"]
    )
    assert_pdf(
        client.get(f"/api/appointments/public/{appointment['id']}/pdf"),
        appointment["id"],
        appointment["patientId"],
        "Dr. D01",
    )


def test_atomic_concurrent_booking(client, app):
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(
            pool.map(
                lambda i: TestClient(app).post(
                    "/api/patients/register", json=payload(index=i)
                ),
                [1, 2],
            )
        )
    assert sorted(r.status_code for r in results) == [201, 409], [
        r.text for r in results
    ]
    with app.state.sessions() as db:
        assert db.scalar(select(func.count()).select_from(Patient)) == 1
    assert client.get(f"/api/doctors?date={day()}").json()[0]["slots"] == [
        "09:30",
        "10:00",
    ]


def test_public_access_reschedule_cancel_and_repeat_visit(client, app):
    booking = register(client)
    visit = booking["appointment"]["id"]
    path = f"/api/appointments/public/{visit}"
    other = TestClient(app)
    assert other.get(path).status_code == 401
    register(other, index=2, slot="09:30")
    assert other.get(path).status_code == 404
    assert other.post(f"{path}/cancel").status_code == 404
    assert (
        client.put(
            f"{path}/reschedule", json={"date": day(), "time": "09:30"}
        ).status_code
        == 409
    )
    response = client.put(f"{path}/reschedule", json={"date": day(), "time": "10:00"})
    assert response.status_code == 200, response.text
    assert response.json()["appointment"]["time"] == "10:00"
    assert response.json()["notifications"][-1]["event"] == "rescheduled"
    cancelled = client.post(f"{path}/cancel")
    assert cancelled.status_code == 200, cancelled.text
    assert cancelled.json()["appointment"]["status"] == "Cancelled"
    assert cancelled.json()["notifications"][-1]["event"] == "cancelled"
    assert client.post(f"{path}/cancel").status_code == 409
    assert client.post("/api/patients/access/logout").status_code == 204
    assert client.get(path).status_code == 401
    assert PATIENT_COOKIE not in client.cookies
    access = {
        "patientId": booking["appointment"]["patientId"],
        "accessKey": booking["accessKey"],
    }
    assert client.post("/api/patients/access", json=access).status_code == 200
    repeat = client.post(
        "/api/patients/access/appointments",
        json={"doctorId": "d01", "date": day(), "time": "10:00"},
    )
    assert repeat.status_code == 201, repeat.text
    assert repeat.json()["appointment"]["patientId"] == access["patientId"]
    assert repeat.json()["accessKey"] is None
    overlap = client.post(
        "/api/patients/access/appointments",
        json={"doctorId": "d02", "date": day(), "time": "10:00"},
    )
    assert overlap.status_code == 409
    assert client.get("/api/patients/access/appointments").json()["total"] == 2


def test_mobile_login_logout_expiry_and_csrf(client, app):
    assert client.get("/api/auth/me").status_code == 401
    assert (
        client.post(
            "/api/auth/login",
            json={"email": "doctor@example.com", "password": PASSWORD},
        ).status_code
        == 422
    )
    invalid = client.post(
        "/api/auth/login", json={"mobile": MOBILE["d01"], "password": "incorrect"}
    ).json()
    assert "incorrect" not in str(invalid.get("fields", []))
    response = login(client)
    assert (
        "HttpOnly" in response.headers["set-cookie"]
        and "SameSite=lax" in response.headers["set-cookie"]
    )
    assert (
        "password" not in response.text.lower() and "token" not in response.text.lower()
    )
    stale_cookie = client.cookies[AUTH_COOKIE]
    assert (
        client.post(
            "/api/auth/logout", headers={"Origin": "https://untrusted.example.com"}
        ).status_code
        == 403
    )
    assert client.get("/api/auth/me").status_code == 200
    with app.state.sessions() as db:
        assert db.get(Doctor, "d01").password_hash.startswith("$argon2id$")
    assert client.post("/api/auth/logout").status_code == 204
    assert (
        client.get(
            "/api/auth/me", headers={"Cookie": f"{AUTH_COOKIE}={stale_cookie}"}
        ).status_code
        == 401
    )
    login(client)
    with app.state.sessions() as db:
        db.execute(
            update(AuthSession)
            .where(AuthSession.doctor_id == "d01")
            .values(expires_at=utcnow() - timedelta(minutes=1))
        )
        db.commit()
    assert client.get("/api/auth/me").status_code == 401


def test_rate_limit_and_no_sensitive_validation_data(client, app):
    invalid = {"mobile": MOBILE["d02"], "password": "wrong password"}
    for _ in range(10):
        result = client.post("/api/auth/login", json=invalid)
        assert result.status_code == 401
    result = client.post("/api/auth/login", json=invalid)
    assert result.status_code == 429 and "retry-after" in result.headers
    assert "wrong password" not in result.text
    with app.state.sessions() as db:
        db.execute(update(RateLimit).values(expires_at=utcnow() - timedelta(seconds=1)))
        db.commit()
    assert client.post("/api/auth/login", json=invalid).status_code == 401
    result = client.post(
        "/api/auth/login", json={"mobile": "9999999999", "password": "sensitive" * 20}
    )
    assert result.status_code == 422 and "sensitive" not in result.text


def test_doctor_search_scope_notes_prescription_and_histories(client, app):
    appointment = register(client)["appointment"]
    second = register(client, index=2, doctor="d02")["appointment"]
    aid, patient = appointment["id"], appointment["patientId"]
    login(client)
    for text in ("patient 1", patient, "8100000001"):
        result = client.post("/api/patients/search", json={"search": text})
        assert result.status_code == 200, result.text
        assert [p["id"] for p in result.json()["items"]] == [patient]
    assert client.get(f"/api/patients/{second['patientId']}").status_code == 404
    assert client.get(f"/api/notes/{second['id']}").status_code == 404
    assert client.put(f"/api/notes/{second['id']}", json=note()).status_code == 404
    assert (
        client.get(f"/api/reports/patients/{second['patientId']}/pdf").status_code
        == 404
    )
    assert client.get(f"/api/notes/{aid}").json()["clinical"] is None
    saved = client.put(f"/api/notes/{aid}", json=note())
    assert saved.status_code == 200, saved.text
    assert len(saved.json()["clinical"]["medicines"]) == 2
    edited = client.put(
        f"/api/notes/{aid}",
        json=note(
            1,
            diagnosis="Updated diagnosis",
            complete=True,
            medicines=[med("Sample medicine B")],
        ),
    )
    assert edited.status_code == 200, edited.text
    assert (
        edited.json()["status"] == "Completed"
        and edited.json()["clinical"]["version"] == 2
    )
    assert client.put(f"/api/notes/{aid}", json=note(1)).status_code == 409
    assert (
        client.get(f"/api/notes/{aid}").json()["history"][0]["diagnosis"]
        == "Example diagnosis"
    )
    rx = client.get(f"/api/prescriptions/{aid}/history").json()["items"]
    assert rx[0]["version"] == 1 and len(rx[0]["medicines"]) == 2
    assert_pdf(
        client.get(f"/api/prescriptions/{aid}/pdf?revision=1"),
        "Sample medicine A",
        "Sample medicine B",
    )
    assert_pdf(
        client.get(f"/api/prescriptions/{aid}/pdf"),
        "Updated diagnosis",
        "Sample medicine B",
    )
    history = client.get(f"/api/patients/{patient}").json()
    assert history["patient"]["address"] == payload()["address"]
    assert (
        history["appointments"][0]["clinical"]["treatment"]
        == "Example physiotherapy plan"
    )
    assert_pdf(
        client.get(f"/api/reports/patients/{patient}/pdf?inline=true"),
        "Example physiotherapy plan",
        "Previous clinical and prescription version 1",
        "Sample medicine A",
        patient,
    )
    other = TestClient(app)
    login(other, "d02")
    assert other.get(f"/api/prescriptions/{aid}/pdf").status_code == 404
    assert other.get(f"/api/prescriptions/{aid}/history").status_code == 404
    assert (
        other.put(
            f"/api/appointments/{aid}/reschedule",
            json={"date": day(3), "time": "09:00"},
        ).status_code
        == 404
    )


def test_reports_filters_pdf_csv_admin_and_dates(client, app):
    first = register(client, name="=Sample Spreadsheet Formula")["appointment"]
    second = register(client, index=2, doctor="d02", offset=4)["appointment"]
    login(client)
    note_response = client.put(f"/api/notes/{first['id']}", json=note(complete=True))
    assert note_response.status_code == 200, note_response.text
    filters = {
        "medicine": "medicine B",
        "treatment": "physiotherapy",
        "fromDate": day(2),
        "toDate": day(3),
        "groupBy": "medicine",
    }
    response = client.post("/api/reports/search", json=filters)
    assert response.status_code == 200, response.text
    report = response.json()
    assert (
        report["total"] == 1
        and report["completedFees"] == 650
        and report["items"][0]["lastConsultationDate"] == day()
    )
    assert report["items"][0]["groups"] == ["Sample medicine B"]
    assert (
        client.post(
            "/api/reports/search", json=filters | {"medicine": "absent"}
        ).json()["total"]
        == 0
    )
    assert (
        client.post(
            "/api/reports/search", json=filters | {"treatment": "absent"}
        ).json()["total"]
        == 0
    )
    assert (
        client.post("/api/reports/search", json={"doctorId": "d02"}).status_code == 403
    )
    exported = client.post("/api/reports/export/csv", json=filters)
    rows = list(csv.DictReader(StringIO(exported.content.decode("utf-8-sig"))))
    assert len(rows) == 1 and rows[0]["Group"] == "Sample medicine B"
    assert (
        rows[0]["Patient"].startswith("'=")
        and rows[0]["Patient ID"] == first["patientId"]
    )
    assert_pdf(
        client.post("/api/reports/export/pdf", json=filters | {"groupBy": "treatment"}),
        "Example physiotherapy plan",
        first["id"],
    )
    admin = TestClient(app)
    login(admin, "admin")
    assert {d["id"] for d in admin.get("/api/doctors/report-scope").json()} == {
        "d01",
        "d02",
    }
    assert admin.post("/api/reports/search", json={}).json()["total"] == 2
    selected = admin.post("/api/reports/search", json={"doctorId": "d02"}).json()[
        "items"
    ]
    assert [row["id"] for row in selected] == [second["id"]]
    assert admin.put(f"/api/notes/{first['id']}", json=note(1)).status_code == 403


def test_doctor_profile_availability_and_followup(client):
    booking = register(client)["appointment"]
    login(client)
    response = client.put(
        "/api/doctors/me/availability",
        json={"fee": 725, "slots": ["09:00", "09:30", "17:00"]},
    )
    assert response.status_code == 200, response.text
    assert response.json()["fee"] == 725
    assert (
        client.get(f"/api/appointments/public/{booking['id']}").json()["appointment"][
            "fee"
        ]
        == 650
    )
    assert (
        client.put(
            "/api/doctors/me/availability", json={"fee": 725, "slots": ["09:15"]}
        ).status_code
        == 422
    )
    followup = client.post(
        f"/api/patients/{booking['patientId']}/appointments",
        json={"doctorId": "d01", "date": day(3), "time": "17:00"},
    )
    assert followup.status_code == 201, followup.text
    assert followup.json()["fee"] == 725
    profile = client.put(
        "/api/doctors/me/profile",
        json={
            "name": "Dr. Updated",
            "email": "clinician@example.com",
            "qualifications": "Qualifications",
            "experience": 5,
        },
    )
    assert profile.status_code == 200, profile.text
    updated = {"currentPassword": PASSWORD, "newPassword": "Another-Test-Password-62"}
    prior = client.cookies[AUTH_COOKIE]
    assert client.put("/api/auth/password", json=updated).status_code == 204
    assert (
        client.get(
            "/api/auth/me", headers={"Cookie": f"{AUTH_COOKIE}={prior}"}
        ).status_code
        == 401
    )
    assert (
        client.post(
            "/api/auth/login",
            json={"mobile": MOBILE["d01"], "password": updated["newPassword"]},
        ).status_code
        == 200
    )


def test_notifications_email_sms_payload_outcomes_and_failure_isolation(client, app):
    from pydantic import SecretStr

    webhook_email = "Test-Only-Brevo-Callback-Key-9-A35fL"
    webhook_sms = "Test-Only-MSG91-Callback-Key-3-Z7eK"
    config = app.state.settings.model_copy(
        update={
            "email_enabled": True,
            "brevo_api_key": app.state.settings.secret_key,
            "email_from": "sender@example.com",
            "brevo_webhook_token": SecretStr(webhook_email),
            "msg91_webhook_token": SecretStr(webhook_sms),
            "sms_enabled": True,
            "msg91_auth_key": app.state.settings.secret_key,
            "msg91_sender_id": "SHCARE",
            "msg91_registered_template": "register-template",
            "msg91_booked_template": "book-template",
            "msg91_rescheduled_template": "move-template",
            "msg91_cancelled_template": "cancel-template",
        }
    )
    app.state.settings = config
    source = payload(name="Fictional <patient>")
    result = client.post("/api/patients/register", json=source)
    assert result.status_code == 201, result.text
    booking = result.json()
    aid = booking["appointment"]["id"]
    assert {n["status"] for n in booking["notifications"]} == {"pending"}
    calls = []

    def delivery(req):
        data = json.loads(req.content)
        calls.append((str(req.url), data))
        if str(req.url) == BREVO_URL:
            assert req.headers["api-key"] == config.secret_key.get_secret_value()
            assert (
                "Fictional &lt;patient&gt;" in data["htmlContent"]
                and aid in data["htmlContent"]
            )
            assert data["to"] == [{"email": source["email"]}]
            return httpx.Response(
                201, json={"messageId": f"<mock-receipt-{len(calls)}>"}
            )
        assert (
            str(req.url) == MSG91_URL
            and req.headers["authkey"] == config.secret_key.get_secret_value()
        )
        recipient = data["recipients"][0]
        assert (
            recipient["mobiles"] == f"91{source['mobile']}" and recipient["VAR7"] == aid
        )
        return (
            httpx.Response(200, json={"type": "success", "message": "sms-receipt"})
            if data["template_id"] == "register-template"
            else httpx.Response(200, json={"type": "error"})
        )

    with httpx.Client(transport=httpx.MockTransport(delivery)) as outbound:
        while process_one(app.state.sessions, config, outbound):
            pass
    assert len(calls) == 4
    status = client.get(f"/api/appointments/public/{aid}").json()["notifications"]
    assert {(n["channel"], n["event"], n["status"]) for n in status} == {
        ("email", "registered", "accepted"),
        ("sms", "registered", "accepted"),
        ("email", "booked", "accepted"),
        ("sms", "booked", "failed"),
    }
    mail_event = {
        "event": "delivered",
        "message-id": "<mock-receipt-1>",
        "email": source["email"],
        "X-Mailin-custom": calls[0][1]["headers"]["X-Mailin-custom"],
    }
    sms_event = {
        "status": "2",
        "requestId": "sms-receipt",
        "telNum": f"91{source['mobile']}",
        "CRQID": calls[1][1]["recipients"][0]["CRQID"],
    }
    callback = "/api/notifications/webhooks/"
    assert client.post(callback + "brevo", json=mail_event).status_code == 401
    assert (
        client.post(
            callback + "msg91",
            json=sms_event,
            headers={"X-Sahyadri-Delivery-Token": webhook_email},
        ).status_code
        == 401
    )
    assert (
        client.post(
            callback + "brevo",
            json=mail_event | {"email": "different@example.com"},
            headers={"X-Sahyadri-Delivery-Token": webhook_email},
        ).status_code
        == 204
    )
    assert (
        client.get(f"/api/appointments/public/{aid}").json()["notifications"][0][
            "status"
        ]
        == "accepted"
    )
    assert (
        client.post(
            callback + "brevo",
            json=mail_event,
            headers={"X-Sahyadri-Delivery-Token": webhook_email},
        ).status_code
        == 204
    )
    assert (
        client.post(
            callback + "msg91",
            json=sms_event,
            headers={"X-Sahyadri-Delivery-Token": webhook_sms},
        ).status_code
        == 204
    )
    assert (
        client.post(
            callback + "brevo",
            json=mail_event | {"event": "hard_bounce"},
            headers={"X-Sahyadri-Delivery-Token": webhook_email},
        ).status_code
        == 204
    )
    delivered = client.get(f"/api/appointments/public/{aid}").json()["notifications"]
    assert (
        delivered[0]["status"] == "delivered"
        and delivered[1]["status"] == "delivery_failed"
    )
    assert (
        client.get(f"/api/appointments/public/{aid}").json()["appointment"]["status"]
        == "Scheduled"
    )
    assert (
        client.put(
            f"/api/appointments/public/{aid}/reschedule",
            json={"date": day(3), "time": "09:00"},
        ).status_code
        == 200
    )
    assert client.post(f"/api/appointments/public/{aid}/cancel").status_code == 200
    with app.state.sessions() as db:
        assert {"registered", "booked", "rescheduled", "cancelled"} == set(
            db.scalars(select(Notification.event))
        )
    login(client)
    assert client.get("/api/notifications/settings").json() == {
        "email": "configured",
        "sms": "configured",
        "emailDeliveryReports": True,
        "smsDeliveryReports": True,
    }
    assert client.get("/api/notifications").status_code == 403


def test_enabled_without_credentials_is_honest(client, app):
    app.state.settings = app.state.settings.model_copy(
        update={"email_enabled": True, "sms_enabled": True}
    )
    booking = register(client)
    assert {n["status"] for n in booking["notifications"]} == {"not_configured"}
    result = client.post(
        "/api/notifications/webhooks/brevo", json={"event": "delivered"}
    )
    assert result.status_code == 404


def test_bootstrap_creates_directory_and_activates_passwords(app, settings):
    from app.manage import DOCTORS, bootstrap

    with app.state.sessions() as db:
        for table in ("d01", "d02", "admin"):
            db.delete(db.get(Doctor, table))
        db.commit()
        # First deploy without a password: directory exists, nobody can sign in.
        assert bootstrap(db, settings, "", "") == {"created": 10, "activated": 0}
        assert bootstrap(db, settings, "", "") == {"created": 0, "activated": 0}
    client = TestClient(app)
    listed = client.get("/api/doctors").json()
    assert len(listed) == len(DOCTORS) == 10 and all(d["slots"] for d in listed)
    secret = "Initial-Doctor-Password-58"
    assert (
        client.post(
            "/api/auth/login", json={"mobile": "9000000003", "password": secret}
        ).status_code
        == 401
    )
    with app.state.sessions() as db:
        assert bootstrap(db, settings, secret, "")["activated"] == 10
        assert bootstrap(db, settings, "Another-Password-Value-9", "")["activated"] == 0
    assert (
        client.post(
            "/api/auth/login", json={"mobile": "9000000003", "password": secret}
        ).status_code
        == 200
    )


def test_mobile_formats_and_proxied_origin(client):
    booking = client.post(
        "/api/patients/register", json=payload(mobile="+91 81000 00001")
    )
    assert booking.status_code == 201, booking.text
    second = payload(index=2, slot="09:30")
    blocked = client.post(
        "/api/patients/register",
        json=second,
        headers={"Origin": "https://hospital.example.org"},
    )
    assert blocked.status_code == 403
    proxied = client.post(
        "/api/patients/register",
        json=second,
        headers={
            "Origin": "https://hospital.example.org",
            "X-Forwarded-Host": "hospital.example.org",
        },
    )
    assert proxied.status_code == 201, proxied.text
