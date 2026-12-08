"""PostgreSQL storage for the salary PIN, its unlock window and wrong-PIN counter."""

from datetime import datetime

from sqlalchemy import case, select, update
from sqlalchemy.engine import Engine

from where_my_buck_go.adapters.db import users
from where_my_buck_go.services.salary_lock import SalaryLockStore, SalaryPinState


class PostgresSalaryLockStore(SalaryLockStore):
    def __init__(self, engine: Engine) -> None:
        self.engine = engine

    def pin_state(self, owner: str) -> SalaryPinState:
        with self.engine.connect() as conn:
            row = conn.execute(select(
                users.c.salary_pin_hash, users.c.salary_unlocked_until, users.c.salary_pin_blocked_until,
            ).where(users.c.id == owner)).one()
        return SalaryPinState(row.salary_pin_hash, row.salary_unlocked_until, row.salary_pin_blocked_until)

    def save_pin(self, owner: str, pin_hash: str) -> None:
        with self.engine.begin() as conn:
            conn.execute(update(users).where(users.c.id == owner).values(
                salary_pin_hash=pin_hash, salary_pin_failures=0, salary_pin_blocked_until=None,
            ))

    def set_unlocked_until(self, owner: str, until: datetime | None) -> None:
        with self.engine.begin() as conn:
            conn.execute(update(users).where(users.c.id == owner).values(salary_unlocked_until=until))

    def record_failure(self, owner: str, now: datetime, max_failures: int, block_until: datetime) -> None:
        """Count a wrong PIN atomically; the counter resets once it trips the block."""
        tripped = users.c.salary_pin_failures + 1 >= max_failures
        with self.engine.begin() as conn:
            conn.execute(update(users).where(users.c.id == owner).values(
                salary_pin_failures=case((tripped, 0), else_=users.c.salary_pin_failures + 1),
                salary_pin_blocked_until=case((tripped, block_until), else_=users.c.salary_pin_blocked_until),
                salary_unlocked_until=None,
            ))

    def clear_failures(self, owner: str) -> None:
        with self.engine.begin() as conn:
            conn.execute(update(users).where(users.c.id == owner).values(
                salary_pin_failures=0, salary_pin_blocked_until=None,
            ))
