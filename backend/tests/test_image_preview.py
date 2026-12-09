"""Validate untrusted receipt and moment photo extractions."""

from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path

import pytest

from where_my_buck_go.domain.image_preview import InvalidImagePreview, validate_image_preview
from where_my_buck_go.gemini_image_smoke import image_data

# 2026-11-09 09:32 UTC == 2026-11-09 16:32 in Asia/Ho_Chi_Minh (+07:00).
ANCHOR = datetime(2026, 11, 9, 9, 32, tzinfo=timezone.utc)

RECEIPT: dict[str, object] = {
    "image_kind": "receipt",
    "amount": "17500",
    "currency": "VND",
    "occurred_date": "2026-11-09",
    "occurred_time": "18:36",
    "time_source": "explicit",
    "description": "Nap data",
    "status": "success",
    "direction": "expense",
    "category": "bills",
    "reply_message": "Receipt draft ready — tap confirm to save.",
}


def test_validated_receipt_uses_printed_time_and_supports_income_or_expense() -> None:
    result = validate_image_preview(RECEIPT, received_at=ANCHOR)
    assert result.image_kind == "receipt"
    assert result.money is not None and result.money.amount == Decimal("17500")
    assert result.occurred.occurred_date is not None and result.occurred.occurred_date.isoformat() == "2026-11-09"
    assert result.occurred.occurred_time.strftime("%H:%M") == "18:36"
    assert result.direction == "expense"

    incoming = validate_image_preview({**RECEIPT, "direction": "income", "category": "income"}, received_at=ANCHOR)
    assert incoming.direction == "income"


def test_moment_photo_defaults_missing_date_and_time_to_message_timestamp() -> None:
    moment = validate_image_preview({
        "image_kind": "moment",
        "amount": "200000",
        "currency": "VND",
        "occurred_date": "",
        "occurred_time": "",
        "time_source": "message",
        "description": "Đi xem phim cùng bạn",
        "status": "not_applicable",
        "direction": "expense",
        "category": "entertainment",
        "reply_message": "Đã tạo bản nháp kỷ niệm đi xem phim.",
    }, received_at=ANCHOR)
    assert moment.image_kind == "moment"
    assert moment.money is not None and moment.money.amount == Decimal("200000")
    assert moment.occurred.occurred_date is not None and moment.occurred.occurred_date.isoformat() == "2026-11-09"
    assert moment.occurred.occurred_time.strftime("%H:%M") == "16:32"
    assert moment.occurred.source == "message"
    assert moment.reply_message == "Đã tạo bản nháp kỷ niệm đi xem phim."


def test_moment_photo_without_amount_creates_unconfirmed_draft_instead_of_error() -> None:
    moment = validate_image_preview({
        "image_kind": "moment",
        "amount": "",
        "currency": "VND",
        "occurred_date": "",
        "occurred_time": "",
        "description": "Dinner with friends",
        "status": "not_applicable",
        "direction": "expense",
        "category": "food_drink",
    }, received_at=ANCHOR)
    assert moment.image_kind == "moment"
    assert moment.money is None


@pytest.mark.parametrize("field,value", [
    ("image_kind", "video"),
    ("amount", "17.5"),
    ("amount", "-17500"),
    ("amount", "0"),
    ("amount", ""),  # receipt without amount must still fail
    ("currency", "USD"),
    ("occurred_date", "2026-02-30"),
    ("occurred_time", "24:00"),
    ("occurred_time", "25:00"),
    ("description", "Nap data 0123456789"),
    ("status", "failed"),
    ("direction", "unknown"),
    ("category", "unknown"),
])
def test_rejects_untrusted_fields(field: str, value: str) -> None:
    with pytest.raises(InvalidImagePreview):
        validate_image_preview({**RECEIPT, field: value}, received_at=ANCHOR)


def test_file_magic_not_extension(tmp_path: Path) -> None:
    image = tmp_path / "screenshot.jpg"
    image.write_bytes(b"\x89PNG\r\n\x1a\n" + b"data")
    _, mime_type = image_data(image)
    assert mime_type == "image/png"


def test_salary_photo_is_refused_because_salary_is_manual_only() -> None:
    with pytest.raises(InvalidImagePreview, match="added by hand"):
        validate_image_preview({**RECEIPT, "direction": "income", "category": "salary"}, received_at=ANCHOR)
