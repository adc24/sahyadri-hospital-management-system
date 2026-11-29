"""Add patient OTP login and patient sessions.

Revision ID: 0004
Revises: 0003
"""

import sqlalchemy as sa
from alembic import op


revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


MYSQL = {
    "mysql_engine": "InnoDB",
    "mysql_charset": "utf8mb4",
    "mysql_collate": "utf8mb4_unicode_ci",
}


def upgrade():
    op.alter_column(
        "auth_sessions",
        "doctor_id",
        existing_type=sa.String(length=36),
        nullable=True,
    )

    op.add_column(
        "auth_sessions",
        sa.Column("patient_id", sa.String(length=40), nullable=True),
    )
    op.create_foreign_key(
        op.f("fk_auth_sessions_patient_id_patients"),
        "auth_sessions",
        "patients",
        ["patient_id"],
        ["id"],
    )
    op.create_index(
        op.f("ix_auth_sessions_patient_id"),
        "auth_sessions",
        ["patient_id"],
        unique=False,
    )

    op.create_table(
        "patient_login_codes",
        sa.Column("patient_id", sa.String(length=40), nullable=False),
        sa.Column("code_hash", sa.String(length=64), nullable=False),
        sa.Column("expires_at", sa.DateTime(), nullable=False),
        sa.Column("attempts", sa.Integer(), nullable=False),
        sa.Column("sent_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(
            ["patient_id"],
            ["patients.id"],
            name=op.f("fk_patient_login_codes_patient_id_patients"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint(
            "patient_id", name=op.f("pk_patient_login_codes")
        ),
        **MYSQL,
    )
    op.create_index(
        op.f("ix_patient_login_codes_expires_at"),
        "patient_login_codes",
        ["expires_at"],
        unique=False,
    )


def downgrade():
    op.drop_index(
        op.f("ix_patient_login_codes_expires_at"),
        table_name="patient_login_codes",
    )
    op.drop_table("patient_login_codes")

    op.drop_index(
        op.f("ix_auth_sessions_patient_id"),
        table_name="auth_sessions",
    )
    op.drop_constraint(
        op.f("fk_auth_sessions_patient_id_patients"),
        "auth_sessions",
        type_="foreignkey",
    )
    op.drop_column("auth_sessions", "patient_id")

    op.alter_column(
        "auth_sessions",
        "doctor_id",
        existing_type=sa.String(length=36),
        nullable=False,
    )
