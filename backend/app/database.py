import uuid
from collections.abc import Generator

from sqlalchemy import create_engine, event, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import Settings, get_settings


class Base(DeclarativeBase):
    pass


def make_engine(settings: Settings | None = None) -> Engine:
    cfg = settings or get_settings()
    kwargs: dict[str, object] = {"pool_pre_ping": True}
    if cfg.database_url.startswith("sqlite"):
        kwargs["connect_args"] = {"check_same_thread": False}
    else:
        kwargs["pool_size"] = cfg.db_pool_size
        kwargs["max_overflow"] = cfg.db_max_overflow
        kwargs["pool_timeout"] = cfg.db_pool_timeout_seconds
        kwargs["pool_recycle"] = cfg.db_pool_recycle_seconds
    engine = create_engine(cfg.database_url, **kwargs)
    if cfg.database_url.startswith("sqlite"):

        @event.listens_for(engine, "connect")
        def _set_sqlite_pragma(dbapi_conn, _connection_record) -> None:
            cursor = dbapi_conn.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()

    return engine


_engine: Engine | None = None
_session_factory: sessionmaker[Session] | None = None


def get_engine() -> Engine:
    global _engine
    if _engine is None:
        _engine = make_engine()
    return _engine


def get_session_factory() -> sessionmaker[Session]:
    global _session_factory
    if _session_factory is None:
        _session_factory = sessionmaker(bind=get_engine(), autoflush=False, expire_on_commit=False)
    return _session_factory


def reset_db_engine(database_url: str | None = None) -> None:
    global _engine, _session_factory
    if _engine is not None:
        _engine.dispose()
    if database_url:
        cfg = get_settings()
        _engine = make_engine(cfg.model_copy(update={"database_url": database_url}))
    else:
        _engine = None
    _session_factory = None


def set_rls_user_context(db: Session, user_id: uuid.UUID) -> None:
    """Sets PostgreSQL transaction-local RLS context variable when running on Postgres."""
    if db.bind is not None and db.bind.dialect.name == "postgresql":
        db.execute(
            text("SELECT set_config('app.current_user_id', :uid, true)"),
            {"uid": str(user_id)},
        )


def get_db() -> Generator[Session, None, None]:
    session = get_session_factory()()
    try:
        yield session
    finally:
        session.close()
