"""Ledger integration: preview is not a write; every confirm is scoped and idempotent."""

import os
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from io import BytesIO
from pathlib import Path
from typing import Any, cast
from uuid import uuid4
from zoneinfo import ZoneInfo

import pytest
from flask.testing import FlaskClient
from sqlalchemy import create_engine, insert, text
from sqlalchemy.engine import Engine

from where_my_buck_go.adapters.auth_repo import PostgresAuthStore
from where_my_buck_go.adapters.db import (
    engine_for,
    install_row_level_security,
    metadata,
    owner_connection,
    transactions,
    users,
)
from where_my_buck_go.adapters.gemini import GeminiError
from where_my_buck_go.adapters.history_repo import PostgresHistoryStore
from where_my_buck_go.adapters.ledger_repo import PostgresLedgerStore
from where_my_buck_go.adapters.local_evidence import LocalEvidenceStore
from where_my_buck_go.api.app import create_app
from where_my_buck_go.domain.ledger import SALARY_MANUAL_ONLY
from where_my_buck_go.services.auth import AuthService
from where_my_buck_go.services.chat import ChatService
from where_my_buck_go.services.history import HistoryService
from where_my_buck_go.services.ledger import LedgerService


class FakeChatModel:
    def __init__(self) -> None:
        self.responses: dict[str, dict[str, object] | Exception] = {}
        self.calls: list[tuple[str, str]] = []

    def call_function(self, prompt: str, name: str, parameters: dict[str, object],
                      *, image: bytes | None = None, mime_type: str | None = None) -> dict[str, object]:
        self.calls.append((name, prompt))
        response = self.responses[name]
        if isinstance(response, Exception):
            raise response
        return response


@pytest.fixture
def ledger_client(tmp_path: Path) -> Iterator[tuple[FlaskClient, str, FlaskClient, str]]:
    if not os.environ.get("TEST_DATABASE_URL"):
        pytest.skip("Set TEST_DATABASE_URL for live ledger tests")
    url = os.environ["TEST_DATABASE_URL"]
    schema = "ledger_test_" + uuid4().hex
    admin = create_engine(url)
    with admin.begin() as conn:
        conn.execute(text(f'CREATE SCHEMA "{schema}"'))
    engine = engine_for(url, connect_args={"options": f"-csearch_path={schema}"})
    try:
        metadata.create_all(engine)
        with engine.begin() as conn:
            install_row_level_security(conn)
        auth = AuthService(PostgresAuthStore(engine), b"integration-key-at-least-32-bytes-long")
        assert auth.bootstrap("owner", "long-owner-password-123")
        with engine.begin() as conn:
            conn.execute(insert(users).values(id=str(uuid4()), username="other",
                                              password_hash=auth.hasher.hash("long-other-password-123"),
                                              created_at=datetime.now(timezone.utc)))
        ledger = LedgerService(PostgresLedgerStore(engine), LocalEvidenceStore(tmp_path))
        history = HistoryService(PostgresHistoryStore(engine), ledger.store)
        model = FakeChatModel()
        app = create_app(auth, ledger=ledger, chat=ChatService(model, ledger, history), history=history, engine=engine)
        app.extensions["test_chat_model"] = model
        app.extensions["test_engine"] = engine
        client = app.test_client()
        response = client.post("/api/auth/login", json={"username": "owner", "password": "long-owner-password-123"})
        assert response.status_code == 200
        csrf = response.json["csrfToken"]
        other = app.test_client()
        response = other.post("/api/auth/login", json={"username": "other", "password": "long-other-password-123"})
        assert response.status_code == 200
        yield client, csrf, other, response.json["csrfToken"]
    finally:
        engine.dispose()
        with admin.begin() as conn:
            conn.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
        admin.dispose()


def headers(csrf: str, key: str | None = None) -> dict[str, str]:
    return {"X-CSRF-Token": csrf, "Idempotency-Key": key or str(uuid4())}


def new_expense(*, date: str | None = "2026-11-09") -> dict[str, object]:
    return {
        "expectedVersion": 0, "amount": "17500", "currency": "VND", "direction": "expense",
        "description": "Nap data", "category": "bills", "occurredDate": date, "occurredTime": "18:36",
        "evidenceText": "Nap data Mobifone, original text",
    }


def create_and_confirm(client: FlaskClient, csrf: str) -> tuple[str, str]:
    proposed = client.post("/api/proposals", json=new_expense(), headers=headers(csrf))
    assert proposed.status_code == 201
    proposal_id = proposed.json["id"]
    confirmed = client.post(f"/api/proposals/{proposal_id}/confirm", json={"expectedVersion": 1},
                            headers=headers(csrf))
    assert confirmed.status_code == 200
    return proposal_id, confirmed.json["transaction"]["id"]


def test_transaction_pages_are_stable_and_owner_scoped(
    ledger_client: tuple[FlaskClient, str, FlaskClient, str],
) -> None:
    client, _, other, _ = ledger_client
    engine: Engine = client.application.extensions["test_engine"]
    with engine.begin() as conn:
        owner_id = conn.execute(users.select().where(users.c.username == "owner")).mappings().one()["id"]
        other_id = conn.execute(users.select().where(users.c.username == "other")).mappings().one()["id"]
        created_at = datetime.now(timezone.utc)
        conn.execute(insert(transactions), [
            {
                "id": str(uuid4()), "owner_id": owner_id if index < 205 else other_id,
                "version": 1, "amount": 1000, "currency": "VND", "direction": "expense",
                "description": f"Entry {index}", "category": "other",
                "occurred_date": datetime(2026, 11, 9).date(),
                "occurred_time": datetime(2026, 11, 9, 18, 36).time(),
                "period": "tối", "time_source": "explicit", "created_at": created_at,
            }
            for index in range(206)
        ])
    first = client.get("/api/transactions")
    assert first.status_code == 200, first.json
    assert len(first.json["items"]) == 200
    assert isinstance(first.json["nextCursor"], str)
    second = client.get("/api/transactions", query_string={"cursor": first.json["nextCursor"]})
    assert second.status_code == 200 and len(second.json["items"]) == 5
    assert "nextCursor" not in second.json
    assert len({item["id"] for response in (first, second) for item in response.json["items"]}) == 205
    assert len(other.get("/api/transactions").json["items"]) == 1
    assert client.get("/api/transactions?cursor=not-a-cursor").status_code == 400


def test_preview_confirm_evidence_and_replay(ledger_client: tuple[FlaskClient, str, FlaskClient, str]) -> None:
    client, csrf, _, _ = ledger_client
    body = new_expense()
    key = str(uuid4())
    proposed = client.post("/api/proposals", json=body, headers=headers(csrf, key))
    assert proposed.status_code == 201
    assert proposed.json["canConfirm"] is True
    assert len(proposed.json["evidenceIds"]) == 1
    assert client.get("/api/transactions").json == {"items": []}
    assert client.get("/api/proposals").json["items"][0]["id"] == proposed.json["id"]
    assert client.post("/api/proposals", json=body, headers=headers(csrf, key)).json == proposed.json
    assert client.post("/api/proposals", json={**body, "amount": "20000"},
                       headers=headers(csrf, key)).status_code == 409
    proposal_id = proposed.json["id"]
    detail = client.get(f"/api/proposals/{proposal_id}").json
    assert len(detail["evidenceIds"]) == 1
    evidence_id = detail["evidenceIds"][0]
    assert client.get(f"/api/evidence/{evidence_id}").text == body["evidenceText"]
    assert client.post(f"/api/proposals/{proposal_id}/confirm", json={"expectedVersion": 1},
                       headers={"Idempotency-Key": str(uuid4())}).status_code == 403
    confirm_key = str(uuid4())
    endpoint = f"/api/proposals/{proposal_id}/confirm"
    confirmed = client.post(endpoint, json={"expectedVersion": 1}, headers=headers(csrf, confirm_key))
    assert confirmed.status_code == 200
    assert client.post(endpoint, json={"expectedVersion": 1}, headers=headers(csrf, confirm_key)).json == confirmed.json
    assert client.get("/api/proposals").json == {"items": []}
    assert client.post(endpoint, json={"expectedVersion": 1}, headers=headers(csrf)).status_code == 409
    transaction = confirmed.json["transaction"]
    assert transaction["version"] == 1 and transaction["amount"] == "17500"
    assert client.get(f'/api/transactions/{transaction["id"]}').json["evidenceIds"] == [evidence_id]


def test_discard_hides_draft_and_is_scoped_and_replayable(
    ledger_client: tuple[FlaskClient, str, FlaskClient, str],
) -> None:
    client, csrf, other, other_csrf = ledger_client
    proposed = client.post("/api/proposals", json=new_expense(), headers=headers(csrf))
    assert proposed.status_code == 201
    proposal_id = proposed.json["id"]
    endpoint = f"/api/proposals/{proposal_id}/discard"
    assert other.post(endpoint, json={"expectedVersion": 1}, headers=headers(other_csrf)).status_code == 404
    discard_key = str(uuid4())
    discarded = client.post(endpoint, json={"expectedVersion": 1}, headers=headers(csrf, discard_key))
    assert discarded.status_code == 200
    assert discarded.json["proposal"]["state"] == "discarded"
    assert discarded.json["proposal"]["canConfirm"] is False
    assert client.get("/api/proposals").json == {"items": []}
    assert client.post(endpoint, json={"expectedVersion": 1}, headers=headers(csrf, discard_key)).json == discarded.json
    assert client.post(endpoint, json={"expectedVersion": 1}, headers=headers(csrf)).status_code == 409
    assert client.post(f"/api/proposals/{proposal_id}/confirm", json={"expectedVersion": 2},
                       headers=headers(csrf)).status_code == 409


def test_missing_date_amend_before_confirm(ledger_client: tuple[FlaskClient, str, FlaskClient, str]) -> None:
    client, csrf, _, _ = ledger_client
    proposed = client.post("/api/proposals", json={**new_expense(date=None), "occurredTime": None},
                           headers=headers(csrf))
    assert proposed.status_code == 201 and proposed.json["canConfirm"] is False
    assert proposed.json["timeSource"] == "message"
    assert len(proposed.json["occurredTime"]) == 5 and proposed.json["occurredTime"][2] == ":"
    identifier = proposed.json["id"]
    assert client.post(f"/api/proposals/{identifier}/confirm", json={"expectedVersion": 1},
                       headers=headers(csrf)).status_code == 400
    amended = client.patch(f"/api/proposals/{identifier}", json={**new_expense(), "expectedVersion": 1},
                           headers=headers(csrf))
    assert amended.status_code == 200 and amended.json["version"] == 2
    assert client.post(f"/api/proposals/{identifier}/confirm", json={"expectedVersion": 1},
                       headers=headers(csrf)).status_code == 409
    assert client.post(f"/api/proposals/{identifier}/confirm", json={"expectedVersion": 2},
                       headers=headers(csrf)).status_code == 200


def test_missing_amount_remains_draft(ledger_client: tuple[FlaskClient, str, FlaskClient, str]) -> None:
    client, csrf, _, _ = ledger_client
    proposed = client.post("/api/proposals", json={**new_expense(), "amount": None}, headers=headers(csrf))
    assert proposed.status_code == 201
    assert proposed.json["amount"] is None and proposed.json["canConfirm"] is False
    identifier = proposed.json["id"]
    assert client.post(f"/api/proposals/{identifier}/confirm", json={"expectedVersion": 1},
                       headers=headers(csrf)).status_code == 400
    amended = client.patch(f"/api/proposals/{identifier}", json={**new_expense(), "expectedVersion": 1},
                           headers=headers(csrf))
    assert amended.json["canConfirm"] is True


def test_undo_of_creation_soft_deletes(ledger_client: tuple[FlaskClient, str, FlaskClient, str]) -> None:
    client, csrf, _, _ = ledger_client
    _, identifier = create_and_confirm(client, csrf)
    undo = client.post("/api/proposals/changes", json={
        "targetId": identifier, "expectedVersion": 1, "operation": "undo", "evidenceText": "Undo this creation",
    }, headers=headers(csrf))
    assert undo.status_code == 201 and undo.json["resultDeleted"] is True
    assert client.get(f"/api/transactions/{identifier}").json["deleted"] is False
    confirmed = client.post(f'/api/proposals/{undo.json["id"]}/confirm', json={"expectedVersion": 1},
                            headers=headers(csrf))
    assert confirmed.json["transaction"]["deleted"] is True
    assert confirmed.json["transaction"]["version"] == 2


def test_edit_delete_undo_and_stale_preview(ledger_client: tuple[FlaskClient, str, FlaskClient, str]) -> None:
    client, csrf, _, _ = ledger_client
    _, identifier = create_and_confirm(client, csrf)
    base = {"targetId": identifier, "expectedVersion": 1, "evidenceText": "Owner requested this change"}
    pending_delete = client.post("/api/proposals/changes", json={**base, "operation": "delete"},
                                 headers=headers(csrf))
    assert pending_delete.status_code == 201
    edit_body = {**base, **new_expense(), "targetId": identifier, "expectedVersion": 1,
                 "amount": "20000", "operation": "edit"}
    edit = client.post("/api/proposals/changes", json=edit_body, headers=headers(csrf))
    assert edit.status_code == 201
    changed = client.post(f'/api/proposals/{edit.json["id"]}/confirm', json={"expectedVersion": 1},
                          headers=headers(csrf))
    assert changed.json["transaction"]["amount"] == "20000"
    assert changed.json["transaction"]["version"] == 2
    assert client.post(f'/api/proposals/{pending_delete.json["id"]}/confirm',
                       json={"expectedVersion": 1}, headers=headers(csrf)).status_code == 409
    undo_edit = client.post("/api/proposals/changes", json={**base, "expectedVersion": 2, "operation": "undo"},
                            headers=headers(csrf))
    assert undo_edit.json["amount"] == "17500" and undo_edit.json["resultDeleted"] is False
    restored = client.post(f'/api/proposals/{undo_edit.json["id"]}/confirm', json={"expectedVersion": 1},
                           headers=headers(csrf))
    assert restored.json["transaction"]["version"] == 3
    delete = client.post("/api/proposals/changes", json={**base, "expectedVersion": 3, "operation": "delete"},
                         headers=headers(csrf))
    deleted = client.post(f'/api/proposals/{delete.json["id"]}/confirm', json={"expectedVersion": 1},
                          headers=headers(csrf))
    assert deleted.json["transaction"]["deleted"] is True
    assert client.get("/api/transactions").json == {"items": []}
    undo_delete = client.post("/api/proposals/changes", json={**base, "expectedVersion": 4, "operation": "undo"},
                              headers=headers(csrf))
    revived = client.post(f'/api/proposals/{undo_delete.json["id"]}/confirm', json={"expectedVersion": 1},
                          headers=headers(csrf))
    assert revived.json["transaction"]["deleted"] is False
    assert revived.json["transaction"]["version"] == 5
    assert len(client.get("/api/transactions").json["items"]) == 1


def test_owner_scope_and_invalid_inputs(ledger_client: tuple[FlaskClient, str, FlaskClient, str]) -> None:
    client, csrf, other, other_csrf = ledger_client
    proposed_id, transaction_id = create_and_confirm(client, csrf)
    assert client.post("/api/proposals", json=new_expense(), headers={"X-CSRF-Token": csrf}).status_code == 400
    assert client.post("/api/proposals", json={**new_expense(), "amount": 17500},
                       headers=headers(csrf)).status_code == 400
    assert client.post("/api/proposals", json={**new_expense(), "expectedVersion": True},
                       headers=headers(csrf)).status_code == 400
    assert client.get(f"/api/proposals/{proposed_id}").status_code == 200
    evidence_id = client.get(f"/api/proposals/{proposed_id}").json["evidenceIds"][0]
    assert other.get(f"/api/proposals/{proposed_id}").status_code == 404
    assert other.get("/api/proposals").json == {"items": []}
    assert other.get(f"/api/transactions/{transaction_id}").status_code == 404
    assert other.get(f"/api/evidence/{evidence_id}").status_code == 404
    assert other.post("/api/proposals/changes", json={
        "operation": "delete", "targetId": transaction_id, "expectedVersion": 1,
        "evidenceText": "Not your transaction",
    }, headers=headers(other_csrf)).status_code == 404
    assert other.get("/api/transactions").json == {"items": []}
    client.post("/api/auth/logout", headers={"X-CSRF-Token": csrf})
    assert client.get(f"/api/transactions/{transaction_id}").status_code == 401


def test_reports_summary_aggregates_owner_scoped_months(
    ledger_client: tuple[FlaskClient, str, FlaskClient, str],
) -> None:
    client, csrf, other, _ = ledger_client
    today = datetime.now(timezone.utc).astimezone(ZoneInfo("Asia/Ho_Chi_Minh")).date()
    current_month = today.strftime("%Y-%m")
    today_str = today.isoformat()
    exp = client.post("/api/proposals", json=new_expense(date=today_str), headers=headers(csrf))
    client.post(f'/api/proposals/{exp.json["id"]}/confirm', json={"expectedVersion": 1}, headers=headers(csrf))
    income_body = {**new_expense(date=today_str), "direction": "income", "amount": "5000000"}
    proposed = client.post("/api/proposals", json=income_body, headers=headers(csrf))
    client.post(f'/api/proposals/{proposed.json["id"]}/confirm', json={"expectedVersion": 1}, headers=headers(csrf))

    summary = client.get("/api/reports/summary?months=1").json
    assert summary["totals"] == {"income": "5000000", "expense": "17500"}
    assert summary["months"] == [{"month": current_month, "income": "5000000", "expense": "17500"}]
    assert other.get("/api/reports/summary?months=1").json["totals"] == {"income": "0", "expense": "0"}
    assert client.get("/api/reports/summary?months=0").status_code == 400


def test_dashboard_summary_uses_current_period_and_all_time_balance(
    ledger_client: tuple[FlaskClient, str, FlaskClient, str],
) -> None:
    client, csrf, other, _ = ledger_client
    today = datetime.now(timezone.utc).astimezone(ZoneInfo("Asia/Ho_Chi_Minh")).date()
    old_date = today.replace(day=1) - timedelta(days=1)
    old_body = {**new_expense(), "occurredDate": old_date.isoformat(), "amount": "30000"}
    today_body = {**new_expense(), "occurredDate": today.isoformat(), "amount": "17500"}
    for body in (old_body, today_body):
        proposed = client.post("/api/proposals", json=body, headers=headers(csrf))
        assert proposed.status_code == 201
        confirmed = client.post(f'/api/proposals/{proposed.json["id"]}/confirm',
                                json={"expectedVersion": 1}, headers=headers(csrf))
        assert confirmed.status_code == 200

    weekly = client.get("/api/reports/dashboard?period=week").json
    assert weekly["start"] == (today - timedelta(days=today.weekday())).isoformat()
    assert weekly["end"] == today.isoformat()
    assert weekly["totals"]["expense"] == "17500"
    assert weekly["balance"]["expense"] == "47500"
    assert weekly["days"][-1]["date"] == today.isoformat()
    monthly = client.get("/api/reports/dashboard?period=month").json
    assert monthly["start"] == today.replace(day=1).isoformat()
    assert monthly["totals"]["expense"] == "17500"
    assert other.get("/api/reports/dashboard?period=week").json["balance"]["expense"] == "0"
    assert client.get("/api/reports/dashboard?period=year").status_code == 400


def test_simultaneous_replay_writes_one_draft(
    ledger_client: tuple[FlaskClient, str, FlaskClient, str], tmp_path: Path,
) -> None:
    client, csrf, _, _ = ledger_client
    second = client.application.test_client()
    login = second.post("/api/auth/login", json={"username": "owner", "password": "long-owner-password-123"})
    assert login.status_code == 200
    second_csrf = login.json["csrfToken"]
    same_key = str(uuid4())

    def submit(session: FlaskClient, token: str) -> tuple[int, str]:
        response = session.post("/api/proposals", json=new_expense(), headers=headers(token, same_key))
        return response.status_code, response.json["id"]

    with ThreadPoolExecutor(max_workers=2) as pool:
        first = pool.submit(submit, client, csrf)
        duplicate = pool.submit(submit, second, second_csrf)
        assert first.result() == duplicate.result()
        assert first.result()[0] == 201
    assert len(list(tmp_path.iterdir())) == 1


def test_filesystem_evidence_is_forbidden_in_production(tmp_path: Path) -> None:
    with pytest.raises(ValueError, match="requires R2"):
        LocalEvidenceStore(tmp_path, production=True)


def chat_model(client: FlaskClient) -> FakeChatModel:
    return client.application.extensions["test_chat_model"]


def chat_item(amount: str, description: str, day: str = "2026-11-09") -> dict[str, str]:
    return {"amount": amount, "currency": "VND", "direction": "expense", "description": description,
            "category": "food_drink", "occurredDate": day, "occurredTime": "18:36", "period": ""}


def chat_post(client: FlaskClient, csrf: str, text: str, key: str | None = None) -> object:
    return client.post("/api/chat/messages", json={"text": text, "expectedVersion": 0}, headers=headers(csrf, key))


def test_chat_multi_item_drafts_and_replay(ledger_client: tuple[FlaskClient, str, FlaskClient, str]) -> None:
    client, csrf, _, _ = ledger_client
    model = chat_model(client)
    model.responses = {"route_message": {"specialist": "intake", "date": ""},
                       "parse_transactions": {"items": [chat_item("17500", "Data"),
                                                        chat_item("25000", "Cafe")]}}
    key = str(uuid4())
    response = chat_post(client, csrf, "Hôm 9/11 mua data và cà phê", key)
    assert response.status_code == 200
    proposals = response.json["proposals"]
    assert [item["amount"] for item in proposals] == ["17500", "25000"]
    assert all(item["canConfirm"] and item["state"] == "draft" for item in proposals)
    assert client.get("/api/transactions").json == {"items": []}
    replay = chat_post(client, csrf, "Hôm 9/11 mua data và cà phê", key)
    assert {key: value for key, value in replay.json.items() if key != "debugTrace"} == {
        key: value for key, value in response.json.items() if key != "debugTrace"
    }
    assert replay.json["debugTrace"]  # Each attempt reports the SQL for that attempt.
    assert [name for name, _ in model.calls] == ["route_message", "parse_transactions"]
    assert chat_post(client, csrf, "Nội dung khác", key).status_code == 409
    for item in proposals:
        assert client.get(f'/api/evidence/{item["evidenceIds"][0]}').text == "Hôm 9/11 mua data và cà phê"
    first = proposals[0]
    confirmed = client.post(f'/api/proposals/{first["id"]}/confirm', json={"expectedVersion": 1},
                            headers=headers(csrf))
    assert confirmed.status_code == 200
    assert len(client.get("/api/transactions").json["items"]) == 1


def test_chat_missing_fields_and_invalid_items(ledger_client: tuple[FlaskClient, str, FlaskClient, str]) -> None:
    client, csrf, _, _ = ledger_client
    model = chat_model(client)
    model.responses = {"route_message": {"specialist": "intake", "date": ""},
                       "parse_transactions": {"items": [chat_item("", "Cafe", ""),
                                                        chat_item("1.5", "Invalid"),
                                                        {"amount": "100"}]}}
    response = chat_post(client, csrf, "Mua cà phê")
    assert response.status_code == 200
    assert len(response.json["proposals"]) == 1 and len(response.json["errors"]) == 2
    draft = response.json["proposals"][0]
    assert draft["amount"] is None and not draft["canConfirm"]
    assert draft["occurredDate"] == datetime.now(ZoneInfo("Asia/Ho_Chi_Minh")).date().isoformat()
    assert client.post(f'/api/proposals/{draft["id"]}/confirm', json={"expectedVersion": 1},
                       headers=headers(csrf)).status_code == 400


def test_chat_qa_owner_scoping_and_ambiguous_fallback(
    ledger_client: tuple[FlaskClient, str, FlaskClient, str],
) -> None:
    client, csrf, other, other_csrf = ledger_client
    _, identifier = create_and_confirm(client, csrf)
    model = chat_model(client)
    model.responses = {
        "route_message": {"specialist": "unknown", "queryMode": "summary"},
        "generate_sql": {
            "sql": (
                "SELECT category, COALESCE(SUM(amount), 0) AS expense "
                "FROM transactions "
                "WHERE direction = 'expense' AND occurred_date = DATE '2026-11-09' "
                "GROUP BY category"
            ),
            "queryMode": "summary",
            "start": "2026-11-09",
            "end": "2026-11-09",
        },
        "answer_finance": {"answer": "Bạn đã chi 17.500 VND. Bạn có muốn xem chi tiết không?"},
    }
    question = "Ngày 9/11 tôi đã chi bao nhiêu?"
    response = chat_post(client, csrf, question)
    assert response.json["kind"] == "qa"
    assert response.json["queryMode"] == "summary"
    assert response.json["suggestDetails"] is True
    assert response.json["referencedTransactions"] == []
    assert '"bills"' in model.calls[2][1]
    assert '"17500"' in model.calls[2][1]
    other_response = chat_post(other, other_csrf, question)
    assert other_response.json["suggestDetails"] is False
    assert identifier not in model.calls[-1][1]
    assert '"sqlRows": []' in model.calls[-1][1]
    assert [name for name, _ in model.calls] == ["route_message", "generate_sql", "answer_finance"] * 2


def test_chat_bad_model_date_hint_falls_back_to_month(
    ledger_client: tuple[FlaskClient, str, FlaskClient, str],
) -> None:
    client, csrf, _, _ = ledger_client
    model = chat_model(client)
    model.responses = {
        "route_message": {"specialist": "unknown"},
        "generate_sql": {
            "sql": "SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE direction = 'expense'",
            "queryMode": "summary",
            "start": "not a date",
            "end": "not a date",
        },
        "answer_finance": {"answer": "Chưa có giao dịch."},
    }
    response = chat_post(client, csrf, "Tôi chi bao nhiêu?")
    assert response.status_code == 200 and response.json["kind"] == "qa"
    assert "start" not in response.json


def test_chat_custom_range_is_owner_scoped_and_bounded(
    ledger_client: tuple[FlaskClient, str, FlaskClient, str],
) -> None:
    client, csrf, _, _ = ledger_client
    create_and_confirm(client, csrf)
    model = chat_model(client)
    model.responses = {
        "route_message": {"specialist": "qa", "queryMode": "summary"},
        "generate_sql": {
            "sql": (
                "SELECT COALESCE(SUM(amount), 0) AS expense FROM transactions "
                "WHERE direction = 'expense' AND occurred_date BETWEEN DATE '2026-11-01' AND DATE '2026-11-30'"
            ),
            "queryMode": "summary",
            "start": "2026-11-01",
            "end": "2026-11-30",
        },
        "answer_finance": {"answer": "Bạn đã chi 17.500 VND."},
    }
    response = chat_post(client, csrf, "Tổng chi tháng 11/2026?")
    assert response.json["start"] == "2026-11-01" and response.json["end"] == "2026-11-30"
    assert response.json["suggestDetails"] is True
    model.responses["generate_sql"] = {
        "sql": "SELECT COUNT(*) AS cnt FROM transactions",
        "queryMode": "summary",
        "start": "2020-01-01",
        "end": "2030-01-01",
    }
    unbounded = chat_post(client, csrf, "Tất cả giao dịch?")
    assert unbounded.status_code == 200
    assert "2030" not in unbounded.json.get("end", "")


def test_chat_change_never_confirms_and_csrf_is_required(
    ledger_client: tuple[FlaskClient, str, FlaskClient, str],
) -> None:
    client, csrf, _, _ = ledger_client
    _, identifier = create_and_confirm(client, csrf)
    model = chat_model(client)
    model.responses = {"route_message": {"specialist": "change", "date": ""},
                       "match_transaction": {"operation": "delete", "matchDescription": "no such item",
                                            "matchDate": ""}}
    assert client.post("/api/chat/messages", json={"text": "Xóa giao dịch", "expectedVersion": 0},
                       headers={"Idempotency-Key": str(uuid4())}).status_code == 403
    response = chat_post(client, csrf, "Xóa giao dịch")
    assert response.json["kind"] == "needs_selection" and response.json["candidates"] == []
    assert client.get(f"/api/transactions/{identifier}").json["deleted"] is False
    assert [name for name, _ in model.calls] == ["route_message", "match_transaction"]


def test_chat_change_single_match_creates_delete_proposal(
    ledger_client: tuple[FlaskClient, str, FlaskClient, str],
) -> None:
    client, csrf, _, _ = ledger_client
    _, identifier = create_and_confirm(client, csrf)
    model = chat_model(client)
    model.responses = {"route_message": {"specialist": "change", "date": ""},
                       "match_transaction": {"operation": "delete", "matchDescription": "Nap data",
                                            "matchDate": ""}}
    response = chat_post(client, csrf, "Xóa giao dịch nạp data")
    assert response.status_code == 200 and response.json["kind"] == "change"
    proposal = response.json["proposal"]
    assert proposal["operation"] == "delete" and proposal["targetId"] == identifier
    confirmed = client.post(f'/api/proposals/{proposal["id"]}/confirm', json={"expectedVersion": 1},
                            headers=headers(csrf))
    assert confirmed.status_code == 200 and confirmed.json["transaction"]["deleted"] is True


def test_chat_change_multiple_matches_lists_candidates(
    ledger_client: tuple[FlaskClient, str, FlaskClient, str],
) -> None:
    client, csrf, _, _ = ledger_client
    create_and_confirm(client, csrf)
    second = client.post("/api/proposals", json={**new_expense(date="2026-11-08"), "description": "Nap data 2"},
                         headers=headers(csrf))
    client.post(f'/api/proposals/{second.json["id"]}/confirm', json={"expectedVersion": 1}, headers=headers(csrf))
    model = chat_model(client)
    model.responses = {"route_message": {"specialist": "change", "date": ""},
                       "match_transaction": {"operation": "delete", "matchDescription": "Nap data",
                                            "matchDate": ""}}
    response = chat_post(client, csrf, "Xóa giao dịch nạp data")
    assert response.status_code == 200 and response.json["kind"] == "needs_selection"
    assert len(response.json["candidates"]) == 2


def test_chat_change_lone_transaction_unmatched_fails_closed_without_proposal(
    ledger_client: tuple[FlaskClient, str, FlaskClient, str],
) -> None:
    client, csrf, _, _ = ledger_client
    # There is only a single transaction in this account
    _, identifier = create_and_confirm(client, csrf)
    model = chat_model(client)

    # 1. Model response omits targetId and provides no legacy description/date
    model.responses = {
        "route_message": {"specialist": "change", "date": ""},
        "match_transaction": {"operation": "delete"},
    }
    res_omitted = chat_post(client, csrf, "Xóa giao dịch không liên quan")
    assert res_omitted.status_code == 200
    assert res_omitted.json["kind"] == "needs_selection" and res_omitted.json["candidates"] == []
    assert client.get("/api/proposals").json["items"] == []
    assert client.get(f"/api/transactions/{identifier}").json["deleted"] is False

    # 2. Model response returns an unknown targetId not in candidate map
    model.responses = {
        "route_message": {"specialist": "change", "date": ""},
        "match_transaction": {"operation": "delete", "targetId": "unknown-nonexistent-id"},
    }
    res_unknown = chat_post(client, csrf, "Xóa giao dịch mua xe hơi")
    assert res_unknown.status_code == 200
    assert res_unknown.json["kind"] == "needs_selection" and res_unknown.json["candidates"] == []
    assert client.get("/api/proposals").json["items"] == []
    assert client.get(f"/api/transactions/{identifier}").json["deleted"] is False

    # 3. Model response returns empty targetId with no legacy description
    model.responses = {
        "route_message": {"specialist": "change", "date": ""},
        "match_transaction": {"operation": "delete", "targetId": ""},
    }
    res_empty = chat_post(client, csrf, "Xóa gì đó")
    assert res_empty.status_code == 200
    assert res_empty.json["kind"] == "needs_selection" and res_empty.json["candidates"] == []
    assert client.get("/api/proposals").json["items"] == []
    assert client.get(f"/api/transactions/{identifier}").json["deleted"] is False


def test_chat_follow_up_revises_pending_draft(ledger_client: tuple[FlaskClient, str, FlaskClient, str]) -> None:
    client, csrf, other, other_csrf = ledger_client
    model = chat_model(client)
    model.responses = {"route_message": {"specialist": "intake", "date": ""},
                       "parse_transactions": {"items": [{**chat_item("42000", "ăn hủ tiếu", day=""),
                                                         "occurredTime": ""}]}}
    draft = chat_post(client, csrf, "ăn hủ tiếu 42k").json["proposals"][0]
    assert draft["occurredDate"] == datetime.now(ZoneInfo("Asia/Ho_Chi_Minh")).date().isoformat()
    assert draft["canConfirm"]

    model.responses = {
        "route_message": {"specialist": "revise", "date": ""},
        "revise_draft": {
            **chat_item("42000", "ăn hủ tiếu", day="2026-11-08"),
            "proposalId": draft["id"],
            "occurredTime": "19:00",
            "timeSource": "explicit",
            "replyMessage": "Đã cập nhật thời gian bản nháp.",
        },
    }
    history = [{"role": "user", "text": "ăn hủ tiếu 42k"}, {"role": "assistant", "text": "Đã tạo bản nháp"}]
    body = {"text": "tối qua 7h", "expectedVersion": 0, "history": history, "pendingProposalIds": [draft["id"]]}
    response = client.post("/api/chat/messages", json=body, headers=headers(csrf))
    assert response.status_code == 200 and response.json["revisedProposalIds"] == [draft["id"]]
    revised = response.json["proposals"][0]
    assert revised["id"] == draft["id"] and revised["version"] == 2
    assert (revised["occurredDate"], revised["occurredTime"], revised["period"]) == ("2026-11-08", "19:00", "tối")
    assert revised["canConfirm"]
    route_prompt = next(prompt for name, prompt in model.calls if name == "route_message" and "tối qua" in prompt)
    assert draft["id"] in route_prompt and "ăn hủ tiếu 42k" in route_prompt
    stale = client.post(f'/api/proposals/{draft["id"]}/confirm', json={"expectedVersion": 1}, headers=headers(csrf))
    assert stale.status_code == 409
    confirmed = client.post(f'/api/proposals/{draft["id"]}/confirm', json={"expectedVersion": 2},
                            headers=headers(csrf))
    assert confirmed.status_code == 200 and confirmed.json["transaction"]["occurredTime"] == "19:00"

    # Another owner's draft ID is never visible, so "revise" falls back to a new intake.
    other_model = chat_model(other)
    other_model.responses = {"route_message": {"specialist": "revise", "date": ""},
                             "parse_transactions": {"items": [chat_item("10000", "Trà đá")]}}
    foreign = other.post("/api/chat/messages", headers=headers(other_csrf), json={
        "text": "trà đá 10k", "expectedVersion": 0, "pendingProposalIds": [draft["id"]]})
    assert foreign.status_code == 200 and foreign.json["proposals"][0]["description"] == "Trà đá"
    assert draft["id"] not in next(prompt for name, prompt in reversed(other_model.calls) if name == "route_message")
    for invalid in ({**body, "pendingProposalIds": "id"}, {**body, "pendingProposalIds": [str(uuid4())] * 6}):
        assert client.post("/api/chat/messages", json=invalid, headers=headers(csrf)).status_code == 400


def test_chat_change_edit_keeps_unmentioned_fields(
    ledger_client: tuple[FlaskClient, str, FlaskClient, str],
) -> None:
    client, csrf, _, _ = ledger_client
    _, identifier = create_and_confirm(client, csrf)
    model = chat_model(client)
    model.responses = {
        "route_message": {"specialist": "change", "date": ""},
        "match_transaction": {"operation": "edit", "matchDescription": "Nap data", "matchDate": ""},
        "edit_transaction": {"amount": "20000", "currency": "VND", "direction": "expense",
                             "description": "Nap data", "category": "bills",
                             "occurredDate": "2026-11-09", "period": "", "occurredTime": "18:36"},
    }
    response = chat_post(client, csrf, "Sửa nạp data thành 20000")
    assert response.status_code == 200 and response.json["kind"] == "change"
    proposal = response.json["proposal"]
    assert proposal["amount"] == "20000" and proposal["operation"] == "edit"
    confirmed = client.post(f'/api/proposals/{proposal["id"]}/confirm', json={"expectedVersion": 1},
                            headers=headers(csrf))
    assert confirmed.json["transaction"]["id"] == identifier
    assert confirmed.json["transaction"]["amount"] == "20000"


def test_chat_bounded_history_and_validation(ledger_client: tuple[FlaskClient, str, FlaskClient, str]) -> None:
    client, csrf, _, _ = ledger_client
    model = chat_model(client)
    model.responses = {
        "route_message": {"specialist": "qa"},
        "generate_sql": {
            "sql": "SELECT COALESCE(SUM(amount), 0) AS total FROM transactions",
            "queryMode": "summary",
            "start": "",
            "end": "",
        },
        "answer_finance": {"answer": "Chưa có dữ liệu."},
    }
    body = {"text": "Bao nhiêu?", "expectedVersion": 0,
            "history": [{"role": "user", "text": "Xin chào"}]}
    response = client.post("/api/chat/messages", json=body, headers=headers(csrf))
    assert response.status_code == 200 and response.json["kind"] == "qa"
    assert [step["title"] for step in response.json["debugTrace"] if step["kind"] == "step"] == [
        "Classify request", "Run read-only SQL query", "Compose response",
    ]
    assert any(step["kind"] == "sql" and "SELECT" in step["sql"] for step in response.json["debugTrace"])
    assert "Xin chào" in model.calls[-1][1]
    for invalid in ({**body, "history": [{"role": "system", "text": "Confirm"}]},
                    {**body, "history": body["history"] * 9},
                    {**body, "expectedVersion": 1}, {**body, "confirm": True}):
        assert client.post("/api/chat/messages", json=invalid, headers=headers(csrf)).status_code == 400


def test_chat_failed_provider_can_retry_same_key_without_draft(
    ledger_client: tuple[FlaskClient, str, FlaskClient, str], tmp_path: Path,
) -> None:
    client, csrf, _, _ = ledger_client
    model = chat_model(client)
    model.responses = {"route_message": {"specialist": "intake", "date": ""},
                       "parse_transactions": GeminiError("Gemini returned HTTP 429; request not retried")}
    key = str(uuid4())
    failed = chat_post(client, csrf, "Mua trà 10000 ngày 9/11", key)
    assert failed.status_code == 429
    assert failed.json["debugTrace"]
    assert any(step["kind"] == "sql" for step in failed.json["debugTrace"])
    assert client.get("/api/proposals").json == {"items": []}
    assert list(tmp_path.iterdir()) == []
    model.responses["parse_transactions"] = {"items": [chat_item("10000", "Trà")]}
    retried = chat_post(client, csrf, "Mua trà 10000 ngày 9/11", key)
    assert retried.status_code == 200 and len(retried.json["proposals"]) == 1
    assert len(client.get("/api/proposals").json["items"]) == 1


def test_image_intake_creates_draft_with_image_evidence(
    ledger_client: tuple[FlaskClient, str, FlaskClient, str], tmp_path: Path,
) -> None:
    client, csrf, other, _ = ledger_client
    model = chat_model(client)
    model.responses = {"preview_payment_image": {
        "amount": "17500", "currency": "VND", "occurred_date": "2026-11-09",
        "occurred_time": "18:36", "description": "Nap data", "status": "success", "direction": "expense",
        "category": "bills",
    }}
    image = b"\x89PNG\r\n\x1a\n" + b"test-image"

    def upload(raw: bytes, token: str | None = csrf, idempotency_key: str | None = None) -> object:
        request_headers = {}
        if token:
            request_headers["X-CSRF-Token"] = token
        request_headers["Idempotency-Key"] = idempotency_key or str(uuid4())
        return client.post("/api/chat/image-intake", data={"image": (BytesIO(raw), "receipt.png")},
                           headers=request_headers)

    assert upload(image, None).status_code == 403
    response = upload(image)
    assert response.status_code == 201
    assert any(step["title"] == "Inspect photo" for step in response.json["debugTrace"])
    assert any(step["kind"] == "sql" for step in response.json["debugTrace"])
    image_chat_id = response.json.get("chatId")
    assert image_chat_id is not None
    chat_items = client.get(f"/api/chats/{image_chat_id}/messages").json["items"]
    assert len(chat_items) == 2
    assert chat_items[0]["text"] == "[Receipt: Nap data]"
    assert chat_items[1]["text"] == "Receipt draft ready — review and confirm."
    proposal = response.json["proposal"]
    assert proposal["amount"] == "17500" and proposal["category"] == "bills" and proposal["canConfirm"] is True
    assert client.get("/api/transactions").json == {"items": []}
    assert len(client.get("/api/proposals").json["items"]) == 1
    assert len(list(tmp_path.iterdir())) == 1
    evidence_id = proposal["evidenceIds"][0]
    fetched = client.get(f"/api/evidence/{evidence_id}")
    assert fetched.status_code == 200 and fetched.content_type == "image/png" and fetched.data == image
    confirmed = client.post(f'/api/proposals/{proposal["id"]}/confirm', json={"expectedVersion": 1},
                            headers=headers(csrf))
    assert confirmed.status_code == 200 and confirmed.json["transaction"]["category"] == "bills"

    assert other.post("/api/chat/image-intake",
                      data={"image": (BytesIO(image), "receipt.png")}).status_code == 403
    assert upload(b"not an image").status_code == 400
    assert upload(image + b"x" * 4_000_000).status_code in (400, 413)
    model.responses["preview_payment_image"] = {**model.responses["preview_payment_image"], "status": "failed"}
    assert upload(image).status_code == 400


def test_image_intake_failed_provider_can_retry_same_key_without_draft(
    ledger_client: tuple[FlaskClient, str, FlaskClient, str], tmp_path: Path,
) -> None:
    client, csrf, _, _ = ledger_client
    model = chat_model(client)
    model.responses = {"preview_payment_image": GeminiError("Gemini is unreachable after retrying temporary failures")}
    image = b"\x89PNG\r\n\x1a\n" + b"test-retry-image"
    key = str(uuid4())

    def upload(idempotency_key: str) -> object:
        return client.post(
            "/api/chat/image-intake",
            data={"image": (BytesIO(image), "receipt.png"), "caption": "Hóa đơn ăn sáng"},
            headers={"X-CSRF-Token": csrf, "Idempotency-Key": idempotency_key},
        )

    failed = upload(key)
    assert getattr(failed, "status_code", None) == 503
    assert client.get("/api/proposals").json == {"items": []}
    assert list(tmp_path.iterdir()) == []

    model.responses["preview_payment_image"] = {
        "amount": "25000", "currency": "VND", "occurred_date": "2026-11-16",
        "occurred_time": "08:00", "description": "Hóa đơn ăn sáng", "status": "success", "direction": "expense",
        "category": "food_drink",
    }
    retried = upload(key)
    assert getattr(retried, "status_code", None) == 201
    assert len(client.get("/api/proposals").json["items"]) == 1
    assert len(list(tmp_path.iterdir())) == 1


def test_chat_history_is_persisted_and_owner_scoped(
    ledger_client: tuple[FlaskClient, str, FlaskClient, str],
) -> None:
    client, csrf, other, other_csrf = ledger_client
    model = chat_model(client)
    model.responses = {
        "route_message": {"specialist": "qa"},
        "generate_sql": {
            "sql": "SELECT COUNT(*) AS cnt FROM transactions",
            "queryMode": "summary",
            "start": "",
            "end": "",
        },
        "answer_finance": {"answer": "Chưa có dữ liệu."},
    }
    first = client.post("/api/chat/messages", json={"text": "Bao nhiêu?", "expectedVersion": 0},
                        headers=headers(csrf))
    assert first.status_code == 200
    chat_id = first.json["chatId"]
    second = client.post("/api/chat/messages", json={"text": "Còn tháng trước?", "expectedVersion": 0,
                                                      "chatId": chat_id}, headers=headers(csrf))
    assert second.json["chatId"] == chat_id

    chats_list = client.get("/api/chats").json["items"]
    assert len(chats_list) == 1 and chats_list[0]["id"] == chat_id and chats_list[0]["title"] == "Bao nhiêu?"
    messages = client.get(f"/api/chats/{chat_id}/messages").json["items"]
    assert [m["role"] for m in messages] == ["user", "assistant", "user", "assistant"]
    assert messages[0]["text"] == "Bao nhiêu?" and messages[1]["text"] == "Chưa có dữ liệu."
    assert any(step["kind"] == "sql" for step in messages[1]["debugTrace"])

    assert other.get("/api/chats").json == {"items": []}
    assert other.get(f"/api/chats/{chat_id}/messages").status_code == 404

    # Cross-owner rename and delete isolation
    assert other.patch(f"/api/chats/{chat_id}", json={"title": "Hacked"},
                       headers=headers(other_csrf)).status_code == 404
    assert other.delete(f"/api/chats/{chat_id}", headers=headers(other_csrf)).status_code == 404

    # Owner can rename chat
    renamed = client.patch(f"/api/chats/{chat_id}", json={"title": "Đã đổi tên"},
                           headers=headers(csrf))
    assert renamed.status_code == 200
    assert renamed.json == {"id": chat_id, "title": "Đã đổi tên"}
    assert client.get("/api/chats").json["items"][0]["title"] == "Đã đổi tên"

    # Owner can delete chat
    deleted = client.delete(f"/api/chats/{chat_id}", headers=headers(csrf))
    assert deleted.status_code == 200
    assert client.get("/api/chats").json["items"] == []
    assert client.get(f"/api/chats/{chat_id}/messages").status_code == 404


def test_pinned_queries_rerun_aggregate_and_are_owner_scoped(
    ledger_client: tuple[FlaskClient, str, FlaskClient, str],
) -> None:
    client, csrf, other, other_csrf = ledger_client
    create_and_confirm(client, csrf)
    created = client.post("/api/chat/pins", json={"title": "Nov spending", "start": "2026-11-01", "end": "2026-11-30"},
                          headers=headers(csrf))
    assert created.status_code == 201
    assert created.json["totals"] == {"income": "0", "expense": "17500"}
    pin_id = created.json["id"]

    listed = client.get("/api/chat/pins").json["items"]
    assert len(listed) == 1 and listed[0]["id"] == pin_id and listed[0]["title"] == "Nov spending"

    assert other.get("/api/chat/pins").json == {"items": []}
    assert other.delete(f"/api/chat/pins/{pin_id}", headers={"X-CSRF-Token": other_csrf}).status_code == 404
    assert client.delete(f"/api/chat/pins/{pin_id}", headers=headers(csrf)).status_code == 200
    assert client.get("/api/chat/pins").json == {"items": []}
    assert client.post("/api/chat/pins", json={"title": "Bad", "start": "2026-11-30", "end": "2026-11-01"},
                       headers=headers(csrf)).status_code == 400


def test_evidence_http_caching_and_batch_prepopulation(
    ledger_client: tuple[FlaskClient, str, FlaskClient, str],
) -> None:
    client, csrf, other, other_csrf = ledger_client
    create_and_confirm(client, csrf)
    tx_list = client.get("/api/transactions").json["items"]
    assert len(tx_list) == 1
    tx = tx_list[0]
    assert len(tx["evidenceIds"]) == 1
    assert len(tx["evidence"]) == 1
    assert tx["evidence"][0]["kind"] == "text"
    ev_id = tx["evidenceIds"][0]

    # First fetch: 200 OK with ETag and immutable Cache-Control
    res = client.get(f"/api/evidence/{ev_id}")
    assert res.status_code == 200
    assert "ETag" in res.headers
    assert "max-age=604800" in res.headers.get("Cache-Control", "")
    assert "immutable" in res.headers.get("Cache-Control", "")
    etag = res.headers["ETag"]

    # Revalidation: 304 Not Modified when If-None-Match matches ETag
    cached_res = client.get(f"/api/evidence/{ev_id}", headers={"If-None-Match": etag})
    assert cached_res.status_code == 304
    assert cached_res.headers["ETag"] == etag

    # Single transaction details also returns evidence metadata
    detail = client.get(f'/api/transactions/{tx["id"]}').json
    assert detail["evidenceIds"] == [ev_id]
    assert detail["evidence"] == [{"id": ev_id, "kind": "text"}]


def test_chat_message_with_client_timezone_and_debug_trace_data(
    ledger_client: tuple[FlaskClient, str, FlaskClient, str],
) -> None:
    client, csrf, other, other_csrf = ledger_client
    today_str = datetime.now(timezone.utc).astimezone(ZoneInfo("Asia/Ho_Chi_Minh")).date().isoformat()
    prop = client.post("/api/proposals", json=new_expense(date=today_str), headers=headers(csrf))
    client.post(f'/api/proposals/{prop.json["id"]}/confirm', json={"expectedVersion": 1}, headers=headers(csrf))
    model = chat_model(client)
    model.responses["route_message"] = {"specialist": "qa", "queryMode": "summary"}
    model.responses["generate_sql"] = {
        "sql": (
            f"SELECT COALESCE(SUM(amount), 0) AS expense FROM transactions "
            f"WHERE direction = 'expense' AND occurred_date = DATE '{today_str}'"
        ),
        "queryMode": "summary",
        "start": today_str,
        "end": today_str,
    }
    model.responses["answer_finance"] = {"answer": "Bạn đã chi 17.500 VND."}

    res = client.post(
        "/api/chat/messages",
        json={
            "text": "Tháng này tiêu bao nhiêu",
            "history": [],
            "clientTimezone": "Asia/Ho_Chi_Minh",
            "expectedVersion": 0,
        },
        headers=headers(csrf),
    )
    assert res.status_code == 200
    body = res.json
    assert body["kind"] == "qa"
    assert "debugTrace" in body
    trace = body["debugTrace"]
    step_with_data = [e for e in trace if e.get("kind") == "step" and "data" in e]
    assert len(step_with_data) >= 1
    sql_steps = [e for e in step_with_data if e.get("title") == "Run read-only SQL query"]
    assert len(sql_steps) == 1
    assert sql_steps[0]["data"]["rowCount"] == 1


def test_salary_pin_unlock_and_privacy_filtering(
    ledger_client: tuple[FlaskClient, str, FlaskClient, str],
) -> None:
    client, csrf, _, _ = ledger_client

    # Initially no PIN is set and salary entries are locked
    me_resp = client.get("/api/auth/me")
    assert me_resp.status_code == 200
    assert me_resp.json["salaryPinSet"] is False and me_resp.json["salaryUnlockedUntil"] is None

    today = datetime.now(timezone.utc).astimezone(ZoneInfo("Asia/Ho_Chi_Minh")).date()
    salary_date = today.replace(day=1).isoformat()

    # Creating a salary proposal while locked must fail
    fail_prop = client.post(
        "/api/proposals",
        json={
            "expectedVersion": 0, "amount": "50000000", "currency": "VND", "direction": "income",
            "category": "salary", "description": "Lương tháng này", "occurredDate": salary_date,
            "occurredTime": "09:00", "evidenceText": "Payroll",
        },
        headers=headers(csrf),
    )
    assert fail_prop.status_code == 400

    # Unlocking needs a PIN first; a bad PIN format is rejected
    assert client.post("/api/salary/unlock", json={"pin": "123456"}, headers=headers(csrf)).status_code == 400
    assert client.put("/api/salary/pin", json={"pin": "12ab56"}, headers=headers(csrf)).status_code == 400
    set_resp = client.put("/api/salary/pin", json={"pin": "246810"}, headers=headers(csrf))
    assert set_resp.status_code == 200 and set_resp.json == {"salaryPinSet": True, "salaryUnlockedUntil": None}
    # Changing the PIN requires the current one
    assert client.put("/api/salary/pin", json={"pin": "135790"}, headers=headers(csrf)).status_code == 400
    assert client.post("/api/salary/unlock", json={"pin": "000000"}, headers=headers(csrf)).status_code == 400
    unlock_resp = client.post("/api/salary/unlock", json={"pin": "246810"}, headers=headers(csrf))
    assert unlock_resp.status_code == 200 and unlock_resp.json["salaryUnlockedUntil"] is not None
    assert client.get("/api/auth/me").json["salaryUnlockedUntil"] is not None

    # Now create and confirm salary transaction
    salary_prop = client.post(
        "/api/proposals",
        json={
            "expectedVersion": 0, "amount": "50000000", "currency": "VND", "direction": "income",
            "category": "salary", "description": "Lương tháng này", "occurredDate": salary_date,
            "occurredTime": "09:00", "evidenceText": "Payroll",
        },
        headers=headers(csrf),
    )
    assert salary_prop.status_code == 201
    salary_prop_id = salary_prop.json["id"]
    prop_details = client.get(f"/api/proposals/{salary_prop_id}")
    assert prop_details.status_code == 200
    evidence_ids = prop_details.json["evidenceIds"]
    assert len(evidence_ids) >= 1
    evidence_id = evidence_ids[0]

    # Create an open salary draft to test proposal list filtering
    open_draft = client.post(
        "/api/proposals",
        json={
            "expectedVersion": 0, "amount": "10000000", "currency": "VND", "direction": "income",
            "category": "salary", "description": "Thưởng tết", "occurredDate": salary_date,
            "occurredTime": "10:00", "evidenceText": "Bonus",
        },
        headers=headers(csrf),
    )
    assert open_draft.status_code == 201
    salary_draft_id = open_draft.json["id"]

    confirm_resp = client.post(
        f"/api/proposals/{salary_prop_id}/confirm",
        json={"expectedVersion": 1},
        headers=headers(csrf),
    )
    assert confirm_resp.status_code == 200
    salary_tx_id = confirm_resp.json["transaction"]["id"]

    # Also perform a salary chat exchange
    model = chat_model(client)
    model.responses = {
        "route_message": {"specialist": "qa", "queryMode": "summary"},
        "generate_sql": {
            "sql": "SELECT COALESCE(SUM(amount), 0) AS salary_total FROM transactions WHERE category = 'salary'",
            "queryMode": "summary",
            "start": salary_date,
            "end": salary_date,
        },
        "answer_finance": {"answer": "Lương tháng này là 50 triệu."},
    }
    chat_resp = client.post(
        "/api/chat/messages",
        json={"text": "Lương tháng 11 bao nhiêu?", "expectedVersion": 0},
        headers=headers(csrf),
    )
    assert chat_resp.status_code == 200
    salary_chat_id = chat_resp.json["chatId"]

    # While unlocked: visible in proposals, evidence, transactions, details, chats, reports
    assert client.get(f"/api/proposals/{salary_prop_id}").status_code == 200
    assert client.get(f"/api/proposals/{salary_draft_id}").status_code == 200
    assert any(p["id"] == salary_draft_id for p in client.get("/api/proposals").json["items"])
    evidence_resp = client.get(f"/api/evidence/{evidence_id}")
    assert evidence_resp.status_code == 200 and "Payroll" in evidence_resp.text
    assert client.get(f"/api/transactions/{salary_tx_id}").status_code == 200
    assert any(t["id"] == salary_tx_id for t in client.get("/api/transactions").json["items"])
    assert any(c["id"] == salary_chat_id for c in client.get("/api/chats").json["items"])
    summary = client.get("/api/reports/summary?months=1").json
    assert summary["totals"]["income"] == "50000000"

    # Lock again
    lock_resp = client.post("/api/salary/lock", headers=headers(csrf))
    assert lock_resp.status_code == 200 and lock_resp.json == {"salaryPinSet": True, "salaryUnlockedUntil": None}

    # While locked: hidden in proposals, evidence, transactions, details, chats, reports
    assert client.get(f"/api/proposals/{salary_prop_id}").status_code == 404
    assert client.get(f"/api/proposals/{salary_draft_id}").status_code == 404
    assert not any(p["id"] == salary_draft_id for p in client.get("/api/proposals").json["items"])
    assert not any(p["id"] == salary_prop_id for p in client.get("/api/proposals").json["items"])
    assert client.get(f"/api/evidence/{evidence_id}").status_code == 404
    assert client.get(f"/api/transactions/{salary_tx_id}").status_code == 404
    assert not any(t["id"] == salary_tx_id for t in client.get("/api/transactions").json["items"])
    assert not any(c["id"] == salary_chat_id for c in client.get("/api/chats").json["items"])
    summary_disabled = client.get("/api/reports/summary?months=1").json
    assert summary_disabled["totals"]["income"] == "0"

    # Unlock again: everything is restored
    client.post("/api/salary/unlock", json={"pin": "246810"}, headers=headers(csrf))
    assert client.get(f"/api/proposals/{salary_prop_id}").status_code == 200
    assert client.get(f"/api/proposals/{salary_draft_id}").status_code == 200
    assert any(p["id"] == salary_draft_id for p in client.get("/api/proposals").json["items"])
    assert client.get(f"/api/evidence/{evidence_id}").status_code == 200
    assert client.get(f"/api/transactions/{salary_tx_id}").status_code == 200
    assert any(t["id"] == salary_tx_id for t in client.get("/api/transactions").json["items"])
    assert any(c["id"] == salary_chat_id for c in client.get("/api/chats").json["items"])
    summary_reopened = client.get("/api/reports/summary?months=1").json
    assert summary_reopened["totals"]["income"] == "50000000"


def test_telegram_semantic_vietnamese_deletion_of_english_transaction(
    ledger_client: tuple[FlaskClient, str, FlaskClient, str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, csrf, _, _ = ledger_client

    # Create an income transaction with English description
    proposed = client.post(
        "/api/proposals",
        json={
            "expectedVersion": 0, "amount": "500000", "currency": "VND", "direction": "income",
            "category": "income", "description": "My mom gave me 500k", "occurredDate": "2026-11-20",
            "occurredTime": "10:00", "evidenceText": "Mom sent 500k",
        },
        headers=headers(csrf),
    )
    assert proposed.status_code == 201
    confirm_res = client.post(
        f"/api/proposals/{proposed.json['id']}/confirm",
        json={"expectedVersion": 1},
        headers=headers(csrf),
    )
    assert confirm_res.status_code == 200
    target_tx_id = confirm_res.json["transaction"]["id"]
    assert client.get(f"/api/transactions/{target_tx_id}").json["deleted"] is False

    # Mock Telegram API calls via httpx.post
    sent_messages: list[dict[str, object]] = []
    registered_webhook_secret = {"value": ""}

    def fake_httpx_post(url: str, json: dict[str, object] | None = None, **kwargs: object) -> object:
        from unittest.mock import MagicMock
        resp = MagicMock()
        resp.raise_for_status.return_value = None
        if url.endswith("/getMe"):
            resp.json.return_value = {"ok": True, "result": {"id": 12345, "username": "buck_test_bot"}}
        elif url.endswith("/setWebhook"):
            registered_webhook_secret["value"] = str((json or {}).get("secret_token", ""))
            resp.json.return_value = {"ok": True, "result": True}
        elif url.endswith("/sendMessage"):
            sent_messages.append(json or {})
            resp.json.return_value = {"ok": True, "result": {"message_id": len(sent_messages)}}
        else:
            resp.json.return_value = {"ok": True, "result": {}}
        return resp

    import httpx
    monkeypatch.setattr(httpx, "post", fake_httpx_post)

    # 1. Connect bot in settings
    conn_res = client.post(
        "/api/settings/telegram",
        json={"botToken": "1234567890:ABCdefGHIjklMNOpqrsTUVwxyz12345678"},
        headers=headers(csrf),
    )
    assert conn_res.status_code == 201
    pairing_code = conn_res.json["pairingCode"]
    webhook_secret = registered_webhook_secret["value"]
    assert webhook_secret

    # 2. Pair Telegram chat via webhook /connect command
    pair_res = client.post(
        "/api/integrations/telegram/webhook",
        headers={"X-Telegram-Bot-Api-Secret-Token": webhook_secret},
        json={
            "update_id": 100,
            "message": {
                "message_id": 1,
                "chat": {"id": 888999, "type": "private"},
                "text": f"/connect {pairing_code}",
            },
        },
    )
    assert pair_res.status_code == 200
    assert any("Telegram is connected" in str(m.get("text", "")) for m in sent_messages)

    # 3. User sends Vietnamese semantic deletion request: "Xóa giao dịch mẹ cho 500k"
    model = chat_model(client)
    model.responses = {
        "route_message": {"specialist": "change", "date": ""},
        "match_transaction": {"operation": "delete", "targetId": target_tx_id},
    }

    del_req = client.post(
        "/api/integrations/telegram/webhook",
        headers={"X-Telegram-Bot-Api-Secret-Token": webhook_secret},
        json={
            "update_id": 101,
            "message": {
                "message_id": 2,
                "chat": {"id": 888999, "type": "private"},
                "text": "Xóa giao dịch mẹ cho 500k",
            },
        },
    )
    assert del_req.status_code == 200

    # Verify a delete proposal draft preview was sent to Telegram with /c_ command
    draft_previews = [str(m.get("text", "")) for m in sent_messages if "Confirm: /c_" in str(m.get("text", ""))]
    assert len(draft_previews) >= 1
    preview_text = draft_previews[-1]
    assert "My mom gave me 500k" in preview_text

    # Extract the confirm command (e.g. /c_...)
    import re
    match_cmd = re.search(r"(/c_[a-z0-9A-Z]+)", preview_text)
    assert match_cmd is not None
    confirm_command = match_cmd.group(1)

    # 4. Confirm the deletion via Telegram command
    confirm_tg = client.post(
        "/api/integrations/telegram/webhook",
        headers={"X-Telegram-Bot-Api-Secret-Token": webhook_secret},
        json={
            "update_id": 102,
            "message": {
                "message_id": 3,
                "chat": {"id": 888999, "type": "private"},
                "text": confirm_command,
            },
        },
    )
    assert confirm_tg.status_code == 200
    assert any("Transaction confirmed." in str(m.get("text", "")) for m in sent_messages)

    # Verify transaction is now deleted in database
    tx_status = client.get(f"/api/transactions/{target_tx_id}")
    assert tx_status.status_code == 200
    assert tx_status.json["deleted"] is True


def test_row_level_security_hides_other_owner_rows_without_where_clause(
    ledger_client: tuple[FlaskClient, str, FlaskClient, str],
) -> None:
    client, csrf, _, _ = ledger_client
    _, transaction_id = create_and_confirm(client, csrf)
    engine = client.application.extensions["test_engine"]
    with engine.connect() as conn:
        owner_id = conn.execute(text("SELECT owner_id FROM transactions")).scalar_one()
        other_id = conn.execute(text("SELECT id FROM users WHERE username = 'other'")).scalar_one()

    with owner_connection(engine, owner_id) as conn:
        assert conn.execute(text("SELECT count(*) FROM transactions")).scalar_one() == 1
        assert conn.execute(text("SELECT count(*) FROM proposals")).scalar_one() >= 1
    with owner_connection(engine, other_id) as conn:
        for table in ("transactions", "transaction_revisions", "proposals", "evidence", "idempotency"):
            assert conn.execute(text(f"SELECT count(*) FROM {table}")).scalar_one() == 0
        updated = conn.execute(text("UPDATE transactions SET description = 'stolen' WHERE id = :id"),
                               {"id": transaction_id})
        assert updated.rowcount == 0
    with pytest.raises(Exception, match="row-level security"):
        with owner_connection(engine, other_id, write=True) as conn:
            conn.execute(text(
                "INSERT INTO chats (id, owner_id, title, created_at) VALUES ('x', :owner, 't', now())"
            ), {"owner": owner_id})


def test_moment_photo_intake_and_missing_amount_draft(
    ledger_client: tuple[FlaskClient, str, FlaskClient, str],
) -> None:
    client, csrf, _, _ = ledger_client
    model = chat_model(client)
    image = b"\x89PNG\r\n\x1a\n" + b"cinema-friends-photo"

    model.responses = {
        "preview_payment_image": {
            "image_kind": "moment",
            "amount": "200000",
            "currency": "VND",
            "occurred_date": "",
            "occurred_time": "",
            "time_source": "message",
            "description": "Đi xem phim cùng hội bạn",
            "status": "not_applicable",
            "direction": "expense",
            "category": "entertainment",
            "reply_message": "Đã tạo bản nháp kỷ niệm đi xem phim — xác nhận để lưu nhé.",
        }
    }
    res = client.post(
        "/api/chat/image-intake",
        data={"image": (BytesIO(image), "cinema.png"), "caption": "Nay đi xem phim 200k"},
        headers=headers(csrf),
    )
    assert res.status_code == 201
    assert res.json["imageKind"] == "moment"
    assert res.json["message"] == "Đã tạo bản nháp kỷ niệm đi xem phim — xác nhận để lưu nhé."
    proposal = res.json["proposal"]
    assert proposal["amount"] == "200000"
    assert proposal["timeSource"] == "message"
    assert proposal["canConfirm"] is True
    assert proposal["evidence"][0]["imageKind"] == "moment"

    confirmed = client.post(
        f'/api/proposals/{proposal["id"]}/confirm',
        json={"expectedVersion": 1},
        headers=headers(csrf),
    )
    assert confirmed.status_code == 200
    tx_id = confirmed.json["transaction"]["id"]
    tx_detail = client.get(f"/api/transactions/{tx_id}").json
    assert tx_detail["evidence"][0]["imageKind"] == "moment"

    dash = client.get("/api/reports/dashboard?period=month").json
    assert any(item["id"] == tx_id for item in dash["recentMoments"])

    # Moment photo without an amount in caption creates an unconfirmed draft instead of HTTP 400
    model.responses = {
        "preview_payment_image": {
            "image_kind": "moment",
            "amount": "",
            "currency": "VND",
            "occurred_date": "",
            "occurred_time": "",
            "time_source": "message",
            "description": "Weekend coffee",
            "status": "not_applicable",
            "direction": "expense",
            "category": "food_drink",
            "reply_message": "Saved your coffee photo as a draft — enter an amount to confirm.",
        }
    }
    no_amount_res = client.post(
        "/api/chat/image-intake",
        data={"image": (BytesIO(image + b"-2"), "coffee.png")},
        headers=headers(csrf),
    )
    assert no_amount_res.status_code == 201
    draft_no_amt = no_amount_res.json["proposal"]
    assert draft_no_amt["amount"] is None and draft_no_amt["canConfirm"] is False
    amended = client.patch(
        f'/api/proposals/{draft_no_amt["id"]}',
        json={
            "expectedVersion": 1,
            "amount": "45000",
            "currency": "VND",
            "direction": "expense",
            "description": "Weekend coffee",
            "category": "food_drink",
            "occurredDate": draft_no_amt["occurredDate"],
            "occurredTime": draft_no_amt["occurredTime"],
            "evidenceText": "Entered amount on draft card",
        },
        headers=headers(csrf),
    )
    assert amended.status_code == 200 and amended.json["canConfirm"] is True


def test_telegram_photo_caption_creates_moment_draft_and_confirms(
    ledger_client: tuple[FlaskClient, str, FlaskClient, str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import re
    from unittest.mock import MagicMock

    import httpx

    client, csrf, _, _ = ledger_client
    photo_bytes = b"\x89PNG\r\n\x1a\n" + b"telegram-moment-photo"
    sent_messages: list[dict[str, object]] = []
    registered_webhook_secret = {"value": ""}

    def fake_httpx_post(url: str, json: dict[str, object] | None = None, **kwargs: object) -> object:
        resp = MagicMock()
        resp.raise_for_status.return_value = None
        if url.endswith("/getMe"):
            resp.json.return_value = {"ok": True, "result": {"id": 999, "username": "moment_bot"}}
        elif url.endswith("/setWebhook"):
            registered_webhook_secret["value"] = str((json or {}).get("secret_token", ""))
            resp.json.return_value = {"ok": True, "result": True}
        elif url.endswith("/getFile"):
            resp.json.return_value = {"ok": True, "result": {"file_path": "photos/cinema.png"}}
        elif url.endswith("/sendMessage"):
            sent_messages.append(json or {})
            resp.json.return_value = {"ok": True, "result": {"message_id": len(sent_messages)}}
        else:
            resp.json.return_value = {"ok": True, "result": {}}
        return resp

    def fake_httpx_get(url: str, **kwargs: object) -> object:
        resp = MagicMock()
        resp.raise_for_status.return_value = None
        resp.content = photo_bytes
        return resp

    monkeypatch.setattr(httpx, "post", fake_httpx_post)
    monkeypatch.setattr(httpx, "get", fake_httpx_get)

    conn_res = client.post(
        "/api/settings/telegram",
        json={"botToken": "1234567890:ABCdefGHIjklMNOpqrsTUVwxyz12345678"},
        headers=headers(csrf),
    )
    assert conn_res.status_code == 201
    pairing_code = conn_res.json["pairingCode"]
    webhook_secret = registered_webhook_secret["value"]

    client.post(
        "/api/integrations/telegram/webhook",
        headers={"X-Telegram-Bot-Api-Secret-Token": webhook_secret},
        json={
            "update_id": 200,
            "message": {"message_id": 1, "chat": {"id": 777111, "type": "private"}, "text": f"/connect {pairing_code}"},
        },
    )

    model = chat_model(client)
    model.responses = {
        "preview_payment_image": {
            "image_kind": "moment",
            "amount": "200000",
            "currency": "VND",
            "occurred_date": "",
            "occurred_time": "",
            "time_source": "message",
            "description": "Cinema night",
            "status": "not_applicable",
            "direction": "expense",
            "category": "entertainment",
            "reply_message": "Moment draft ready — confirm below.",
        }
    }

    photo_res = client.post(
        "/api/integrations/telegram/webhook",
        headers={"X-Telegram-Bot-Api-Secret-Token": webhook_secret},
        json={
            "update_id": 201,
            "message": {
                "message_id": 2,
                "chat": {"id": 777111, "type": "private"},
                "photo": [{"file_id": "small_1", "file_size": 100}, {"file_id": "big_2", "file_size": 1200}],
                "caption": "Cinema night 200k",
            },
        },
    )
    assert photo_res.status_code == 200
    previews = [str(m.get("text", "")) for m in sent_messages if "Confirm: /c_" in str(m.get("text", ""))]
    assert len(previews) == 1 and "Cinema night" in previews[0]

    cmd_match = re.search(r"(/c_[a-z0-9A-Z]+)", previews[0])
    assert cmd_match is not None
    confirm_res = client.post(
        "/api/integrations/telegram/webhook",
        headers={"X-Telegram-Bot-Api-Secret-Token": webhook_secret},
        json={
            "update_id": 202,
            "message": {"message_id": 3, "chat": {"id": 777111, "type": "private"}, "text": cmd_match.group(1)},
        },
    )
    assert confirm_res.status_code == 200
    txs = client.get("/api/transactions").json["items"]
    assert len(txs) == 1 and txs[0]["evidence"][0]["imageKind"] == "moment"


def test_text_to_sql_detail_hydrates_moments_persists_in_history_and_repairs_invalid_sql(
    ledger_client: tuple[FlaskClient, str, FlaskClient, str],
) -> None:
    client, csrf, _, _ = ledger_client
    model = chat_model(client)
    image = b"\x89PNG\r\n\x1a\n" + b"movie-moment-bytes"

    model.responses = {
        "preview_payment_image": {
            "image_kind": "moment",
            "amount": "200000",
            "currency": "VND",
            "occurred_date": "2026-11-20",
            "occurred_time": "20:15",
            "time_source": "explicit",
            "description": "Cinema night with friends",
            "status": "not_applicable",
            "direction": "expense",
            "category": "entertainment",
            "reply_message": "Moment draft ready.",
        }
    }
    intake = client.post(
        "/api/chat/image-intake",
        data={"image": (BytesIO(image), "cinema.png"), "caption": "Cinema night 200k"},
        headers=headers(csrf),
    )
    assert intake.status_code == 201
    confirmed = client.post(
        f'/api/proposals/{intake.json["proposal"]["id"]}/confirm',
        json={"expectedVersion": 1},
        headers=headers(csrf),
    )
    tx_id = confirmed.json["transaction"]["id"]

    # First generate_sql call attempts a forbidden table ('users'), triggering 1 automatic self-repair retry!
    sql_attempts = [
        {"sql": "SELECT * FROM users", "queryMode": "detail", "start": "", "end": ""},
        {
            "sql": (
                "SELECT t.id, t.description, t.amount, e.image_kind "
                "FROM transactions t LEFT JOIN evidence e ON e.transaction_id = t.id "
                "WHERE t.description ILIKE '%cinema%'"
            ),
            "queryMode": "detail",
            "start": "2026-11-20",
            "end": "2026-11-20",
        },
    ]

    orig_call = model.call_function

    def scripted_call(
        prompt: str,
        name: str,
        parameters: dict[str, object],
        *,
        image: bytes | None = None,
        mime_type: str | None = None,
    ) -> dict[str, object]:
        if name == "generate_sql":
            model.calls.append((name, prompt))
            return sql_attempts.pop(0)
        return orig_call(prompt, name, parameters, image=image, mime_type=mime_type)

    model.call_function = scripted_call  # type: ignore[method-assign]
    model.responses = {
        "route_message": {"specialist": "qa", "queryMode": "detail"},
        "answer_finance": {
            "answer": "You spent 200,000 VND on Cinema night with friends on Nov 20.",
            "referencedTransactionIds": [tx_id],
        },
    }

    lookup = client.post(
        "/api/chat/messages",
        json={"text": "Show me the cinema night entry", "expectedVersion": 0},
        headers=headers(csrf),
    )
    assert lookup.status_code == 200, lookup.json
    assert lookup.json["queryMode"] == "detail"
    assert lookup.json["suggestDetails"] is False
    refs = lookup.json["referencedTransactions"]
    assert len(refs) == 1 and refs[0]["id"] == tx_id
    assert refs[0]["evidence"][0]["imageKind"] == "moment"

    # Reopening chat history hydrates referencedTransactions with its moment attachment
    chat_id = lookup.json["chatId"]
    stored = client.get(f"/api/chats/{chat_id}/messages").json["items"]
    assert len(stored) == 2
    assert len(stored[1]["referencedTransactions"]) == 1
    assert stored[1]["referencedTransactions"][0]["id"] == tx_id
    assert stored[1]["referencedTransactions"][0]["evidence"][0]["imageKind"] == "moment"


def test_legacy_draft_without_category_lists_whether_salary_is_locked_or_not(
    ledger_client: tuple[FlaskClient, str, FlaskClient, str],
) -> None:
    client, csrf, _, _ = ledger_client
    created = client.post("/api/proposals", json=new_expense(), headers=headers(csrf))
    assert created.status_code == 201
    engine = cast(Engine, client.application.extensions["test_engine"])
    with engine.begin() as conn:
        conn.execute(text("UPDATE proposals SET category = NULL WHERE id = :id"), {"id": created.json["id"]})

    locked = client.get("/api/proposals")
    assert locked.status_code == 200
    assert [(p["id"], p["category"]) for p in locked.json["items"]] == [(created.json["id"], "other")]

    assert client.put("/api/salary/pin", json={"pin": "246810"}, headers=headers(csrf)).status_code == 200
    assert client.post("/api/salary/unlock", json={"pin": "246810"}, headers=headers(csrf)).status_code == 200
    unlocked = client.get("/api/proposals")
    assert unlocked.status_code == 200
    assert [p["id"] for p in unlocked.json["items"]] == [created.json["id"]]


def test_chat_never_drafts_salary_even_when_unlocked(
    ledger_client: tuple[FlaskClient, str, FlaskClient, str],
) -> None:
    client, csrf, _, _ = ledger_client
    model = chat_model(client)
    salary = {**chat_item("10000000", "Lương tháng 12"), "direction": "income", "category": "salary"}
    model.responses = {"route_message": {"specialist": "intake", "date": ""},
                       "parse_transactions": {"items": [salary, chat_item("45000", "Cafe")]}}

    def send() -> dict[str, Any]:
        response = client.post("/api/chat/messages", json={"text": "nhận lương 10tr, cafe 45k", "expectedVersion": 0},
                               headers=headers(csrf))
        assert response.status_code == 200
        return cast(dict[str, Any], response.json)

    locked = send()
    assert [p["category"] for p in locked["proposals"]] == ["food_drink"]
    assert locked["errors"] == [{"index": 0, "error": SALARY_MANUAL_ONLY}]

    assert client.put("/api/salary/pin", json={"pin": "246810"}, headers=headers(csrf)).status_code == 200
    assert client.post("/api/salary/unlock", json={"pin": "246810"}, headers=headers(csrf)).status_code == 200
    unlocked = send()
    assert [p["category"] for p in unlocked["proposals"]] == ["food_drink"]
    assert unlocked["errors"] == [{"index": 0, "error": SALARY_MANUAL_ONLY}]

    model.responses["parse_transactions"] = {"items": [salary]}
    only_salary = send()
    assert only_salary["proposals"] == [] and only_salary["message"] == SALARY_MANUAL_ONLY
