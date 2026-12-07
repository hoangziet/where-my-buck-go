"""Deterministic transaction timestamp validation; natural language time resolution is delegated to AI."""

import re
from dataclasses import dataclass
from datetime import date, datetime, time
from typing import Literal
from zoneinfo import ZoneInfo

Period = Literal["sáng", "trưa", "chiều", "tối"]
TimeSource = Literal["explicit", "default", "message"]
LOCAL_ZONE = ZoneInfo("Asia/Ho_Chi_Minh")


def resolve_client_zone(name: str | None) -> ZoneInfo:
    """Safely resolve an IANA timezone identifier with fallback to Asia/Ho_Chi_Minh."""
    if name and isinstance(name, str):
        try:
            return ZoneInfo(name.strip())
        except Exception:
            pass
    return LOCAL_ZONE


class InvalidTransactionTime(ValueError):
    """An ISO date or 24-hour clock is malformed or in the future."""


def period_for(clock: time) -> Period:
    """Derive the canonical day-segment bucket for database storage from a 24-hour clock."""
    if clock.tzinfo is not None:
        raise InvalidTransactionTime("Transaction clock must not contain a timezone")
    if 5 <= clock.hour < 11:
        return "sáng"
    if 11 <= clock.hour < 14:
        return "trưa"
    if 14 <= clock.hour < 18:
        return "chiều"
    return "tối"


def parse_clock(value: str) -> time:
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]{1,2}:[0-9]{2}", value.strip()):
        raise InvalidTransactionTime("Clock must use 24-hour HH:MM")
    hour, minute = (int(part) for part in value.strip().split(":"))
    if hour >= 24 or minute >= 60:
        raise InvalidTransactionTime("Clock is out of range")
    return time(hour, minute)


def parse_transaction_date(
    value: str | None, received_at: datetime, zone: ZoneInfo = LOCAL_ZONE,
) -> date | None:
    """Validate an explicit YYYY-MM-DD or DD/MM/YYYY calendar date against the ingress instant."""
    if received_at.tzinfo is None or received_at.utcoffset() is None:
        raise InvalidTransactionTime("Ingress instant must be timezone-aware")
    if value is not None and not isinstance(value, str):
        raise InvalidTransactionTime("Date must be text")
    if value is None or value.strip() == "":
        return None
    cleaned = value.strip()
    try:
        if re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", cleaned):
            return date.fromisoformat(cleaned)
        if re.fullmatch(r"[0-9]{1,2}/[0-9]{1,2}/[0-9]{4}", cleaned):
            day, month, year = (int(part) for part in cleaned.split("/"))
            return date(year, month, day)
    except ValueError:
        pass
    raise InvalidTransactionTime("Date must be explicit YYYY-MM-DD, DD/MM/YYYY, or empty")


@dataclass(frozen=True)
class TransactionTime:
    occurred_date: date | None
    occurred_time: time
    period: Period
    source: TimeSource

    def __post_init__(self) -> None:
        if self.occurred_date is not None and not isinstance(self.occurred_date, date):
            raise InvalidTransactionTime("Date must be valid")
        if not isinstance(self.occurred_time, time) or self.occurred_time.tzinfo is not None:
            raise InvalidTransactionTime("Clock must be a timezone-naive time")
        if self.period not in ("sáng", "trưa", "chiều", "tối"):
            raise InvalidTransactionTime("Unknown period bucket")
        if self.source not in ("explicit", "default", "message"):
            raise InvalidTransactionTime("Unknown clock source")

    @property
    def can_confirm(self) -> bool:
        return self.occurred_date is not None

    def require_local_datetime(self, zone: ZoneInfo = LOCAL_ZONE) -> datetime:
        if self.occurred_date is None:
            raise InvalidTransactionTime("A date is required before confirming")
        return datetime.combine(self.occurred_date, self.occurred_time, zone)


def resolve_transaction_time(
    date_text: str | None,
    period: str | None = None,
    time_text: str | None = None,
    received_at: datetime | None = None,
    zone: ZoneInfo = LOCAL_ZONE,
    *,
    time_source: TimeSource | None = None,
    default_missing_date: bool = False,
) -> TransactionTime:
    """Validate structured date/time fields; default missing date/time to the ingress timestamp when requested."""
    if received_at is None or received_at.tzinfo is None or received_at.utcoffset() is None:
        raise InvalidTransactionTime("Ingress instant must be timezone-aware")
    local_now = received_at.astimezone(zone)
    occurred_date = parse_transaction_date(date_text, received_at, zone=zone)
    if occurred_date is None and default_missing_date:
        occurred_date = local_now.date()
    if occurred_date is not None and occurred_date > local_now.date():
        raise InvalidTransactionTime("Transaction date must not be in the future")

    # Period text from legacy API payloads is ignored in favor of clock-derived buckets unless invalid type.
    if period is not None and not isinstance(period, str):
        raise InvalidTransactionTime("Period must be text or null")

    if time_text is not None and time_text.strip() != "":
        clock = parse_clock(time_text)
        source: TimeSource = time_source if time_source in ("explicit", "default", "message") else "explicit"
        return TransactionTime(occurred_date, clock, period_for(clock), source)

    message_clock = time(local_now.hour, local_now.minute)
    return TransactionTime(occurred_date, message_clock, period_for(message_clock), "message")
