"""Deterministic ISO date/clock validation and message-timestamp fallbacks."""

from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

import pytest

from where_my_buck_go.domain.transaction_time import (
    InvalidTransactionTime,
    TransactionTime,
    period_for,
    resolve_client_zone,
    resolve_transaction_time,
)

# 2026-11-08 18:45 UTC == 2026-11-09 01:45 in Asia/Ho_Chi_Minh (+07:00).
ANCHOR = datetime(2026, 11, 8, 18, 45, tzinfo=timezone.utc)


@pytest.mark.parametrize("clock,expected", [
    ("04:59", "tối"), ("05:00", "sáng"), ("10:59", "sáng"),
    ("11:00", "trưa"), ("13:59", "trưa"), ("14:00", "chiều"),
    ("17:59", "chiều"), ("18:00", "tối"), ("23:59", "tối"),
])
def test_period_boundaries(clock: str, expected: str) -> None:
    assert period_for(time.fromisoformat(clock)) == expected


def test_missing_clock_defaults_to_message_send_time_in_client_zone() -> None:
    result = resolve_transaction_time("09/11/2026", None, None, ANCHOR)
    assert result.occurred_date == date(2026, 11, 9)
    assert result.occurred_time == time(1, 45)
    assert result.source == "message"
    assert result.can_confirm
    assert result.require_local_datetime().tzinfo == ZoneInfo("Asia/Ho_Chi_Minh")

    ny_zone = resolve_client_zone("America/New_York")  # 2026-11-08 13:45 EST (-05:00)
    ny_result = resolve_transaction_time(None, None, None, ANCHOR, zone=ny_zone, default_missing_date=True)
    assert ny_result.occurred_date == date(2026, 11, 8)
    assert ny_result.occurred_time == time(13, 45)
    assert ny_result.source == "message"


def test_explicit_and_ai_inferred_default_clocks_are_preserved() -> None:
    explicit = resolve_transaction_time("2026-11-09", None, "18:36", ANCHOR, time_source="explicit")
    assert explicit.source == "explicit"
    assert explicit.period == "tối"
    assert explicit.require_local_datetime().isoformat() == "2026-11-09T18:36:00+07:00"

    inferred = resolve_transaction_time("2026-11-09", None, "12:00", ANCHOR, time_source="default")
    assert inferred.source == "default"
    assert inferred.occurred_time == time(12, 0)
    assert inferred.period == "trưa"


def test_missing_date_stays_unconfirmable_when_default_missing_date_is_false() -> None:
    result = resolve_transaction_time(None, None, None, ANCHOR, default_missing_date=False)
    assert result.occurred_date is None
    assert result.occurred_time == time(1, 45)
    assert result.source == "message"
    assert not result.can_confirm
    with pytest.raises(InvalidTransactionTime, match="date is required"):
        result.require_local_datetime()


@pytest.mark.parametrize("date_text,clock", [
    ("2026-02-30", None),
    ("09/13/2026", None),
    ("not-a-date", None),
    ("2026-11-09", "24:00"),
    ("2026-11-09", "18:30:00"),
    ("2026-11-10", None),
    ("10/11/2026", None),
])
def test_invalid_or_future_timestamps_are_rejected(date_text: str, clock: str | None) -> None:
    with pytest.raises(InvalidTransactionTime):
        resolve_transaction_time(date_text, None, clock, ANCHOR)


def test_naive_anchor_and_timezone_clock_are_rejected() -> None:
    with pytest.raises(InvalidTransactionTime):
        resolve_transaction_time("2026-11-09", None, None, datetime(2026, 11, 9))
    with pytest.raises(InvalidTransactionTime):
        period_for(time(18, tzinfo=timezone(timedelta(hours=7))))


def test_constructor_validates_invariants() -> None:
    with pytest.raises(InvalidTransactionTime):
        TransactionTime(date(2026, 11, 9), time(20, tzinfo=timezone.utc), "tối", "explicit")
    with pytest.raises(InvalidTransactionTime):
        TransactionTime(date(2026, 11, 9), time(8), "sáng", "unknown")  # type: ignore[arg-type]
