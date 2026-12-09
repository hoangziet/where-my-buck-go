"""Read-only photo inspection for both payment receipts and real-life moments."""

from datetime import datetime
from zoneinfo import ZoneInfo

from where_my_buck_go.domain.image_preview import ImagePreview, validate_image_preview
from where_my_buck_go.domain.transaction_time import LOCAL_ZONE
from where_my_buck_go.services.chat import ChatModel

IMAGE_FIELDS: dict[str, object] = {
    "type": "OBJECT",
    "properties": {
        "image_kind": {
            "type": "STRING",
            "enum": ["receipt", "moment"],
            "description": "'receipt' if the photo is a bill, invoice, POS slip, or bank/e-wallet payment screenshot; "
                           "'moment' if it is a real-world photo (food, cinema, friends, scenery, item, venue).",
        },
        "amount": {
            "type": "STRING",
            "description": "Canonical positive integer VND digits (e.g. '200k' -> '200000', '1.5tr' -> '1500000'). "
                           "Leave empty string '' only when it is a 'moment' photo and neither caption nor image "
                           "mentions any amount.",
        },
        "currency": {"type": "STRING", "description": "'VND', or actual currency code if foreign"},
        "occurred_date": {
            "type": "STRING",
            "description": "Resolved YYYY-MM-DD date if printed on the receipt or stated in the caption "
                           "(resolve relative phrases like 'nay', 'hôm qua', 'last Friday' against the reference "
                           "timestamp); empty string '' if not stated so the app uses the message send date.",
        },
        "occurred_time": {
            "type": "STRING",
            "description": "24-hour HH:MM if printed on the receipt or stated/implied in the caption "
                           "(e.g. '7h30 tối' -> '19:30', 'lunch'/'trưa' -> '12:00'); empty string '' if not stated "
                           "so the app uses the exact message send time.",
        },
        "time_source": {
            "type": "STRING",
            "enum": ["explicit", "default", "message"],
            "description": "'explicit' if an exact clock number was printed or stated; 'default' if estimated from "
                           "a time-of-day phrase like morning/lunch/evening; 'message' if no time was stated.",
        },
        "description": {
            "type": "STRING",
            "description": "Concise, human-friendly title matching the user's caption language (default English if "
                           "no caption). Combine caption meaning with visual context (e.g. 'Cinema with friends', "
                           "'Đi xem phim'). Never include phone numbers or transaction IDs.",
        },
        "status": {
            "type": "STRING",
            "enum": ["success", "failed", "not_applicable", "unknown"],
            "description": "For 'receipt': 'success' or 'failed' based on payment status; for 'moment': "
                           "'not_applicable'.",
        },
        "direction": {
            "type": "STRING",
            "enum": ["expense", "income"],
            "description": "'income' for incoming transfers, refunds, gifts, or salary; 'expense' for spending.",
        },
        "category": {
            "type": "STRING",
            "enum": [
                "food_drink", "transport", "bills", "shopping",
                "entertainment", "housing", "income", "salary", "other",
            ],
        },
        "reply_message": {
            "type": "STRING",
            "description": "One short, warm sentence acknowledging the draft in the EXACT language of the user's "
                           "caption (English if caption is English or empty; Vietnamese only if Vietnamese). "
                           "If amount is missing on a moment photo, ask them to fill in the amount before confirming. "
                           "Never claim the entry is already saved.",
        },
    },
    "required": [
        "image_kind", "amount", "currency", "occurred_date", "occurred_time", "time_source",
        "description", "status", "direction", "category", "reply_message",
    ],
}


def detect_mime(raw: bytes) -> str:
    if not raw or len(raw) > 4_000_000:
        raise ValueError("Image must be nonempty and at most 4 MB")
    if raw.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if raw.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    raise ValueError("Only actual PNG or JPEG files are accepted")


def inspect_image(
    model: ChatModel,
    raw: bytes,
    caption: str | None = None,
    *,
    received_at: datetime,
    zone: ZoneInfo = LOCAL_ZONE,
) -> ImagePreview:
    mime_type = detect_mime(raw)
    local_now = received_at.astimezone(zone)
    ref_stamp = local_now.strftime("%Y-%m-%d %H:%M (%A)")
    prompt = (
        "Inspect the attached photo and optional user caption to prepare a read-only personal finance draft.\n"
        f"Reference message send timestamp (local): {ref_stamp}.\n"
        "1. Classify 'image_kind':\n"
        "   - 'receipt': bill, paper receipt, invoice, or banking/e-wallet payment confirmation screen. "
        "Trust the receipt's printed total, direction (incoming vs outgoing transfer), and payment date/time "
        "(ignore phone status-bar clock). If the receipt lacks a date or time, fall back to the caption or leave "
        "empty '' so the message timestamp is used.\n"
        "   - 'moment': real-life scene photo (friends at a cinema, meal, coffee, travel view, item bought). "
        "Extract amount, direction ('expense' or 'income'), and any date/time from the caption (interpreting "
        "shorthand like '200k' -> '200000', '1tr2' -> '1200000'), and enrich 'description' and 'category' using "
        "what is visible in the photo. If no amount is given for a moment photo, set amount to '' so the user "
        "can enter it on the draft card.\n"
        "2. Do not invent numbers and never include private account numbers, phone numbers, or transaction IDs."
    )
    if caption:
        prompt += f"\nUser caption: {caption}"
    else:
        prompt += "\nUser caption: (none — reply in English)"

    args = model.call_function(prompt, "preview_payment_image", IMAGE_FIELDS, image=raw, mime_type=mime_type)
    return validate_image_preview(args, received_at=received_at, zone=zone)
