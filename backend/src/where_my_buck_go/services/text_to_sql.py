"""Guarded read-only Text-to-SQL compiler and AST validator using sqlglot."""

import sqlglot
from sqlglot import exp
from sqlglot.errors import ParseError

MAX_SQL_ROWS = 50

ALLOWED_TABLES: frozenset[str] = frozenset({"transactions", "proposals", "evidence"})

ALLOWED_FUNCTIONS: frozenset[str] = frozenset({
    "abs", "age", "array_agg", "avg", "bool_and", "bool_or", "btrim",
    "case", "cast", "ceil", "ceiling", "char_length", "coalesce",
    "concat", "concat_ws", "count", "current_date", "date", "date_part",
    "date_trunc", "extract", "filter", "floor", "greatest", "if",
    "least", "left", "length", "lower", "ltrim", "make_date", "max",
    "min", "mod", "nullif", "power", "regexp_replace", "replace",
    "right", "round", "rtrim", "sign", "sqrt", "stddev", "string_agg",
    "substring", "sum", "to_char", "to_date", "trim", "trunc",
    "try_cast", "upper", "variance",
})

_FORBIDDEN_EXPRESSIONS: tuple[type[exp.Expr], ...] = (
    exp.Insert,
    exp.Update,
    exp.Delete,
    exp.Merge,
    exp.Create,
    exp.Alter,
    exp.Drop,
    exp.TruncateTable,
    exp.Command,
    exp.Grant,
    exp.Revoke,
    exp.Set,
    exp.Transaction,
    exp.Commit,
    exp.Rollback,
    exp.Lock,
    exp.Into,
    exp.Copy,
)

LEDGER_SCHEMA_PROMPT = """Available PostgreSQL read-only tables (owner-scoped; active rows only):
1. transactions (
     id TEXT PRIMARY KEY,
     amount NUMERIC(18, 0) NOT NULL,      -- Positive integer VND amount
     currency TEXT NOT NULL,              -- 'VND'
     direction TEXT NOT NULL,             -- 'expense' (Money Out) or 'income' (Money In)
     description TEXT NOT NULL,           -- Merchant, note, or title
     category TEXT NOT NULL,              -- food_drink, transport, bills, shopping, entertainment,
                                          -- housing, income, salary, other
     occurred_date DATE NOT NULL,         -- Local transaction date (YYYY-MM-DD)
     occurred_time TIME NOT NULL,         -- Local 24-hour time (HH:MM:SS)
     created_at TIMESTAMPTZ NOT NULL
   )
2. evidence (
     id TEXT PRIMARY KEY,
     proposal_id TEXT NOT NULL,
     transaction_id TEXT,                 -- Joins to transactions.id
     kind TEXT NOT NULL,                  -- 'text', 'image/png', or 'image/jpeg'
     image_kind TEXT                      -- 'moment' (photo/memory), 'receipt' (bill/payment), or NULL
   )
3. proposals (
     id TEXT PRIMARY KEY,
     operation TEXT NOT NULL,             -- 'create', 'edit', 'delete', 'undo'
     amount NUMERIC(18, 0),
     direction TEXT,                      -- 'expense' or 'income'
     description TEXT,
     category TEXT,
     occurred_date DATE,
     occurred_time TIME,
     state TEXT NOT NULL                  -- 'draft'
   )
"""


class UnsafeSqlError(ValueError):
    """Raised when generated SQL violates read-only, table, or function guardrails."""


def _function_name(node: exp.Func) -> str:
    if isinstance(node, exp.Anonymous):
        return node.name.lower().strip()
    sql_name = node.sql_name().lower().strip()
    # sqlglot internal helper names like 'substring' or 'date_trunc' or 'cast'
    return sql_name


def _scoped_subquery(table_name: str, *, salary_enabled: bool) -> exp.Expr:
    if table_name == "transactions":
        where = "deleted_at IS NULL" if salary_enabled else "deleted_at IS NULL AND category <> 'salary'"
        sql = (
            "(SELECT id, version, amount, currency, direction, description, category, "
            "occurred_date, occurred_time, period, time_source, created_at "
            f"FROM transactions WHERE {where})"
        )
        return sqlglot.parse_one(sql, read="postgres")
    if table_name == "proposals":
        where = (
            "state = 'draft'"
            if salary_enabled
            else "state = 'draft' AND (category IS NULL OR category <> 'salary')"
        )
        sql = (
            "(SELECT id, operation, amount, currency, direction, description, category, "
            "occurred_date, occurred_time, state, created_at "
            f"FROM proposals WHERE {where})"
        )
        return sqlglot.parse_one(sql, read="postgres")
    if table_name == "evidence":
        if salary_enabled:
            sql = "(SELECT id, proposal_id, transaction_id, kind, image_kind FROM evidence)"
        else:
            sql = (
                "(SELECT e.id, e.proposal_id, e.transaction_id, e.kind, e.image_kind "
                "FROM evidence e "
                "LEFT JOIN transactions t ON t.id = e.transaction_id "
                "LEFT JOIN proposals p ON p.id = e.proposal_id "
                "WHERE (t.category IS NULL OR t.category <> 'salary') "
                "AND (p.category IS NULL OR p.category <> 'salary'))"
            )
        return sqlglot.parse_one(sql, read="postgres")
    raise UnsafeSqlError(f"Table '{table_name}' is not permitted")


def prepare_readonly_sql(raw_sql: str, *, salary_enabled: bool, max_rows: int = MAX_SQL_ROWS) -> str:
    """Validate a single PostgreSQL SELECT query and rewrite tables to safe, row-capped subqueries."""
    if not isinstance(raw_sql, str) or not 1 <= len(raw_sql.strip()) <= 4000:
        raise UnsafeSqlError("SQL query must be a non-empty string up to 4000 characters")

    cleaned = raw_sql.strip().rstrip(";").strip()
    if not cleaned:
        raise UnsafeSqlError("SQL query is empty")

    try:
        statements = sqlglot.parse(cleaned, read="postgres")
    except ParseError as error:
        raise UnsafeSqlError(f"Invalid PostgreSQL syntax: {error}") from None

    non_empty = [stmt for stmt in statements if stmt is not None]
    if len(non_empty) != 1:
        raise UnsafeSqlError("Exactly one SELECT statement is permitted")

    root = non_empty[0]
    if not isinstance(root, (exp.Select, exp.Union)):
        raise UnsafeSqlError("Only read-only SELECT queries are permitted")

    for forbidden in _FORBIDDEN_EXPRESSIONS:
        if root.find(forbidden) is not None:
            raise UnsafeSqlError(f"Disallowed SQL construct: {forbidden.__name__}")

    cte_names: set[str] = {
        cte.alias_or_name.lower()
        for cte in root.find_all(exp.CTE)
        if cte.alias_or_name
    }

    for func_node in root.find_all(exp.Func):
        if isinstance(func_node, (exp.Binary, exp.Unary, exp.Predicate, exp.Paren, exp.Between, exp.In)):
            continue
        fname = _function_name(func_node)
        if fname and fname not in ALLOWED_FUNCTIONS:
            raise UnsafeSqlError(f"Disallowed SQL function: {fname}")

    target_tables: list[exp.Table] = []
    for table in root.find_all(exp.Table):
        if table.catalog or table.db:
            raise UnsafeSqlError("Schema- or catalog-qualified table names are not permitted")
        tname = table.name.lower()
        if tname in cte_names:
            continue
        if tname not in ALLOWED_TABLES:
            raise UnsafeSqlError(f"Table '{table.name}' is not in the read-only allow-list")
        target_tables.append(table)

    if not target_tables:
        raise UnsafeSqlError("Query must read from at least one ledger table")

    for table in target_tables:
        tname = table.name.lower()
        alias_name = table.alias or tname
        subquery = _scoped_subquery(tname, salary_enabled=salary_enabled)
        table.replace(exp.alias_(subquery, alias_name, table=True))

    compiled = root.sql(dialect="postgres")
    bounded = f"SELECT * FROM ({compiled}) AS _wmbg_q LIMIT {int(max_rows)}"
    return bounded
