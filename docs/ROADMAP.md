# AI Ledger Roadmap

Work happens on the `develop` branch. Each milestone ends with passing backend checks
(`pytest`, `ruff`, `mypy`) and its own commit(s).

## M1 — PostgreSQL Row-Level Security

- `wmbg_app` role (NOLOGIN) that owner-scoped connections switch to with `SET LOCAL ROLE`.
- `app.user_id` transaction setting; `owner_isolation` policies on every owner-data table.
- `transaction_revisions` is scoped through its parent transaction.
- Application `owner_id` filters stay as a second layer (defense in depth).
- Tests prove a scoped connection cannot read or write another owner's rows, even without a `WHERE`.

## M2 — Multi-model LLM gateway (LiteLLM, Amazon Bedrock, PDF receipts)

- Replace the Gemini-only adapter with a LiteLLM adapter behind the existing `ChatModel` protocol.
- Model routing by task (`route`, `extract`, `answer`, `sql`) configured from the environment;
  supports Gemini, Bedrock (Claude / Nova vision) and any OpenAI-compatible provider.
- PDF receipts: render pages to images and run the same vision intake.

## M3 — Guarded text-to-SQL query agent

- LLM writes one `SELECT` over curated, read-only views; `sqlglot` allow-list rejects DDL/DML,
  multiple statements, functions outside an allow-list and unknown tables.
- Executed in a read-only transaction, under RLS, with `statement_timeout` and a row cap.
- Mutation requests use SQL only to *find* target rows; writes still go through drafts that the
  user previews and confirms (dry run), with soft delete and revision history.
- Audit log table recording who ran which generated SQL and which drafts were confirmed.

## M4 — Budgeting and savings advisor

- `budgets` table (monthly limit per category) with API and chat support.
- SQL-computed signals: category month-over-month trends, recurring payments, budget overruns.
- LLM turns only those aggregates into recommendations and alerts (grounded, no free-form numbers).

## M5 — LangGraph orchestration

- Replace the hand-written coordinator with a LangGraph `StateGraph`:
  router → ingestion (chat / receipt) | query (text-to-SQL) | mutation (draft) | advisor.

## M6 — Integrations: MCP server and OpenAI-compatible API

- MCP server exposing ledger tools (summaries, query, draft creation) with per-user tokens.
- `/v1/chat/completions` endpoint so OpenAI-compatible clients can talk to the ledger agent.

## Optional (not planned)

- Flask → FastAPI with JWT, and EC2 → ECS. Low value for the AI scope; revisit only if needed.

## UI polish batch (December 2026)

Ordered from easiest to hardest.

- [x] Format and highlight SQL in the Steps & SQL panel; spotlight the generated query and
      fold supporting statements (RLS, idempotency, history) into a collapsed section.
- [x] Browser tab icon (explicit `icons.icon` metadata).
- [x] Category icons instead of initials in Overview → Recent activity.
- [x] Rewrite UI and landing copy with the `humanizer` skill so it reads less like AI text.
- [x] Teal palette (accent `#0F766E`, background `#F7F7F5`, text `#111827`) replacing the neon lime.
- [x] Landing hero animation: sample chat bubbles and draft cards rising in turn (CSS only,
      respects `prefers-reduced-motion`).
- [ ] Replace the Salary privacy setting with a Salary view in Activity unlocked by a 6-digit
      PIN the user sets themselves (stored as an argon2 hash, never in plain text).
- [ ] Activity filters in two rows: direction (All / Out / In), then category chips with a locked
      Salary chip that asks for the PIN. Pending becomes a badge at the top of the page.

## TODO after the app is feature-complete

- [ ] Re-record the HyperFrames demo video in `demo/` so it matches the final UI and features
      (Ask home screen, Steps & SQL panel, moments, category icons, new palette and copy).
