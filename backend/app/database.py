from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy import MetaData, create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from .config import Settings


class Base(DeclarativeBase):
    metadata = MetaData(
        naming_convention={
            "ix": "ix_%(table_name)s_%(column_0_name)s",
            "uq": "uq_%(table_name)s_%(column_0_name)s",
            "ck": "ck_%(table_name)s_%(constraint_name)s",
            "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
            "pk": "pk_%(table_name)s",
        }
    )


def build_engine(settings: Settings):
    args = {
        "connect_timeout": 8,
        "read_timeout": 15,
        "write_timeout": 15,
        "charset": "utf8mb4",
    }
    if settings.ssl_ca_file:
        args.update(
            ssl_ca=settings.ssl_ca_file,
            ssl_verify_cert=True,
            ssl_verify_identity=True,
        )
    return create_engine(
        settings.database_url.get_secret_value(),
        connect_args=args,
        hide_parameters=True,
        pool_pre_ping=True,
        pool_recycle=300,
        pool_size=5,
        max_overflow=5,
        isolation_level="READ COMMITTED",
    )


def make_sessions(engine):
    return sessionmaker(engine, expire_on_commit=False)


def get_db(request: Request):
    with request.app.state.sessions() as session:
        yield session


def request_settings(request: Request) -> Settings:
    return request.app.state.settings


DB = Annotated[Session, Depends(get_db)]
Config = Annotated[Settings, Depends(request_settings)]
