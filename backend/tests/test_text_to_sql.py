"""Unit tests for guarded read-only Text-to-SQL AST validation and table scoping."""

import pytest

from where_my_buck_go.services.text_to_sql import UnsafeSqlError, prepare_readonly_sql


def test_allows_select_aggregates_ctes_joins_and_enforces_row_cap() -> None:
    query = (
        "WITH spend AS ("
        "  SELECT category, COALESCE(SUM(amount), 0) AS total "
        "  FROM transactions "
        "  WHERE direction = 'expense' AND occurred_date >= DATE '2026-12-01' "
        "  GROUP BY category"
        ") "
        "SELECT category, total, CASE WHEN total > 500000 THEN 'high' ELSE 'normal' END AS tier "
        "FROM spend ORDER BY total DESC"
    )
    compiled = prepare_readonly_sql(query, salary_enabled=False, max_rows=25)
    assert compiled.endswith("AS _wmbg_q LIMIT 25")
    assert "deleted_at IS NULL" in compiled
    assert "category <> 'salary'" in compiled


def test_salary_enabled_allows_salary_rows_while_still_excluding_soft_deleted() -> None:
    compiled = prepare_readonly_sql("SELECT SUM(amount) FROM transactions", salary_enabled=True)
    assert "deleted_at IS NULL" in compiled
    assert "category <> 'salary'" not in compiled


def test_evidence_join_hides_storage_key_and_filters_salary_when_disabled() -> None:
    query = (
        "SELECT t.id, t.description, e.image_kind "
        "FROM transactions t LEFT JOIN evidence e ON e.transaction_id = t.id "
        "WHERE e.image_kind = 'moment'"
    )
    compiled = prepare_readonly_sql(query, salary_enabled=False)
    assert "storage_key" not in compiled
    assert "sha256_digest" not in compiled
    assert "category <> 'salary'" in compiled


@pytest.mark.parametrize("malicious_sql", [
    "",
    "   ;  ",
    "SELECT 1",  # no ledger table referenced
    "SELECT * FROM transactions; DELETE FROM transactions",
    "DELETE FROM transactions WHERE id = '1'",
    "UPDATE transactions SET amount = 0",
    "INSERT INTO transactions (id) VALUES ('1')",
    "DROP TABLE transactions",
    "CREATE TABLE hacked AS SELECT * FROM transactions",
    "SELECT * INTO hacked FROM transactions",
    "SELECT * FROM users",
    "SELECT * FROM sessions",
    "SELECT * FROM telegram_connections",
    "SELECT * FROM chat_messages",
    "SELECT * FROM pg_catalog.pg_tables",
    "SELECT * FROM information_schema.tables",
    "SELECT * FROM public.transactions",
    "SELECT pg_sleep(10) FROM transactions",
    "SELECT set_config('app.user_id', 'other', true) FROM transactions",
    "SELECT current_setting('app.user_id', true) FROM transactions",
    "SELECT lo_import('/etc/passwd') FROM transactions",
    "COPY transactions TO '/tmp/leak.csv'",
])
def test_rejects_ddl_dml_forbidden_tables_schemas_and_dangerous_functions(malicious_sql: str) -> None:
    with pytest.raises(UnsafeSqlError):
        prepare_readonly_sql(malicious_sql, salary_enabled=True)
