import logging
import os
import re
import secrets
import tempfile
from functools import lru_cache
from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine import make_url
from sqlalchemy.exc import ArgumentError


log = logging.getLogger(__name__)
DEV_ORIGIN_REGEX = r"^http://(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=Path(__file__).parents[1] / ".env",
        extra="ignore",
        hide_input_in_errors=True,
    )
    app_env: Literal["development", "test", "production"] = "development"
    secret_key: SecretStr = SecretStr("")
    access_token_expire_minutes: int = Field(default=30, ge=5, le=120)
    database_url: SecretStr
    database_ssl_ca: str = ""
    frontend_url: str = ""
    cors_origins: str = ""
    hospital_name: str = "Sahyadri Multispeciality Hospital"
    hospital_location: str = "Pune, Maharashtra, India"

    doctor_initial_password: SecretStr = SecretStr("")
    admin_mobile: str = ""
    admin_initial_password: SecretStr = SecretStr("")

    email_enabled: bool = False
    brevo_api_key: SecretStr = SecretStr("")
    email_from: str = ""
    brevo_webhook_token: SecretStr = SecretStr("")
    sms_enabled: bool = False
    msg91_auth_key: SecretStr = SecretStr("")
    msg91_sender_id: str = ""
    msg91_registered_template: str = ""
    msg91_booked_template: str = ""
    msg91_rescheduled_template: str = ""
    msg91_cancelled_template: str = ""
    msg91_webhook_token: SecretStr = SecretStr("")

    @field_validator("brevo_webhook_token", "msg91_webhook_token")
    @classmethod
    def validate_webhook_token(cls, value: SecretStr):
        token = value.get_secret_value()
        if token and (len(token) < 32 or len(set(token)) < 12 or not token.isascii()):
            raise ValueError("Webhook tokens must be long random values.")
        return value

    @field_validator("secret_key")
    @classmethod
    def validate_secret(cls, value: SecretStr):
        secret = value.get_secret_value()
        if secret and (
            len(secret) < 32
            or len(set(secret)) < 12
            or secret.lower().startswith(("replace", "change-me"))
        ):
            raise ValueError("SECRET_KEY must be a long random value.")
        return value

    @field_validator("doctor_initial_password", "admin_initial_password")
    @classmethod
    def validate_initial_password(cls, value: SecretStr):
        password = value.get_secret_value()
        if password and not 12 <= len(password) <= 128:
            raise ValueError("Initial passwords must contain 12 to 128 characters.")
        return value

    @field_validator("admin_mobile")
    @classmethod
    def validate_admin_mobile(cls, value: str):
        value = value.strip()
        if value and not re.fullmatch(r"[6-9][0-9]{9}", value):
            raise ValueError("ADMIN_MOBILE must be a 10-digit Indian mobile number.")
        return value

    @field_validator("database_url")
    @classmethod
    def validate_mysql(cls, value: SecretStr):
        try:
            url = make_url(value.get_secret_value())
        except ArgumentError:
            raise ValueError(
                "DATABASE_URL must be a valid MySQL connection URL."
            ) from None
        if url.drivername != "mysql+pymysql" or not url.database:
            raise ValueError("DATABASE_URL must use mysql+pymysql and name a database.")
        if any(key.startswith("ssl") for key in url.query):
            raise ValueError("Use DATABASE_SSL_CA to configure TLS, not URL flags.")
        return value

    @property
    def origins(self) -> list[str]:
        items = [*self.cors_origins.split(","), self.frontend_url]
        if self.app_env != "production":
            items += ["http://localhost:5173", "http://127.0.0.1:5173"]
        return list(dict.fromkeys(i.strip().rstrip("/") for i in items if i.strip()))

    @property
    def origin_regex(self) -> str | None:
        # Allow any local port in development, e.g. when Vite moves to 5174.
        return DEV_ORIGIN_REGEX if self.app_env == "development" else None

    @property
    def ssl_ca_file(self) -> str:
        """Accept either a PEM file path or the PEM text itself."""
        value = self.database_ssl_ca.strip()
        if not value.startswith("-----BEGIN"):
            return value
        return _pem_file(value.replace("\\n", "\n"))

    @model_validator(mode="after")
    def validate_deployment(self):
        if not self.secret_key.get_secret_value():
            if self.app_env == "production":
                raise ValueError("SECRET_KEY is required in production.")
            self.secret_key = SecretStr(secrets.token_urlsafe(48))
            log.warning("SECRET_KEY not set; using a temporary development key.")
        for origin in self.origins:
            url = urlsplit(origin)
            if (
                not url.hostname
                or url.username
                or url.password
                or url.path
                or url.query
                or url.fragment
                or "*" in origin
            ):
                raise ValueError("FRONTEND_URL/CORS_ORIGINS must be exact origins.")
            if url.scheme not in (
                ("https",) if self.app_env == "production" else ("https", "http")
            ):
                raise ValueError("Production origins must use HTTPS.")
        if self.app_env == "production" and not self.origins:
            # Requests forwarded by the website's own /api rewrite still work;
            # direct cross-site calls stay blocked until FRONTEND_URL is set.
            log.warning("FRONTEND_URL is not set; set it to the website address.")
        ca = self.database_ssl_ca.strip()
        if ca and not ca.startswith("-----BEGIN") and not Path(ca).is_file():
            raise ValueError("DATABASE_SSL_CA must be a PEM file path or PEM text.")
        if self.app_env == "production" and not ca:
            raise ValueError("Production MySQL requires DATABASE_SSL_CA.")
        return self


@lru_cache
def _pem_file(pem: str) -> str:
    handle, path = tempfile.mkstemp(prefix="mysql-ca-", suffix=".pem")
    with os.fdopen(handle, "w") as file:
        file.write(pem if pem.endswith("\n") else pem + "\n")
    return path


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
