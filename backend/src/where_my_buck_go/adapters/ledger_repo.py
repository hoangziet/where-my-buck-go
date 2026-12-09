"""PostgreSQL ledger unit of work: row locks, idempotency and owner-scoped reads."""

import base64
import binascii
import hashlib
import json
from collections.abc import Callable, Sequence
from datetime import date, datetime, time
from typing import cast
from uuid import UUID, uuid4

from sqlalchemy import func, insert, select, text, tuple_, update
from sqlalchemy.engine import Connection, Engine
from sqlalchemy.engine.row import RowMapping

from where_my_buck_go.adapters.db import (
    APP_ROLE,
    evidence,
    idempotency,
    owner_connection,
    proposals,
    transaction_revisions,
    transactions,
    users,
)
from where_my_buck_go.domain.ledger import (
    InvalidProposal,
    LedgerFields,
    ProposalRecord,
    TransactionRecord,
    VersionConflict,
)
from where_my_buck_go.domain.money import Money
from where_my_buck_go.domain.transaction_time import TransactionTime
from where_my_buck_go.services.debug_trace import primary_sql
from where_my_buck_go.services.ledger import (
    EvidenceRecord,
    IdempotencyConflict,
    LedgerResult,
    LedgerSession,
    LedgerStore,
)


def _fields(row: RowMapping) -> LedgerFields:
    amount = Money(row["amount"], row["currency"]) if row["amount"] is not None else None
    return LedgerFields(amount, row["direction"], row["description"],
                        TransactionTime(row["occurred_date"], row["occurred_time"], row["period"],
                                        row["time_source"]),
                        # Drafts saved before categories existed were never backfilled; read them as "other".
                        row["category"] or "other")


def _values(fields: LedgerFields) -> dict[str, object]:
    occurred = fields.occurred
    return {
        "amount": fields.money.amount if fields.money else None,
        "currency": fields.money.currency if fields.money else "VND",
        "direction": fields.direction, "description": fields.description, "category": fields.category,
        "occurred_date": occurred.occurred_date, "occurred_time": occurred.occurred_time,
        "period": occurred.period, "time_source": occurred.source,
    }


def _transaction(row: RowMapping) -> TransactionRecord:
    return TransactionRecord(row["id"], row["owner_id"], row["version"],
                             _fields(row), row["deleted_at"] is not None)


def _proposal(row: RowMapping) -> ProposalRecord:
    return ProposalRecord(row["id"], row["owner_id"], row["version"], row["operation"],
                          row["target_id"], row["base_version"], _fields(row), row["result_deleted"],
                          row["state"], row["confirmed_transaction_id"])


class PostgresLedgerSession(LedgerSession):
    def __init__(self, conn: Connection) -> None:
        self.conn = conn

    def proposal(self, owner: str, identifier: str, *, lock: bool = False) -> ProposalRecord | None:
        statement = select(proposals).where(proposals.c.id == identifier, proposals.c.owner_id == owner)
        if lock:
            statement = statement.with_for_update()
        row = self.conn.execute(statement).mappings().first()
        return _proposal(row) if row else None

    def transaction(self, owner: str, identifier: str, *, lock: bool = False) -> TransactionRecord | None:
        statement = select(transactions).where(transactions.c.id == identifier, transactions.c.owner_id == owner)
        if lock:
            statement = statement.with_for_update()
        row = self.conn.execute(statement).mappings().first()
        return _transaction(row) if row else None

    def revision(self, identifier: str, version: int) -> TransactionRecord | None:
        row = self.conn.execute(select(transaction_revisions).where(
            transaction_revisions.c.transaction_id == identifier,
            transaction_revisions.c.version == version,
        )).mappings().first()
        return TransactionRecord(identifier, "", version, _fields(row), row["deleted_at"] is not None) if row else None

    def insert_proposal(self, proposal: ProposalRecord, now: datetime) -> None:
        self.conn.execute(insert(proposals).values(
            id=proposal.id, owner_id=proposal.owner_id, operation=proposal.operation,
            target_id=proposal.target_id, base_version=proposal.base_version,
            version=proposal.version, state=proposal.state, result_deleted=proposal.result_deleted,
            confirmed_transaction_id=proposal.confirmed_transaction_id, created_at=now,
            **_values(proposal.fields),
        ))

    def revise_proposal(self, proposal: ProposalRecord, expected: int) -> None:
        result = self.conn.execute(update(proposals).where(
            proposals.c.id == proposal.id, proposals.c.owner_id == proposal.owner_id,
            proposals.c.version == expected,
        ).values(version=proposal.version, state=proposal.state, result_deleted=proposal.result_deleted,
                 confirmed_transaction_id=proposal.confirmed_transaction_id, **_values(proposal.fields)))
        if result.rowcount != 1:
            raise VersionConflict("Proposal changed during the write")

    def insert_transaction(self, transaction: TransactionRecord, now: datetime) -> None:
        self.conn.execute(insert(transactions).values(
            id=transaction.id, owner_id=transaction.owner_id, version=transaction.version,
            deleted_at=now if transaction.deleted else None, created_at=now, **_values(transaction.fields),
        ))

    def revise_transaction(self, before: TransactionRecord, after: TransactionRecord, now: datetime) -> None:
        self.conn.execute(insert(transaction_revisions).values(
            transaction_id=before.id, version=before.version,
            deleted_at=now if before.deleted else None, **_values(before.fields),
        ))
        result = self.conn.execute(update(transactions).where(
            transactions.c.id == before.id, transactions.c.owner_id == before.owner_id,
            transactions.c.version == before.version,
        ).values(version=after.version, deleted_at=now if after.deleted else None, **_values(after.fields)))
        if result.rowcount != 1:
            raise VersionConflict("Transaction changed during the write")

    def insert_evidence(self, owner: str, proposal_id: str, reference: EvidenceRecord) -> None:
        self.conn.execute(insert(evidence).values(
            id=reference.id, owner_id=owner, proposal_id=proposal_id, transaction_id=None,
            storage_key=reference.storage_key, sha256_digest=reference.digest, kind=reference.kind,
            image_kind=reference.image_kind,
        ))

    def attach_evidence(self, owner: str, proposal_id: str, transaction_id: str) -> None:
        self.conn.execute(update(evidence).where(
            evidence.c.owner_id == owner, evidence.c.proposal_id == proposal_id,
        ).values(transaction_id=transaction_id))


class PostgresLedgerStore(LedgerStore):
    def __init__(self, engine: Engine) -> None:
        self.engine = engine

    def salary_mode_enabled(self, owner: str) -> bool:
        """Salary entries are visible only inside the window opened by the owner's PIN."""
        with self.engine.connect() as conn:
            return bool(conn.execute(select(
                func.coalesce(users.c.salary_unlocked_until > func.now(), False),
            ).where(users.c.id == owner)).scalar_one())

    def _salary_visible(self, owner: str) -> bool:
        return self.salary_mode_enabled(owner)

    def execute(self, owner: str, key: str, fingerprint: bytes,
                operation: Callable[[LedgerSession], LedgerResult]) -> LedgerResult:
        with owner_connection(self.engine, owner, write=True) as conn:
            lock = int.from_bytes(hashlib.sha256((owner + key).encode()).digest()[:8], "big", signed=True)
            conn.exec_driver_sql("SELECT pg_advisory_xact_lock(%s)", (lock,))
            row = conn.execute(select(idempotency).where(
                idempotency.c.owner_id == owner, idempotency.c.key == key,
            )).mappings().first()
            if row:
                if row["fingerprint"] != fingerprint:
                    raise IdempotencyConflict("Idempotency key already belongs to a different request")
                saved = row["result"]
                return LedgerResult(saved["body"], saved["status"])
            result: LedgerResult = operation(PostgresLedgerSession(conn))
            conn.execute(insert(idempotency).values(
                id=str(uuid4()), owner_id=owner, key=key, fingerprint=fingerprint,
                result={"body": result.body, "status": result.status},
            ))
            return result

    def read_proposal(self, owner: str, identifier: str) -> ProposalRecord | None:
        with owner_connection(self.engine, owner) as conn:
            proposal = PostgresLedgerSession(conn).proposal(owner, identifier)
        if proposal is not None and proposal.fields.category == "salary" and not self._salary_visible(owner):
            return None
        return proposal

    def list_proposals(self, owner: str) -> list[ProposalRecord]:
        salary_visible = self._salary_visible(owner)
        with owner_connection(self.engine, owner) as conn:
            statement = select(proposals).where(
                proposals.c.owner_id == owner, proposals.c.state == "draft",
            )
            if not salary_visible:
                statement = statement.where(proposals.c.category.is_distinct_from("salary"))
            rows = conn.execute(statement.order_by(
                proposals.c.created_at.desc(), proposals.c.id.desc(),
            ).limit(200)).mappings().all()
        return [_proposal(row) for row in rows]

    def read_transaction(self, owner: str, identifier: str) -> TransactionRecord | None:
        with owner_connection(self.engine, owner) as conn:
            transaction = PostgresLedgerSession(conn).transaction(owner, identifier)
        if transaction is not None and transaction.fields.category == "salary" and not self._salary_visible(owner):
            return None
        return transaction

    def list_transactions(self, owner: str) -> list[TransactionRecord]:
        salary_visible = self._salary_visible(owner)
        with owner_connection(self.engine, owner) as conn:
            statement = select(transactions).where(
                transactions.c.owner_id == owner, transactions.c.deleted_at.is_(None),
            )
            if not salary_visible:
                statement = statement.where(transactions.c.category != "salary")
            rows = conn.execute(statement.order_by(
                transactions.c.occurred_date.desc(), transactions.c.occurred_time.desc(),
            ).limit(200)).mappings().all()
        return [_transaction(row) for row in rows]

    def list_transactions_page(self, owner: str, cursor: str | None) -> tuple[list[TransactionRecord], str | None]:
        """Keyset page ordered by local date, local time and ID, newest first."""
        position: tuple[date, time, str] | None = None
        if cursor is not None:
            try:
                if len(cursor) > 256:
                    raise ValueError
                decoded = base64.urlsafe_b64decode(cursor.encode("ascii"))
                values = json.loads(decoded)
                if not isinstance(values, list) or len(values) != 3 or not all(isinstance(v, str) for v in values):
                    raise ValueError
                position = (date.fromisoformat(values[0]), time.fromisoformat(values[1]), str(UUID(values[2])))
                if self._encode_cursor(*position) != cursor:
                    raise ValueError
            except (ValueError, UnicodeError, binascii.Error, TypeError) as error:
                raise InvalidProposal("Invalid transaction cursor") from error
        salary_visible = self._salary_visible(owner)
        with owner_connection(self.engine, owner) as conn:
            statement = select(transactions).where(
                transactions.c.owner_id == owner, transactions.c.deleted_at.is_(None),
            )
            if not salary_visible:
                statement = statement.where(transactions.c.category != "salary")
            if position is not None:
                statement = statement.where(
                    tuple_(transactions.c.occurred_date, transactions.c.occurred_time, transactions.c.id) < position
                )
            rows = conn.execute(statement.order_by(
                transactions.c.occurred_date.desc(), transactions.c.occurred_time.desc(), transactions.c.id.desc(),
            ).limit(201)).mappings().all()
        page = rows[:200]
        next_cursor = (
            self._encode_cursor(page[-1]["occurred_date"], page[-1]["occurred_time"], page[-1]["id"])
            if len(rows) > 200 else None
        )
        return [_transaction(row) for row in page], next_cursor

    @staticmethod
    def _encode_cursor(occurred_date: date, occurred_time: time, identifier: str) -> str:
        values = [occurred_date.isoformat(), occurred_time.isoformat(), identifier]
        return base64.urlsafe_b64encode(json.dumps(values, separators=(",", ":")).encode()).decode()

    def read_evidence(self, owner: str, identifier: str) -> EvidenceRecord | None:
        with owner_connection(self.engine, owner) as conn:
            row = conn.execute(select(evidence).where(
                evidence.c.id == identifier, evidence.c.owner_id == owner,
            )).mappings().first()
            if row is not None and not self._salary_visible(owner):
                salary_proposal = row["proposal_id"] is not None and conn.execute(select(proposals.c.id).where(
                    proposals.c.id == row["proposal_id"], proposals.c.owner_id == owner,
                    proposals.c.category == "salary",
                )).first() is not None
                salary_transaction = row["transaction_id"] is not None and conn.execute(select(transactions.c.id).where(
                    transactions.c.id == row["transaction_id"], transactions.c.owner_id == owner,
                    transactions.c.category == "salary",
                )).first() is not None
                if salary_proposal or salary_transaction:
                    return None
        return (
            EvidenceRecord(row["id"], row["storage_key"], row["sha256_digest"], row["kind"], row["image_kind"])
            if row else None
        )

    def list_evidence(self, owner: str, *, proposal_id: str | None = None,
                      transaction_id: str | None = None) -> list[str]:
        if (proposal_id is None) == (transaction_id is None):
            raise ValueError("Supply exactly one evidence parent")
        parent = (evidence.c.proposal_id == proposal_id if proposal_id is not None else
                  evidence.c.transaction_id == transaction_id)
        with owner_connection(self.engine, owner) as conn:
            rows: Sequence[str] = conn.execute(select(evidence.c.id).where(
                evidence.c.owner_id == owner, parent,
            )).scalars().all()
        return list(rows)

    def list_evidence_batch(self, owner: str, transaction_ids: list[str]) -> dict[str, list[dict[str, str]]]:
        if not transaction_ids:
            return {}
        with owner_connection(self.engine, owner) as conn:
            rows = conn.execute(
                select(evidence.c.transaction_id, evidence.c.id, evidence.c.kind, evidence.c.image_kind).where(
                    evidence.c.owner_id == owner,
                    evidence.c.transaction_id.in_(transaction_ids),
                ).order_by(evidence.c.id)
            ).all()
        result: dict[str, list[dict[str, str]]] = {tx_id: [] for tx_id in transaction_ids}
        for tx_id, ev_id, kind, image_kind in rows:
            if tx_id in result:
                kind_str = str(kind) if kind is not None else ""
                simplified_kind = "image" if kind_str.startswith("image/") else "text"
                item: dict[str, str] = {"id": str(ev_id), "kind": simplified_kind}
                if simplified_kind == "image":
                    item["imageKind"] = str(image_kind) if image_kind in ("moment", "receipt") else "receipt"
                result[tx_id].append(item)
        return result

    def aggregate(self, owner: str, start: date, end: date) -> dict[str, str]:
        salary_visible = self._salary_visible(owner)
        with owner_connection(self.engine, owner) as conn:
            statement = select(transactions.c.direction, func.sum(transactions.c.amount)).where(
                transactions.c.owner_id == owner, transactions.c.deleted_at.is_(None),
                transactions.c.occurred_date >= start, transactions.c.occurred_date <= end,
            )
            if not salary_visible:
                statement = statement.where(transactions.c.category != "salary")
            rows = conn.execute(statement.group_by(transactions.c.direction)).all()
        totals = {"income": "0", "expense": "0"}
        for direction, amount in rows:
            if direction in totals:
                totals[direction] = str(amount)
        return totals

    def monthly_totals(self, owner: str, start: date, end: date) -> list[dict[str, str]]:
        month = func.date_trunc("month", transactions.c.occurred_date)
        salary_visible = self._salary_visible(owner)
        with owner_connection(self.engine, owner) as conn:
            statement = select(month, transactions.c.direction, func.sum(transactions.c.amount)).where(
                transactions.c.owner_id == owner, transactions.c.deleted_at.is_(None),
                transactions.c.occurred_date >= start, transactions.c.occurred_date <= end,
            )
            if not salary_visible:
                statement = statement.where(transactions.c.category != "salary")
            rows = conn.execute(statement.group_by(month, transactions.c.direction).order_by(month)).all()
        by_month: dict[str, dict[str, str]] = {}
        cursor = start.replace(day=1)
        last = end.replace(day=1)
        while cursor <= last:
            label = cursor.strftime("%Y-%m")
            by_month[label] = {"month": label, "income": "0", "expense": "0"}
            cursor = date(cursor.year + cursor.month // 12, cursor.month % 12 + 1, 1)
        for bucket, direction, amount in rows:
            label = cast(datetime, bucket).strftime("%Y-%m")
            entry = by_month.setdefault(label, {"month": label, "income": "0", "expense": "0"})
            if direction in ("income", "expense"):
                entry[direction] = str(amount)
        return [by_month[label] for label in sorted(by_month)]

    def daily_totals(self, owner: str, start: date, end: date) -> list[dict[str, str]]:
        salary_visible = self._salary_visible(owner)
        with owner_connection(self.engine, owner) as conn:
            statement = select(
                transactions.c.occurred_date, transactions.c.direction, func.sum(transactions.c.amount),
            ).where(
                transactions.c.owner_id == owner, transactions.c.deleted_at.is_(None),
                transactions.c.occurred_date >= start, transactions.c.occurred_date <= end,
            )
            if not salary_visible:
                statement = statement.where(transactions.c.category != "salary")
            rows = conn.execute(statement.group_by(transactions.c.occurred_date, transactions.c.direction)
                                .order_by(transactions.c.occurred_date)).all()
        by_day: dict[str, dict[str, str]] = {}
        for occurred_date, direction, amount in rows:
            label = cast(date, occurred_date).isoformat()
            entry = by_day.setdefault(label, {"date": label, "income": "0", "expense": "0"})
            if direction in ("income", "expense"):
                entry[direction] = str(amount)
        return [by_day[label] for label in sorted(by_day)]

    def category_totals(self, owner: str, start: date, end: date) -> dict[str, str]:
        salary_visible = self._salary_visible(owner)
        with owner_connection(self.engine, owner) as conn:
            statement = select(transactions.c.category, func.sum(transactions.c.amount)).where(
                transactions.c.owner_id == owner, transactions.c.deleted_at.is_(None),
                transactions.c.direction == "expense",
                transactions.c.occurred_date >= start, transactions.c.occurred_date <= end,
            )
            if not salary_visible:
                statement = statement.where(transactions.c.category != "salary")
            rows = conn.execute(statement.group_by(transactions.c.category)).all()
        return {cast(str, category): str(amount) for category, amount in rows}

    def run_readonly_sql(self, owner: str, sql: str) -> list[dict[str, object]]:
        with self.engine.begin() as conn:
            conn.exec_driver_sql("SET TRANSACTION READ ONLY")
            conn.exec_driver_sql("SET LOCAL statement_timeout = '3000ms'")
            conn.execute(text("SELECT set_config('app.user_id', :owner, true)"), {"owner": owner})
            conn.exec_driver_sql(f"SET LOCAL ROLE {APP_ROLE}")
            with primary_sql():
                rows = conn.execute(text(sql)).mappings().fetchmany(50)
        serialized: list[dict[str, object]] = []
        for row in rows:
            item: dict[str, object] = {}
            for col, val in row.items():
                if val is None or isinstance(val, (bool, int, str)):
                    item[str(col)] = val
                else:
                    item[str(col)] = str(val)
            serialized.append(item)
        return serialized
