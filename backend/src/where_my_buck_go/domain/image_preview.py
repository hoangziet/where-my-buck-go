"""Validate untrusted photo and receipt extraction before creating a draft."""

import re
from dataclasses import dataclass
from datetime import datetime
from typing import Literal
from zoneinfo import ZoneInfo

from where_my_buck_go.domain.ledger import CATEGORIES, SALARY_MANUAL_ONLY, Category, Direction
from where_my_buck_go.domain.money import InvalidMoney, Money
from where_my_buck_go.domain.transaction_time import (
    LOCAL_ZONE,
    InvalidTransactionTime,
    TimeSource,
    TransactionTime,
    resolve_transaction_time,
)

ImageKind = Literal["receipt", "moment"]


class InvalidImagePreview(ValueError):
    """The model did not provide a valid receipt or moment preview."""


@dataclass(frozen=True)
class ImagePreview:
    image_kind: ImageKind
    money: Money | None
    direction: Direction
    occurred: TransactionTime
    description: str
    category: Category
    reply_message: str


def validate_image_preview(
    args: dict[str, object],
    *,
    received_at: datetime,
    zone: ZoneInfo = LOCAL_ZONE,
) -> ImagePreview:
    """Validate structured receipt or moment photo extraction with message-timestamp fallbacks."""
    required_keys = {
        "amount", "currency", "occurred_date", "occurred_time",
        "description", "status", "direction", "category",
    }
    optional_keys = {"image_kind", "time_source", "reply_message"}
    if not set(args) >= required_keys or not set(args) <= (required_keys | optional_keys):
        raise InvalidImagePreview("Photo extraction returned unexpected fields")

    raw_kind = args.get("image_kind", "receipt")
    if raw_kind not in ("receipt", "moment"):
        raise InvalidImagePreview("Photo must be classified as receipt or moment")
    image_kind: ImageKind = "receipt" if raw_kind == "receipt" else "moment"

    status = args.get("status")
    if status == "failed":
        raise InvalidImagePreview("This payment receipt indicates a failed transaction")
    if status not in ("success", "not_applicable", "unknown"):
        raise InvalidImagePreview("Invalid payment status")

    currency = args.get("currency")
    if not isinstance(currency, str) or currency not in ("VND", ""):
        raise InvalidImagePreview("Only VND entries are supported")

    raw_direction = args.get("direction")
    if raw_direction not in ("expense", "income"):
        raise InvalidImagePreview("Direction must be expense or income")
    direction: Direction = "income" if raw_direction == "income" else "expense"

    raw_category = args.get("category")
    if raw_category not in CATEGORIES:
        raise InvalidImagePreview("Category must be one of " + ", ".join(CATEGORIES))
    category: Category = raw_category
    if category == "salary":
        # Salary never comes in through AI intake; the owner types it in by hand.
        raise InvalidImagePreview(SALARY_MANUAL_ONLY)

    raw_amount = args.get("amount")
    money: Money | None = None
    if raw_amount is not None and raw_amount != "":
        try:
            money = Money.parse(raw_amount, "VND")
        except InvalidMoney:
            raise InvalidImagePreview("Amount must be a positive integer VND value") from None
    elif image_kind == "receipt":
        raise InvalidImagePreview("Could not read a valid VND total from this receipt")

    description = args.get("description")
    if (
        not isinstance(description, str)
        or not description.strip()
        or len(description.strip()) > 160
        or (image_kind == "receipt" and re.search(r"\d{8,}", description))
    ):
        raise InvalidImagePreview("Description is missing or includes private identifiers")

    raw_date = args.get("occurred_date")
    raw_time = args.get("occurred_time")
    raw_source = args.get("time_source")
    if (raw_date is not None and not isinstance(raw_date, str)) or (
        raw_time is not None and not isinstance(raw_time, str)
    ):
        raise InvalidImagePreview("Date and time must be strings")

    time_source: TimeSource | None = None
    if raw_source in ("explicit", "default", "message"):
        time_source = raw_source

    try:
        occurred = resolve_transaction_time(
            raw_date,
            None,
            raw_time,
            received_at,
            zone=zone,
            time_source=time_source,
            default_missing_date=True,
        )
    except InvalidTransactionTime as error:
        raise InvalidImagePreview(str(error)) from None

    reply_raw = args.get("reply_message")
    reply_message = (
        reply_raw.strip()
        if isinstance(reply_raw, str) and 1 <= len(reply_raw.strip()) <= 400
        else ("Draft ready from your photo — confirm when ready." if image_kind == "moment"
              else "Receipt draft ready — review and confirm.")
    )

    return ImagePreview(
        image_kind=image_kind,
        money=money,
        direction=direction,
        occurred=occurred,
        description=description.strip(),
        category=category,
        reply_message=reply_message,
    )
