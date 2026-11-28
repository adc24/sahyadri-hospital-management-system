import os
import secrets
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy.engine import make_url

from app.config import Settings
from app.manage import add_doctor, reset_test_tables
from app.main import make_app
from app.schemas import DoctorAccount


PASSWORD = "Test-Only-Doctor-Password-47"
MOBILE = {"d01": "9000000001", "d02": "9000000002", "admin": "9000000099"}


@pytest.fixture(scope="session")
def settings():
    url = os.environ.get("TEST_DATABASE_URL", "")
    if not url or not (make_url(url).database or "").endswith("_test"):
        pytest.fail(
            "Set TEST_DATABASE_URL to a dedicated MySQL database ending in _test. See README.md."
        )
    config = Settings(
        _env_file=None,
        app_env="test",
        secret_key=secrets.token_urlsafe(48),
        database_url=url,
        cors_origins="http://localhost:5173",
        email_enabled=False,
        sms_enabled=False,
    )
    options = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
    options.attributes.update(settings=config, skip_logging=True)
    command.upgrade(options, "head")
    return config


@pytest.fixture
def app(settings):
    api = make_app(settings, start_worker=False, auto_setup=False)
    with api.state.sessions() as db:
        reset_test_tables(db, settings)
        for key, mobile in MOBILE.items():
            add_doctor(
                db,
                DoctorAccount(
                    name=f"Dr. {key.upper()}"
                    if key != "admin"
                    else "Test Administrator",
                    mobile=mobile,
                    password=PASSWORD,
                    specialty="General medicine",
                    qualifications="Assessment qualification",
                    registration=f"TEST-{key}",
                    role="admin" if key == "admin" else "doctor",
                    fee=650,
                    slots=["09:00", "09:30", "10:00"],
                ),
                doctor_id=key,
            )
        db.commit()
    yield api
    api.state.engine.dispose()


@pytest.fixture
def client(app):
    with TestClient(app) as client:
        yield client
