import logging
import re
from contextlib import asynccontextmanager
from urllib.parse import urlsplit
from pathlib import Path
from threading import Event, Thread

from alembic.config import Config as AlembicConfig
from alembic.script import ScriptDirectory
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from starlette.concurrency import run_in_threadpool

from . import auth
from .config import Settings, get_settings
from .database import build_engine, make_sessions
from .routes import booking, clinical, notifications, reports
from .services.notifications import run_worker


log = logging.getLogger(__name__)


def prepare_database(settings, sessions, config):
    """Apply migrations and make sure the doctor directory exists (idempotent)."""
    from alembic import command

    from .manage import bootstrap

    try:
        config.attributes.update(settings=settings, skip_logging=True)
        command.upgrade(config, "head")
        with sessions() as db:
            changes = bootstrap(db, settings)
        log.info("Database ready; doctor directory checked (%s).", changes)
    except Exception:
        log.exception("Database preparation failed; /api/health will report it.")


def make_app(settings: Settings | None = None, *, start_worker=True, auto_setup=True):
    settings = settings or get_settings()
    engine = build_engine(settings)
    sessions = make_sessions(engine)
    config = AlembicConfig(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
    expected_revisions = set(ScriptDirectory.from_config(config).get_heads())

    @asynccontextmanager
    async def lifespan(_):
        if auto_setup:
            await run_in_threadpool(prepare_database, settings, sessions, config)
        stop = Event()
        worker = Thread(
            target=run_worker,
            args=(stop, sessions, settings),
            name="notification-outbox",
            daemon=True,
        )
        if start_worker:
            worker.start()
        try:
            yield
        finally:
            stop.set()
            if start_worker:
                await run_in_threadpool(worker.join, 10)
            engine.dispose()

    app = FastAPI(title="Sahyadri Hospital API", version="1.0.0", lifespan=lifespan)
    app.state.settings, app.state.sessions, app.state.engine = (
        settings,
        sessions,
        engine,
    )

    origin_pattern = (
        re.compile(settings.origin_regex) if settings.origin_regex else None
    )

    def origin_allowed(request: Request, origin: str) -> bool:
        if origin in settings.origins:
            return True
        if origin_pattern and origin_pattern.fullmatch(origin):
            return True
        # Same-origin requests proxied by the website host (e.g. Vercel /api rewrite).
        host = urlsplit(origin).netloc.lower()
        forwarded = request.headers.get("x-forwarded-host", "").split(",")[0]
        return bool(host) and host == forwarded.strip().lower()

    @app.middleware("http")
    async def api_safety(request: Request, call_next):
        if request.url.path.startswith("/api/"):
            if request.method not in ("GET", "HEAD", "OPTIONS"):
                origin = request.headers.get("origin")
                if (origin and not origin_allowed(request, origin)) or (
                    not origin
                    and request.headers.get("sec-fetch-site")
                    in ("same-site", "cross-site")
                ):
                    return JSONResponse(
                        {"detail": "This request origin is not allowed."},
                        status_code=403,
                    )
                size = request.headers.get("content-length", "")
                if size.isdigit() and int(size) > 262144:
                    return JSONResponse(
                        {"detail": "Request body is too large."}, status_code=413
                    )
            try:
                response = await call_next(request)
            except SQLAlchemyError:
                log.warning("Database request failed.")
                response = JSONResponse(
                    {"detail": "The database is temporarily unavailable."},
                    status_code=503,
                )
            except Exception:
                log.error("Unexpected API request failure.")
                response = JSONResponse(
                    {"detail": "The request could not be completed."}, status_code=500
                )
            response.headers["Cache-Control"] = "private, no-store"
            response.headers["Referrer-Policy"] = "no-referrer"
            response.headers["X-Content-Type-Options"] = "nosniff"
            return response
        return await call_next(request)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.origins,
        allow_origin_regex=settings.origin_regex,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "OPTIONS"],
        allow_headers=["Content-Type"],
        expose_headers=["Content-Disposition"],
    )

    @app.exception_handler(RequestValidationError)
    async def validation_error(_, exc):
        # Pydantic's default response echoes inputs, which can include passwords and health information.
        fields = [
            {
                "field": ".".join(str(p) for p in error["loc"][1:]),
                "message": error["msg"],
            }
            for error in exc.errors()
        ]
        return JSONResponse(
            {"detail": "Check the form fields and try again.", "fields": fields},
            status_code=422,
        )

    @app.get("/api/health", tags=["Service"])
    def health():
        with engine.connect() as conn:
            migrated = set(
                conn.scalars(text("SELECT version_num FROM alembic_version"))
            )
            conn.execute(text("SELECT 1 FROM patients LIMIT 0"))
        if migrated != expected_revisions:
            return JSONResponse(
                {"status": "unavailable", "database": "not_migrated"}, status_code=503
            )
        return {"status": "ok", "database": "mysql"}

    for router in (
        auth.router,
        booking.router,
        clinical.router,
        reports.router,
        notifications.router,
    ):
        app.include_router(router, prefix="/api")
    return app


def create_app():
    return make_app()
