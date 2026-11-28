from logging.config import fileConfig

from alembic import context
from sqlalchemy.engine import make_url

from app import models  # noqa: F401
from app.config import get_settings
from app.database import Base, build_engine


config = context.config
if config.config_file_name and not config.attributes.get("skip_logging"):
    fileConfig(config.config_file_name)
target_metadata = Base.metadata


def run():
    settings = config.attributes.get("settings") or get_settings()
    if context.is_offline_mode():
        context.configure(
            dialect_name=make_url(
                settings.database_url.get_secret_value()
            ).get_backend_name(),
            target_metadata=target_metadata,
            literal_binds=True,
            dialect_opts={"paramstyle": "named"},
        )
        with context.begin_transaction():
            context.run_migrations()
    else:
        engine = build_engine(settings)
        try:
            with engine.connect() as connection:
                context.configure(
                    connection=connection,
                    target_metadata=target_metadata,
                    compare_type=True,
                )
                with context.begin_transaction():
                    context.run_migrations()
        finally:
            engine.dispose()


run()
