"""Debug traces mark the main query and inline parameters as valid SQL literals."""

from where_my_buck_go.services.debug_trace import DebugTrace, primary_sql


def test_inlined_sql_escapes_quotes_in_values() -> None:
    trace = DebugTrace()
    trace.add_sql("SELECT %(name)s", {"name": "Mom's gift"})
    assert trace.entries[0]["inlinedSql"] == "SELECT 'Mom''s gift'"


def test_only_sql_inside_primary_block_is_marked_primary() -> None:
    trace = DebugTrace()
    trace.add_sql("SET LOCAL ROLE wmbg_app")
    with primary_sql():
        trace.add_sql("SELECT 1")
    trace.add_sql("INSERT INTO chats VALUES (1)")
    assert [entry.get("primary", False) for entry in trace.entries] == [False, True, False]
