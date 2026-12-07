"""AI-first coordinator: read-only Q&A and draft-only transaction intake & changes."""

import json
from datetime import date, datetime, timedelta
from typing import Protocol, TypeGuard
from zoneinfo import ZoneInfo

from where_my_buck_go.domain.ledger import CATEGORIES, InvalidProposal, ProposalRecord
from where_my_buck_go.domain.money import InvalidMoney
from where_my_buck_go.domain.transaction_time import (
    LOCAL_ZONE,
    InvalidTransactionTime,
    parse_transaction_date,
    resolve_client_zone,
)
from where_my_buck_go.services.debug_trace import current_trace, record_step
from where_my_buck_go.services.history import HistoryService
from where_my_buck_go.services.ledger import (
    LedgerResult,
    LedgerService,
    LedgerSession,
    proposal_view,
    transaction_view,
)

_ROUTE_FIELDS: dict[str, object] = {
    "type": "OBJECT",
    "properties": {
        "specialist": {"type": "STRING", "enum": ["qa", "intake", "change", "revise"]},
        "queryMode": {
            "type": "STRING",
            "enum": ["summary", "detail"],
            "description": "For 'qa' only: 'summary' when the user asks for totals, cashflow overview, comparisons, "
                           "or category rankings; 'detail' when they ask to see individual transactions, ask 'show "
                           "details' / 'yes' to a breakdown offer, or ask about a specific purchase/moment.",
        },
        "date": {"type": "STRING", "description": "YYYY-MM-DD when asking about a single date; otherwise empty"},
        "range": {"type": "STRING", "enum": ["single_day", "today", "yesterday", "this_month",
                                             "last_month", "custom"]},
        "start": {"type": "STRING", "description": "YYYY-MM-DD for a custom range; otherwise empty"},
        "end": {"type": "STRING", "description": "YYYY-MM-DD for a custom range; otherwise empty"},
    },
    "required": ["specialist", "date"],
}

_ALL_CATEGORIES = list(CATEGORIES)

_ITEM_PROPERTIES: dict[str, object] = {
    "amount": {"type": "STRING", "description": "Canonical positive integer VND digits, or '' when missing"},
    "currency": {"type": "STRING", "description": "'VND'"},
    "direction": {"type": "STRING", "enum": ["income", "expense"]},
    "description": {"type": "STRING", "description": "Concise human-readable title in the user's message language"},
    "category": {"type": "STRING", "enum": _ALL_CATEGORIES},
    "occurredDate": {
        "type": "STRING",
        "description": "Resolved YYYY-MM-DD date if any date or relative day was mentioned; empty '' if omitted so "
                       "the app defaults to the message send date.",
    },
    "occurredTime": {
        "type": "STRING",
        "description": "Resolved 24-hour HH:MM if the user stated an explicit clock (e.g. '7h30 tối' -> '19:30') OR "
                       "a natural part-of-day phrase (e.g. 'lunch'/'trưa' -> '12:00', 'morning'/'sáng' -> '08:00', "
                       "'evening'/'tối' -> '20:00', 'late night'/'khuya' -> '23:00'); empty '' if no time or "
                       "part-of-day was mentioned so the app uses the exact message send HH:MM.",
    },
    "timeSource": {
        "type": "STRING",
        "enum": ["explicit", "default", "message"],
        "description": "'explicit' if an exact clock number was stated, 'default' if inferred from a part-of-day "
                       "phrase, 'message' if omitted.",
    },
}
_ITEM_REQUIRED = ["amount", "currency", "direction", "description", "category", "occurredDate", "occurredTime"]
_ALLOWED_ITEM_KEYS = set(_ITEM_PROPERTIES) | {"period"}

MAX_PENDING_PROPOSALS = 5

_ANSWER_FIELDS: dict[str, object] = {
    "type": "OBJECT",
    "properties": {
        "answer": {"type": "STRING"},
    },
    "required": ["answer"],
}


def _salary_enabled(ledger: LedgerService, owner: str) -> bool:
    checker = getattr(ledger.store, "salary_mode_enabled", None)
    return bool(checker(owner)) if callable(checker) else False


def _item_schema() -> dict[str, object]:
    return {"type": "OBJECT", "properties": dict(_ITEM_PROPERTIES), "required": [*_ITEM_REQUIRED, "timeSource"]}


def _intake_schema() -> dict[str, object]:
    return {
        "type": "OBJECT",
        "properties": {
            "items": {"type": "ARRAY", "items": _item_schema()},
            "replyMessage": {
                "type": "STRING",
                "description": "One short, friendly sentence in the EXACT language of the user's message "
                               "(English for English, Vietnamese only if the user wrote in Vietnamese) letting "
                               "them know the draft is ready to confirm. Never claim it is already saved.",
            },
        },
        "required": ["items", "replyMessage"],
    }


def _revise_schema() -> dict[str, object]:
    return {
        "type": "OBJECT",
        "properties": {
            "proposalId": {"type": "STRING"},
            **_ITEM_PROPERTIES,
            "replyMessage": {
                "type": "STRING",
                "description": "One short sentence in the user's message language confirming the draft was updated.",
            },
        },
        "required": ["proposalId", *_ITEM_REQUIRED, "timeSource", "replyMessage"],
    }


def _valid_item_dict(value: object) -> TypeGuard[dict[str, object]]:
    return isinstance(value, dict) and set(_ITEM_REQUIRED) <= set(value) and set(value) <= _ALLOWED_ITEM_KEYS


def _normalize_item_payload(
    item: dict[str, object], local_date: str, evidence_text: str, version: int,
) -> dict[str, object]:
    occurred_date = item.get("occurredDate")
    occurred_time = item.get("occurredTime")
    time_source = item.get("timeSource")
    clean_date = occurred_date.strip() if isinstance(occurred_date, str) and occurred_date.strip() else local_date
    clean_time = occurred_time.strip() if isinstance(occurred_time, str) and occurred_time.strip() else None
    return {
        "amount": item.get("amount"),
        "currency": item.get("currency"),
        "direction": item.get("direction"),
        "description": item.get("description"),
        "category": item.get("category"),
        "occurredDate": clean_date,
        "occurredTime": clean_time,
        "timeSource": time_source if time_source in ("explicit", "default", "message") else None,
        "evidenceText": evidence_text,
        "expectedVersion": version,
    }


class ChatModel(Protocol):
    def call_function(self, prompt: str, name: str, parameters: dict[str, object],
                      *, image: bytes | None = None, mime_type: str | None = None) -> dict[str, object]: ...


class ChatService:
    def __init__(self, model: ChatModel, ledger: LedgerService, history: HistoryService | None = None) -> None:
        self.model = model
        self.ledger = ledger
        self.history = history

    def respond(
        self,
        owner: str,
        key: str,
        text: str,
        now: datetime,
        history: list[dict[str, str]],
        chat_id: str | None = None,
        client_timezone: str | None = None,
        pending_proposal_ids: list[str] | None = None,
    ) -> LedgerResult:
        pending_ids = pending_proposal_ids or []
        if len(pending_ids) > MAX_PENDING_PROPOSALS or any(
                not isinstance(item, str) or not 1 <= len(item) <= 64 for item in pending_ids):
            raise InvalidProposal(f"At most {MAX_PENDING_PROPOSALS} pending draft IDs are allowed")
        if not 1 <= len(text) <= 2000 or len(history) > 8:
            raise InvalidProposal("Message must be 1-2000 characters; history at most eight turns")
        if any(not isinstance(item, dict) or set(item) != {"role", "text"} or
               item["role"] not in ("user", "assistant") or
               not isinstance(item["text"], str) or len(item["text"]) > 2000 for item in history):
            raise InvalidProposal("History must contain only bounded user and assistant text")
        body: dict[str, object] = {"text": text, "history": history, "expectedVersion": 0}
        if pending_ids:
            body["pendingProposalIds"] = pending_ids

        def coordinate(tx: LedgerSession, written: list[str]) -> LedgerResult:
            client_zone = resolve_client_zone(client_timezone)
            local_now = now.astimezone(client_zone)
            ref_stamp = local_now.strftime("%Y-%m-%d %H:%M (%A)")
            pending = self._pending_drafts(tx, owner, pending_ids)
            if not _salary_enabled(self.ledger, owner):
                pending = [draft for draft in pending if draft.fields.category != "salary"]
            context = self._conversation_context(history, pending)
            classification = self.model.call_function(
                "Route this personal finance message in any language.\n"
                "- Financial questions, summaries, or follow-ups like 'show details'/'yes'/'xem chi tiết' -> 'qa' "
                "(set queryMode='summary' for totals/overview/rankings, or queryMode='detail' when asking to list "
                "individual transactions, accepting a breakdown offer, or asking about a specific purchase/moment).\n"
                "- Logging new income or expense entries -> 'intake'.\n"
                "- Editing, deleting, or undoing already-saved transactions -> 'change'.\n"
                + ("- Updating details (date, time, amount, category, description) of one of the pending drafts "
                   "listed below -> 'revise'.\n" if pending else "")
                + "Ambiguous input -> 'qa'. Resolve any date ranges relative to the current local timestamp.\n"
                f"Reference local timestamp: {ref_stamp}. {context}Message: {text}",
                "route_message",
                _ROUTE_FIELDS,
            )
            specialist = classification.get("specialist")
            if specialist == "revise" and not pending:
                specialist = "intake"
            specialist_label = {
                "qa": "a financial question",
                "intake": "a new entry",
                "change": "an entry change",
                "revise": "a draft update",
            }
            label = specialist_label.get(str(specialist), "a question")
            record_step("Classify request", f"Routed message as {label}.", data={"specialist": specialist})
            if specialist == "revise":
                result = self._revise(tx, written, owner, text, now, pending, context, client_zone=client_zone)
            elif specialist == "intake":
                result = self._intake(tx, written, owner, text, now, client_zone=client_zone)
            elif specialist == "change":
                result = self._change(tx, written, owner, text, now, client_zone=client_zone)
            else:
                result = self._answer(owner, text, now, history, classification, client_zone=client_zone)

            if self.history is not None:
                actual_chat_id = self.history.start_or_continue(owner, chat_id, text, now)
                assistant_text = result.body.get("message")
                ref_txs = result.body.get("referencedTransactions")
                ref_ids = (
                    [str(item["id"]) for item in ref_txs if isinstance(item, dict) and isinstance(item.get("id"), str)]
                    if isinstance(ref_txs, list) else None
                )
                trace = current_trace()
                self.history.record_exchange(
                    owner,
                    actual_chat_id,
                    text,
                    assistant_text if isinstance(assistant_text, str) else "",
                    now,
                    debug_trace=trace.snapshot() if trace is not None else None,
                    referenced_transaction_ids=ref_ids,
                )
                result = LedgerResult({**result.body, "chatId": actual_chat_id}, result.status)
            trace = current_trace()
            if trace is not None:
                result = LedgerResult({**result.body, "debugTrace": trace.snapshot()}, result.status)
            return result

        result = self.ledger.execute_with_evidence(owner, key, "chat", body, coordinate)
        trace = current_trace()
        if trace is not None:
            saved_trace = result.body.get("debugTrace")
            response_trace = trace.snapshot() if trace.entries else saved_trace
            return LedgerResult({**result.body, "debugTrace": response_trace or []}, result.status)
        return result

    def _intake(
        self,
        tx: LedgerSession,
        written: list[str],
        owner: str,
        text: str,
        now: datetime,
        client_zone: ZoneInfo = LOCAL_ZONE,
    ) -> LedgerResult:
        salary_enabled = _salary_enabled(self.ledger, owner)
        local_now = now.astimezone(client_zone)
        local_date = local_now.date().isoformat()
        ref_stamp = local_now.strftime("%Y-%m-%d %H:%M (%A)")
        parsed = self.model.call_function(
            "Extract each independent income or expense entry from this message.\n"
            f"Reference message send timestamp (local): {ref_stamp}.\n"
            "- Understand any language, shorthand ('35k' -> '35000', '1tr2' -> '1200000', '5m' -> '5000000'), "
            "and natural date/time expressions without rigid keyword rules.\n"
            f"- Resolve any mentioned date or relative day ('today', 'hôm qua', 'last Friday', 'tối qua', etc.) "
            f"into YYYY-MM-DD (never after {local_date}); if no date is mentioned, leave 'occurredDate' as ''.\n"
            "- Resolve any explicit clock ('7h30 tối' -> '19:30', '6pm' -> '18:00') into 24-hour HH:MM with "
            "timeSource='explicit'. If only a natural time-of-day phrase is mentioned ('lunch', 'trưa', 'morning', "
            "'sáng sớm', 'late night', 'khuya', 'after work'), choose an appropriate natural 24-hour HH:MM "
            "(e.g. '08:00', '12:00', '15:00', '20:00', '23:00') with timeSource='default'. If NO time or "
            "part-of-day is mentioned at all, leave 'occurredTime' as '' and timeSource='message' so the exact "
            "message send time is used.\n"
            "- Assign category from: food_drink, transport, bills, shopping, entertainment, housing, income, "
            "salary (specifically for salary/payroll/wages), other.\n"
            "- Write 'replyMessage' in the EXACT same language as the user's message (English by default; "
            "Vietnamese only when the user wrote in Vietnamese).\n"
            f"Message: {text}",
            "parse_transactions",
            _intake_schema(),
        )
        items = parsed.get("items")
        if not isinstance(items, list) or not 1 <= len(items) <= 10:
            raise InvalidProposal("Gemini must return 1-10 independent transaction items")
        record_step(
            "Extract entries",
            f"Parsed {len(items)} structured entry item(s).",
            data={"itemCount": len(items)},
        )
        proposals: list[dict[str, object]] = []
        errors: list[dict[str, object]] = []
        blocked_salary = False
        for index, item in enumerate(items):
            try:
                if not _valid_item_dict(item):
                    raise InvalidProposal("Missing or unexpected transaction fields")
                if not salary_enabled and item.get("category") == "salary":
                    blocked_salary = True
                    errors.append({"index": index, "error": "Salary mode is disabled"})
                    continue
                payload = _normalize_item_payload(item, local_date, text, 0)
                preview = self.ledger.create_in_transaction(tx, owner, payload, now, written, zone=client_zone)
                proposals.append(preview.body)
            except (InvalidProposal, InvalidMoney, InvalidTransactionTime) as error:
                errors.append({"index": index, "error": str(error)})

        raw_reply = parsed.get("replyMessage")
        if blocked_salary and not proposals:
            message = "Salary details are hidden. Enable Salary Mode in Settings to continue."
        elif proposals:
            message = (
                raw_reply.strip()
                if isinstance(raw_reply, str) and 1 <= len(raw_reply.strip()) <= 400
                else "Draft ready — review and confirm when you're set."
            )
        else:
            message = "Could not create a valid draft. Please check the amount and date."

        record_step(
            "Prepare draft",
            f"Prepared {len(proposals)} draft(s); {len(errors)} item(s) need attention.",
            data={"draftCount": len(proposals), "errorCount": len(errors)},
        )
        return LedgerResult({"kind": "intake", "proposals": proposals, "errors": errors, "message": message}, 200)

    @staticmethod
    def _pending_drafts(tx: LedgerSession, owner: str, identifiers: list[str]) -> list[ProposalRecord]:
        drafts = (tx.proposal(owner, identifier) for identifier in dict.fromkeys(identifiers))
        return [draft for draft in drafts
                if draft is not None and draft.state == "draft" and draft.operation in ("create", "edit")]

    @staticmethod
    def _conversation_context(history: list[dict[str, str]], pending: list[ProposalRecord]) -> str:
        parts: list[str] = []
        if history:
            parts.append("Recent conversation (oldest first): " + json.dumps(history[-6:], ensure_ascii=False))
        if pending:
            drafts = [{key: proposal_view(draft)[key] for key in (
                "id", "amount", "direction", "description", "category", "occurredDate", "occurredTime",
                "timeSource")} for draft in pending]
            parts.append("Pending drafts awaiting confirmation: " + json.dumps(drafts, ensure_ascii=False))
        return "".join(part + ". " for part in parts)

    def _revise(
        self,
        tx: LedgerSession,
        written: list[str],
        owner: str,
        text: str,
        now: datetime,
        pending: list[ProposalRecord],
        context: str,
        client_zone: ZoneInfo = LOCAL_ZONE,
    ) -> LedgerResult:
        salary_enabled = _salary_enabled(self.ledger, owner)
        local_now = now.astimezone(client_zone)
        local_date = local_now.date().isoformat()
        ref_stamp = local_now.strftime("%Y-%m-%d %H:%M (%A)")
        revised = self.model.call_function(
            "The user's message updates one pending draft. Select its id as 'proposalId' and return all of its "
            "fields, modifying ONLY what the user asked to change and preserving every other field.\n"
            f"Reference local timestamp: {ref_stamp}.\n"
            f"- Resolve relative dates/times naturally into YYYY-MM-DD (not after {local_date}) and 24-hour HH:MM "
            "(e.g. 'tối qua 7h' -> yesterday's date and '19:00' with timeSource='explicit'; 'lunch' -> '12:00' with "
            "timeSource='default'). Keep the draft's existing occurredTime unless the message changes it.\n"
            "- Write 'replyMessage' in the EXACT language of the user's message.\n"
            f"{context}Message: {text}",
            "revise_draft",
            _revise_schema(),
        )
        proposal_id = revised.get("proposalId")
        target = next((draft for draft in pending if draft.id == proposal_id), None)
        if target is None:
            raise InvalidProposal("Gemini must pick one of the pending drafts")
        fields = {key: value for key, value in revised.items() if key not in ("proposalId", "replyMessage")}
        record_step("Update pending draft", "Applied requested changes to pending draft.",
                    data={"proposalId": target.id, "fields": fields})
        if not set(_ITEM_REQUIRED) <= set(fields) or not set(fields) <= _ALLOWED_ITEM_KEYS:
            raise InvalidProposal("Missing or unexpected draft fields")
        if not salary_enabled and fields.get("category") == "salary":
            return LedgerResult({
                "kind": "intake",
                "proposals": [],
                "errors": [{"index": 0, "error": "Salary mode is disabled"}],
                "message": "Salary details are hidden. Enable Salary Mode in Settings to continue.",
            }, 200)

        payload = _normalize_item_payload(fields, local_date, text, target.version)
        if payload["occurredTime"] is None:
            payload["occurredTime"] = target.fields.occurred.occurred_time.strftime("%H:%M")
            payload["timeSource"] = target.fields.occurred.source
        try:
            updated = self.ledger.amend_in_transaction(tx, owner, target.id, payload, now, written, zone=client_zone)
        except (InvalidProposal, InvalidMoney, InvalidTransactionTime) as error:
            return LedgerResult({
                "kind": "intake",
                "proposals": [],
                "errors": [{"index": 0, "error": str(error)}],
                "message": "Could not update the draft. Please check the values.",
            }, 200)
        raw_reply = revised.get("replyMessage")
        reply = (
            raw_reply.strip()
            if isinstance(raw_reply, str) and 1 <= len(raw_reply.strip()) <= 400
            else "Draft updated — review and confirm."
        )
        return LedgerResult({
            "kind": "intake",
            "proposals": [updated.body],
            "errors": [],
            "revisedProposalIds": [target.id],
            "message": reply,
        }, 200)

    def _change(
        self,
        tx: LedgerSession,
        written: list[str],
        owner: str,
        text: str,
        now: datetime,
        client_zone: ZoneInfo = LOCAL_ZONE,
    ) -> LedgerResult:
        local_date = now.astimezone(client_zone).date().isoformat()
        available = [t for t in self.ledger.store.list_transactions(owner) if not t.deleted]
        if not available:
            return LedgerResult({
                "kind": "needs_selection",
                "candidates": [],
                "message": "No matching entries found in your ledger.",
            }, 200)
        by_id = {t.id: t for t in available}
        candidate_data = [
            {
                "id": t.id,
                "amount": str(t.fields.money.amount) if t.fields.money else "",
                "currency": t.fields.money.currency if t.fields.money else "",
                "date": t.fields.occurred.occurred_date.isoformat() if t.fields.occurred.occurred_date else "",
                "time": t.fields.occurred.occurred_time.strftime("%H:%M") if t.fields.occurred.occurred_time else "",
                "direction": t.fields.direction,
                "category": t.fields.category,
                "description": t.fields.description,
            }
            for t in available
        ]
        change_fields: dict[str, object] = {
            "type": "OBJECT",
            "properties": {
                "operation": {"type": "STRING", "enum": ["edit", "delete", "undo"]},
                "targetId": {"type": "STRING", "enum": ["", *by_id.keys()]},
                "matchDescription": {"type": "STRING"},
                "matchDate": {"type": "STRING", "description": "YYYY-MM-DD if a date was mentioned, else ''"},
                "replyMessage": {
                    "type": "STRING",
                    "description": "Short message in the user's language explaining the prepared change or why a "
                                   "selection is needed.",
                },
            },
            "required": ["operation"],
        }
        match = self.model.call_function(
            "The user wants to edit, delete, or undo one of their saved entries. Match by meaning across any "
            f"language, resolving relative dates against {local_date}. Choose the exact id from the candidate list "
            "when unambiguous; otherwise leave targetId empty and provide matchDescription/matchDate.\n"
            "Candidates: " + json.dumps(candidate_data, ensure_ascii=False) + f"\nRequest: {text}",
            "match_transaction",
            change_fields,
        )
        operation = match.get("operation")
        if operation not in ("edit", "delete", "undo"):
            raise InvalidProposal("Gemini must select edit, delete or undo")
        record_step("Identify requested change", f"Selected {operation} operation.", data={"operation": operation})
        target_id = match.get("targetId")
        target_candidate = by_id.get(target_id) if isinstance(target_id, str) else None
        if target_candidate is not None:
            matching_candidates = [target_candidate]
        else:
            match_description = match.get("matchDescription")
            match_date_text = match.get("matchDate")
            has_desc = isinstance(match_description, str) and bool(match_description.strip())
            has_date = isinstance(match_date_text, str) and bool(match_date_text.strip())
            if not has_desc and not has_date:
                matching_candidates = []
            else:
                if (match_description is not None and not isinstance(match_description, str)) or (
                    match_date_text is not None and not isinstance(match_date_text, str)
                ):
                    raise InvalidProposal("Match fields must be text")
                clean_desc = match_description.strip() if isinstance(match_description, str) else ""
                clean_date_text = match_date_text.strip() if isinstance(match_date_text, str) else ""
                match_date: date | None = None
                if clean_date_text:
                    try:
                        match_date = parse_transaction_date(clean_date_text, now, zone=client_zone)
                    except InvalidTransactionTime:
                        match_date = None
                matching_candidates = [
                    t for t in available
                    if (not clean_desc or clean_desc.casefold() in t.fields.description.casefold())
                    and (match_date is None or t.fields.occurred.occurred_date == match_date)
                ]
        record_step(
            "Find matching entries",
            f"Found {len(matching_candidates)} matching entry(s).",
            data={"matchCount": len(matching_candidates)},
        )
        raw_reply = match.get("replyMessage")
        if not matching_candidates:
            return LedgerResult({
                "kind": "needs_selection",
                "candidates": [],
                "message": (raw_reply.strip() if isinstance(raw_reply, str) and raw_reply.strip()
                            else "No matching entry found. Describe it in more detail or edit it in Activity."),
            }, 200)
        if len(matching_candidates) > 1:
            shown = matching_candidates[:5]
            return LedgerResult({
                "kind": "needs_selection",
                "operation": operation,
                "candidates": [transaction_view(item) for item in shown],
                "message": (raw_reply.strip() if isinstance(raw_reply, str) and raw_reply.strip()
                            else f"Found {len(matching_candidates)} matching entries — pick the one to {operation}."),
            }, 200)
        target = matching_candidates[0]
        body: dict[str, object] = {
            "operation": operation,
            "targetId": target.id,
            "expectedVersion": target.version,
            "evidenceText": text,
        }
        if operation == "edit":
            current = transaction_view(target)
            edited = self.model.call_function(
                "Apply the user's requested edit to this entry, preserving every field they did not ask to change.\n"
                f"Reference local date: {local_date}.\n"
                "Current entry: " + json.dumps(current, ensure_ascii=False) + f"\nMessage: {text}",
                "edit_transaction",
                _item_schema(),
            )
            if not _valid_item_dict(edited):
                raise InvalidProposal("Missing or unexpected edit fields")
            if not _salary_enabled(self.ledger, owner) and edited.get("category") == "salary":
                raise InvalidProposal("Enable Salary Mode in Settings before creating or viewing salary records")
            normalized = _normalize_item_payload(edited, str(current["occurredDate"]), text, target.version)
            if normalized["occurredTime"] is None:
                normalized["occurredTime"] = current["occurredTime"]
                normalized["timeSource"] = current["timeSource"]
            body.update(normalized)
        proposal = self.ledger.change_in_transaction(tx, owner, body, now, written, zone=client_zone)
        default_msg = {
            "edit": "Edit draft ready — review and confirm.",
            "delete": "Delete preview ready — confirm to remove.",
            "undo": "Restore preview ready — confirm to restore.",
        }[operation]
        message = raw_reply.strip() if isinstance(raw_reply, str) and raw_reply.strip() else default_msg
        return LedgerResult({"kind": "change", "proposal": proposal.body, "message": message}, 200)

    def _answer(
        self,
        owner: str,
        text: str,
        now: datetime,
        history: list[dict[str, str]],
        classification: dict[str, object],
        client_zone: ZoneInfo = LOCAL_ZONE,
    ) -> LedgerResult:
        start, end = self._range(classification, now, client_zone=client_zone)
        totals = self.ledger.store.aggregate(owner, start, end)
        category_expenses = self.ledger.store.category_totals(owner, start, end)
        matching_txs = [
            {
                "id": t.id,
                "date": t.fields.occurred.occurred_date.isoformat(),
                "time": t.fields.occurred.occurred_time.strftime("%H:%M") if t.fields.occurred.occurred_time else None,
                "amount": str(t.fields.money.amount) if t.fields.money else "0",
                "direction": t.fields.direction,
                "category": t.fields.category,
                "description": t.fields.description,
            }
            for t in self.ledger.store.list_transactions(owner)
            if not t.deleted
            and t.fields.occurred.occurred_date is not None
            and start <= t.fields.occurred.occurred_date <= end
        ][:50]
        record_step(
            "Aggregate account totals",
            f"Read totals from {start.isoformat()} to {end.isoformat()} "
            f"({len(category_expenses)} categories, {len(matching_txs)} transactions).",
            data={
                "range": {"start": start.isoformat(), "end": end.isoformat()},
                "totals": totals,
                "categoryCount": len(category_expenses),
                "categories": category_expenses,
                "transactionCount": len(matching_txs),
            },
        )
        context = json.dumps({
            "question": text,
            "history": history,
            "start": start.isoformat(),
            "end": end.isoformat(),
            "totals_vnd": totals,
            "category_expenses_vnd": category_expenses,
            "transactions": matching_txs,
        }, ensure_ascii=False)
        answer = self.model.call_function(
            "Answer the user's finance question concisely in the EXACT language of their question (English for "
            "English, Vietnamese for Vietnamese) using ONLY the provided account data. Do not invent numbers. "
            "Context: " + context,
            "answer_finance",
            _ANSWER_FIELDS,
        ).get("answer")
        if not isinstance(answer, str) or not 1 <= len(answer) <= 2000:
            raise InvalidProposal("Gemini returned an invalid read-only answer")
        record_step("Compose response", "Returned a grounded answer using account-scoped data.")
        return LedgerResult({
            "kind": "qa",
            "message": answer,
            "start": start.isoformat(),
            "end": end.isoformat(),
            "totals": totals,
            "categories": category_expenses,
        }, 200)

    @staticmethod
    def _range(
        classification: dict[str, object], now: datetime, client_zone: ZoneInfo = LOCAL_ZONE,
    ) -> tuple[date, date]:
        local = now.astimezone(client_zone).date()
        period = classification.get("range")
        if period == "today":
            return local, local
        if period == "yesterday":
            return local - timedelta(days=1), local - timedelta(days=1)
        if period == "last_month":
            end = local.replace(day=1) - timedelta(days=1)
            return end.replace(day=1), end
        if period == "this_month":
            return local.replace(day=1), local
        if period == "custom":
            first, last = classification.get("start"), classification.get("end")
            if isinstance(first, str) and isinstance(last, str):
                try:
                    parsed_start = parse_transaction_date(first, now, zone=client_zone)
                    parsed_end = parse_transaction_date(last, now, zone=client_zone)
                    if (parsed_start is not None and parsed_end is not None and
                            0 <= (parsed_end - parsed_start).days <= 366):
                        return parsed_start, parsed_end
                except InvalidTransactionTime:
                    pass
            return local.replace(day=1), local
        date_hint = classification.get("date")
        if not isinstance(date_hint, str):
            date_hint = ""
        try:
            selected = parse_transaction_date(date_hint or None, now, zone=client_zone)
        except InvalidTransactionTime:
            selected = None
        return (selected, selected) if selected else (local.replace(day=1), local)
