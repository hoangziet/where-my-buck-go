"""PostgreSQL engine and schema."""

import os
from collections.abc import Iterator
from contextlib import contextmanager

from sqlalchemy import (
    JSON,
    URL,
    Boolean,
    Column,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    MetaData,
    Numeric,
    String,
    Table,
    Time,
    UniqueConstraint,
    create_engine,
    event,
    text,
)
from sqlalchemy.engine import Connection, Engine

metadata = MetaData()

users = Table(
    "users", metadata,
    Column("id", String(36), primary_key=True),
    Column("username", String(128), nullable=False, unique=True),
    Column("password_hash", String(512), nullable=False),
    Column("created_at", DateTime(timezone=True), nullable=False),
    Column("salary_pin_hash", String(512), nullable=True),
    Column("salary_unlocked_until", DateTime(timezone=True), nullable=True),
    Column("salary_pin_failures", Integer, nullable=False, default=0, server_default="0"),
    Column("salary_pin_blocked_until", DateTime(timezone=True), nullable=True),
)

sessions = Table(
    "sessions", metadata,
    Column("id", String(36), primary_key=True),
    Column("user_id", String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
    Column("token_digest", LargeBinary(32), nullable=False, unique=True),
    Column("csrf_digest", LargeBinary(32), nullable=False),
    Column("expires_at", DateTime(timezone=True), nullable=False),
    Column("revoked_at", DateTime(timezone=True), nullable=True),
)
Index("ix_sessions_user_id", sessions.c.user_id)

login_attempts = Table(
    "login_attempts", metadata,
    Column("id", String(36), primary_key=True),
    Column("address_digest", LargeBinary(32), nullable=False),
    Column("attempted_at", DateTime(timezone=True), nullable=False),
)
Index("ix_login_attempts_address_time", login_attempts.c.address_digest, login_attempts.c.attempted_at)

transactions = Table(
    "transactions", metadata,
    Column("id", String(36), primary_key=True),
    Column("owner_id", String(36), ForeignKey("users.id"), nullable=False),
    Column("version", Integer, nullable=False),
    Column("amount", Numeric(18, 0), nullable=False),
    Column("currency", String(3), nullable=False),
    Column("direction", String(7), nullable=False),
    Column("description", String(200), nullable=False),
    Column("category", String(20), nullable=False),
    Column("occurred_date", Date, nullable=False),
    Column("occurred_time", Time, nullable=False),
    Column("period", String(10), nullable=False),
    Column("time_source", String(8), nullable=False),
    Column("deleted_at", DateTime(timezone=True)),
    Column("created_at", DateTime(timezone=True), nullable=False),
)
Index("ix_transactions_owner_date", transactions.c.owner_id, transactions.c.occurred_date)
Index(
    "ix_transactions_owner_page",
    transactions.c.owner_id,
    transactions.c.occurred_date.desc(),
    transactions.c.occurred_time.desc(),
    transactions.c.id.desc(),
    postgresql_where=transactions.c.deleted_at.is_(None),
)

transaction_revisions = Table(
    "transaction_revisions", metadata,
    Column("transaction_id", String(36), ForeignKey("transactions.id"), primary_key=True),
    Column("version", Integer, primary_key=True),
    Column("amount", Numeric(18, 0), nullable=False),
    Column("currency", String(3), nullable=False),
    Column("direction", String(7), nullable=False),
    Column("description", String(200), nullable=False),
    Column("category", String(20), nullable=False),
    Column("occurred_date", Date, nullable=False),
    Column("occurred_time", Time, nullable=False),
    Column("period", String(10), nullable=False),
    Column("time_source", String(8), nullable=False),
    Column("deleted_at", DateTime(timezone=True)),
)

proposals = Table(
    "proposals", metadata,
    Column("id", String(36), primary_key=True),
    Column("owner_id", String(36), ForeignKey("users.id"), nullable=False),
    Column("operation", String(8), nullable=False),
    Column("target_id", String(36), ForeignKey("transactions.id")),
    Column("base_version", Integer),
    Column("result_deleted", Boolean, nullable=False),
    Column("version", Integer, nullable=False),
    Column("state", String(10), nullable=False),
    Column("amount", Numeric(18, 0)),
    Column("currency", String(3)),
    Column("direction", String(7)),
    Column("description", String(200)),
    Column("category", String(20)),
    Column("occurred_date", Date),
    Column("occurred_time", Time),
    Column("period", String(10)),
    Column("time_source", String(8)),
    Column("confirmed_transaction_id", String(36), ForeignKey("transactions.id")),
    Column("created_at", DateTime(timezone=True), nullable=False),
)
Index("ix_proposals_owner", proposals.c.owner_id)

evidence = Table(
    "evidence", metadata,
    Column("id", String(36), primary_key=True),
    Column("owner_id", String(36), ForeignKey("users.id"), nullable=False),
    Column("proposal_id", String(36), ForeignKey("proposals.id"), nullable=False),
    Column("transaction_id", String(36), ForeignKey("transactions.id")),
    Column("storage_key", String(36), nullable=False, unique=True),
    Column("sha256_digest", LargeBinary(32), nullable=False),
    Column("kind", String(10), nullable=False),
    Column("image_kind", String(16)),
)
Index("ix_evidence_owner_transaction", evidence.c.owner_id, evidence.c.transaction_id)

idempotency = Table(
    "idempotency", metadata,
    Column("id", String(36), primary_key=True),
    Column("owner_id", String(36), ForeignKey("users.id"), nullable=False),
    Column("key", String(36), nullable=False),
    Column("fingerprint", LargeBinary(32), nullable=False),
    Column("result", JSON, nullable=False),
    UniqueConstraint("owner_id", "key", name="uq_idempotency_owner_key"),
)

chats = Table(
    "chats", metadata,
    Column("id", String(36), primary_key=True),
    Column("owner_id", String(36), ForeignKey("users.id"), nullable=False),
    Column("title", String(200), nullable=False),
    Column("created_at", DateTime(timezone=True), nullable=False),
)
Index("ix_chats_owner_created", chats.c.owner_id, chats.c.created_at)

telegram_connections = Table(
    "telegram_connections", metadata,
    Column("owner_id", String(36), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
    Column("encrypted_bot_token", LargeBinary, nullable=False),
    Column("bot_username", String(64), nullable=False),
    Column("webhook_secret_digest", LargeBinary(32), nullable=False),
    Column("pairing_code_digest", LargeBinary(32), nullable=False),
    Column("pairing_expires_at", DateTime(timezone=True), nullable=False),
    Column("telegram_chat_id", String(64)),
    Column("app_chat_id", String(36)),
    Column("connected_at", DateTime(timezone=True), nullable=False),
)

chat_messages = Table(
    "chat_messages", metadata,
    Column("id", String(36), primary_key=True),
    Column("chat_id", String(36), ForeignKey("chats.id"), nullable=False),
    Column("owner_id", String(36), ForeignKey("users.id"), nullable=False),
    Column("role", String(10), nullable=False),
    Column("text", String(2000), nullable=False),
    Column("evidence_id", String(36), ForeignKey("evidence.id")),
    Column("referenced_transaction_ids", JSON),
    Column("debug_trace", JSON),
    Column("created_at", DateTime(timezone=True), nullable=False),
)
Index("ix_chat_messages_chat", chat_messages.c.chat_id, chat_messages.c.created_at)

pinned_queries = Table(
    "pinned_queries", metadata,
    Column("id", String(36), primary_key=True),
    Column("owner_id", String(36), ForeignKey("users.id"), nullable=False),
    Column("title", String(200), nullable=False),
    Column("start_date", Date, nullable=False),
    Column("end_date", Date, nullable=False),
    Column("created_at", DateTime(timezone=True), nullable=False),
)
Index("ix_pinned_queries_owner", pinned_queries.c.owner_id)


APP_ROLE = "wmbg_app"
OWNER_TABLES = (transactions, proposals, evidence, idempotency, chats, chat_messages, pinned_queries)
_OWNER_MATCH = "owner_id = current_setting('app.user_id', true)"


def install_row_level_security(conn: Connection) -> None:
    """Create the RLS role, grants and owner policies for the tables in the current schema."""
    conn.exec_driver_sql(
        f"DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '{APP_ROLE}') "
        f"THEN CREATE ROLE {APP_ROLE} NOLOGIN; END IF; END $$"
    )
    # On RDS the application login is created by the bootstrap user, so the
    # migrator can be a member without having ADMIN OPTION to re-grant it.
    if not conn.execute(text("SELECT pg_has_role(current_user, :role, 'MEMBER')"),
                        {"role": APP_ROLE}).scalar_one():
        conn.exec_driver_sql(f"GRANT {APP_ROLE} TO CURRENT_USER")
    schema: str = conn.execute(text("SELECT current_schema()")).scalar_one()
    conn.exec_driver_sql(f"GRANT USAGE ON SCHEMA {conn.dialect.identifier_preparer.quote(schema)} TO {APP_ROLE}")
    for table in (*OWNER_TABLES, transaction_revisions):
        conn.exec_driver_sql(f"GRANT SELECT, INSERT, UPDATE, DELETE ON {table.name} TO {APP_ROLE}")
        conn.exec_driver_sql(f"ALTER TABLE {table.name} ENABLE ROW LEVEL SECURITY")
    for table in OWNER_TABLES:
        conn.exec_driver_sql(
            f"CREATE POLICY owner_isolation ON {table.name} USING ({_OWNER_MATCH}) WITH CHECK ({_OWNER_MATCH})"
        )
    # Revisions have no owner column; they are visible only through a visible parent transaction.
    conn.exec_driver_sql(
        "CREATE POLICY owner_isolation ON transaction_revisions USING "
        "(EXISTS (SELECT 1 FROM transactions t WHERE t.id = transaction_revisions.transaction_id))"
    )


def remove_row_level_security(conn: Connection) -> None:
    for table in (*OWNER_TABLES, transaction_revisions):
        conn.exec_driver_sql(f"DROP POLICY IF EXISTS owner_isolation ON {table.name}")
        conn.exec_driver_sql(f"ALTER TABLE {table.name} DISABLE ROW LEVEL SECURITY")
        conn.exec_driver_sql(f"REVOKE ALL ON {table.name} FROM {APP_ROLE}")


@contextmanager
def owner_connection(engine: Engine, owner: str, *, write: bool = False) -> Iterator[Connection]:
    """A transaction that runs as the RLS role and can only see or change ``owner``'s rows."""
    with (engine.begin() if write else engine.connect()) as conn:
        conn.execute(text("SELECT set_config('app.user_id', :owner, true)"), {"owner": owner})
        conn.exec_driver_sql(f"SET LOCAL ROLE {APP_ROLE}")
        yield conn


def engine_for(url: str, *, connect_args: dict[str, str] | None = None) -> Engine:
    if not url.startswith("postgresql+psycopg://"):
        raise ValueError("DATABASE_URL must use postgresql+psycopg://")
    engine = create_engine(url, pool_pre_ping=True, pool_size=2, max_overflow=2,
                           pool_timeout=10, connect_args=connect_args or {})

    @event.listens_for(engine, "before_cursor_execute")
    def capture_sql(_conn: object, _cursor: object, statement: str, parameters: object,
                    _context: object, _executemany: bool) -> None:
        from where_my_buck_go.services.debug_trace import record_sql

        record_sql(statement, parameters)

    return engine


def database_url_from_environment() -> str:
    """Build a safely escaped URL from DB_* components, or use DATABASE_URL."""
    component_names = ("DB_HOST", "DB_NAME", "DB_USER", "DB_PASSWORD")
    if not any(name in os.environ for name in component_names):
        from sqlalchemy.engine import make_url

        url = make_url(os.environ["DATABASE_URL"])
    else:
        missing = [name for name in component_names if not os.environ.get(name)]
        if missing:
            raise ValueError(f"Missing database configuration: {', '.join(missing)}")
        url = URL.create(
            "postgresql+psycopg",
            username=os.environ["DB_USER"],
            password=os.environ["DB_PASSWORD"],
            host=os.environ["DB_HOST"],
            port=int(os.environ.get("DB_PORT", "5432")),
            database=os.environ["DB_NAME"],
        )

    options = {key: os.environ[name] for name, key in (
        ("DB_SSLMODE", "sslmode"), ("DB_SSLROOTCERT", "sslrootcert"),
    ) if os.environ.get(name)}
    url = url.update_query_dict(options)
    if os.environ.get("APP_ENV") == "production" and os.environ.get("EVIDENCE_PROVIDER") == "s3":
        if url.query.get("sslmode") != "verify-full" or not url.query.get("sslrootcert"):
            raise ValueError("AWS production database requires verify-full TLS and an RDS CA certificate")
    return url.render_as_string(hide_password=False)
