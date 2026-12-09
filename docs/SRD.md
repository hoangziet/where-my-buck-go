# Product and Architecture Requirements

## Product

Where My Buck Go is a personal cashflow and moments assistant for one owner. The web app supports conversational Money In and Money Out logging, Moment and Receipt photo intake, guarded Text-to-SQL financial Q&A, an Overview cashflow cockpit, Activity browsing (`List`, `Calendar`, and `Moments` flashback timeline), CSV export, edits, soft deletes, undo, and PIN-locked salary entries. There is no public registration. Banking sync, multiple wallets, recurring transactions, budgets, and CSV import are out of scope for v1.

The web app is the primary delivery channel and opens directly on **Ask (`/chat`)** after sign-in so logging takes one step. A personal Telegram bot can be connected from Settings and paired to one private Telegram chat; Telegram text and photo messages follow the same draft and explicit-confirmation ledger rules as the web app.

## Current Architecture

- Backend: Python, Flask, SQLAlchemy, and PostgreSQL with versioned Alembic migrations and Row-Level Security (`wmbg_app`).
- Frontend: Next.js, React, and TypeScript styled with a teal palette (`#F7F7F5` canvas, `#FFFFFF` cards with `1px #E5E7EB` hairline borders, `#111827` ink, `#0F766E` teal primary actions, and `tabular-nums`) and a single offline Iconify icon family (**Material Design Icons**, `@iconify-json/mdi`). The frontend and backend run as separate services in local Docker Compose; Next.js proxies `/api/*` requests to Flask.
- AI & Guarded Text-to-SQL:
  - Gemini structured function calls handle intent routing, full-AI natural-language timestamp resolution, and unified Moment vs. Receipt image extraction.
  - Financial Q&A uses a guarded Text-to-SQL engine (`sqlglot` PostgreSQL AST validation) restricted to a single read-only `SELECT` / `WITH ... SELECT` over safe ledger tables (`transactions`, `evidence`, `transaction_evidence`), executed inside `SET TRANSACTION READ ONLY` with PostgreSQL Row-Level Security, salary-privacy filtering, a `3000ms` statement timeout, and a 50-row cap. The model can never mutate data or confirm ledger changes.
- Evidence: private filesystem storage in local development; AWS S3 in the AWS deployment, with the Cloudflare R2 adapter retained for legacy deployments. Production startup validates the selected evidence provider configuration.
- Deployment: local Docker Compose is supported. Production is deployed on AWS with EC2 and CloudFront, managed RDS PostgreSQL, private S3 evidence storage, and Terraform-managed infrastructure. There is no background outbox worker.

The selected production target is AWS: EC2 and CloudFront for the application, managed RDS PostgreSQL outside
Docker, private S3 evidence storage, and an AWS-provided HTTPS address without a purchased domain.
[AWS Deployment Plan](../deploy/aws/DEPLOYMENT_PLAN.md) defines Terraform, AWS CLI, and GitHub CLI automation,
cost assumptions, network gates, and release acceptance. Production is deployed at
https://d1498jatb9ljtb.cloudfront.net. Authenticated API and browser login/logout, report reads,
secure CSRF cookie handling, a discarded synthetic draft, backup hashes, and a separate-database
restore rehearsal have passed. Live-data CSV export, Gemini timeout handling, rollback rehearsal,
and a restore to a separate RDS host remain open acceptance work.

Backend responsibilities are separated into `api/` (HTTP, auth, validation), `domain/` (business rules), `services/` (use cases), and `adapters/` (database, Gemini, and evidence integrations). The owner identity comes from the authenticated session, never from request data.

## Ledger, Photo Intake, and Q&A Rules

- Every create, edit, delete, and undo operation starts as a preview proposal. It changes the ledger only after a separate explicit confirmation.
- Writes use a UUID `Idempotency-Key` and an expected version. Replaying the same key and payload returns the original result; reusing a key with a different payload returns a conflict.
- V1 stores VND amounts as exact decimal values and uses `Asia/Ho_Chi_Minh` (or the owner's client timezone when supplied in chat) for local dates and times.
- Natural-language dates and times are resolved directly by AI against the message send timestamp without brittle keyword rules. When the owner omits a date, the draft defaults to the message send date; when the owner omits a clock time or time-of-day, the draft defaults to the exact message send `HH:MM` (`timeSource = "message"`). An entry requires a valid positive amount, date, and description before confirmation.
- Draft cards in **Ask** present a compact **1-Tap Confirm** summary when all required fields are ready, expanding inline inputs only when the owner taps `Edit` or when required fields (such as amount or date) are missing.
- One text message can produce multiple independent proposals. Each proposal requires its own confirmation.
- Each image intake request accepts one PNG or JPEG photo (up to 4 MB) and classifies it as either:
  - **Moment (`image_kind = "moment"`)**: a real-life photo of a scene, meal, outing, or people, supporting both `Money Out` and `Money In`. Visual scene context is fused with any caption (for example, `"Nay đi xem phim 200k"`). If no amount is provided yet, a non-confirmable draft (`amount = null`, `canConfirm = false`) is created so the owner can fill in the amount and confirm.
  - **Receipt (`image_kind = "receipt"`)**: a bill, invoice, or transfer slip. Visible receipt totals and payment timestamps take precedence over caption hints, while missing dates or times fall back to the message send timestamp.
- Evidence remains associated with its draft and confirmed entry, renders inline in chat history when reopening conversations, and opens in a full-screen **Flashback Lightbox** (`←` / `→` / `Esc`).
- Conversational Q&A supports two response modes:
  - **Summary-first (`queryMode = "summary"`)**: answers aggregate questions concisely with key figures first without dumping raw tables, offering a one-tap `Show details` follow-up.
  - **Detail (`queryMode = "detail"`)**: lists matching entries and attaches referenced transactions (`chat_messages.referenced_transaction_ids`) so Moment and Receipt photo cards render inline in chat.
- **Ask (`/chat`)** displays a live **This Month Cashflow Strip** (`In`, `Out`, `Net`). Mobile viewports use a thumb-friendly fixed bottom tab bar (`Ask`, `Overview`, `Activity`, `Settings`).
- **Overview (`/dashboard`)** serves as a **Cashflow Cockpit** switching between `This week` (Monday through today) and `This month` (first day through today). It surfaces `Net cashflow`, `Money In`, `Money Out`, `Daily burn`, period-over-period comparisons (`vs. prior week/month`), all-time ledger balance, exact bar-chart tooltips, category drill-down links, and `Recent moments`.
- **Activity (`/transactions`)** displays a persistent 3-figure summary bar (`Money In`, `Money Out`, `Net`), flow tabs (`All`, `Money Out`, `Money In`, `Pending`), and three views: `List`, `Calendar` (with inline day photo thumbnails and busy-day overflow dialogs), and `Moments` (an editorial month-grouped photo timeline showing Moment photos by default with an `Include receipts` toggle).

## Telegram Integration

- Each owner may connect one personal Telegram bot by providing a BotFather token in Settings. The token is encrypted at rest; Telegram webhook secrets and one-time pairing codes are stored as digests.
- The bot is paired through a short-lived code and accepts text messages and photos (with optional captions) only from its paired private chat. Drafts are never written to the ledger without `/confirm <draft-id>`; `/discard <draft-id>` discards a draft.
- Disconnecting removes the stored connection and asks Telegram to delete the webhook. The app's HTTPS origin must be reachable by Telegram for webhooks to work.

## Public Information Pages

- Landing-page footer links lead to Privacy, Terms, and Contact pages. Contact and privacy requests use the owner-provided address `hoangziet22@gmail.com`.
- The landing page remains accessible after sign-in and replaces sign-in and onboarding calls to action with `Open app` links to `/chat` for an authenticated owner. Application-generated UI copy uses concise Apple-style English; user content and AI replies match the user's language.

## Authentication and Security

- Authentication supports owner password sign-in and owner-scoped Google OAuth sign-in; there is no public sign-up. Both sign-in flows land directly on `/chat`.
- Passwords use Argon2id. Server-side sessions slide: they expire after 30 days without use, are renewed at most once a day while in use, and can be revoked. Production session cookies use the `__Host-` prefix, `Secure`, and `HttpOnly`; `SameSite` is `Strict` for password login and `Lax` for Google sign-in and renewals, with CSRF tokens required on every mutating request.
- Mutating authenticated requests require a CSRF token. Login attempts are rate-limited using an HMAC digest of the client address.
- **Salary PIN** hides `salary` entries across reports, Text-to-SQL subqueries, dashboard summaries, chat history, and transaction lists. The owner picks a 6-digit PIN from the locked Salary chip in Activity; only an argon2 hash is stored. A correct PIN unlocks salary for a quick look: Activity locks it again as soon as the owner leaves the page or the browser tab goes hidden, and the server closes the window after 15 minutes at most (`users.salary_unlocked_until`); five wrong PINs block attempts for 15 minutes. Endpoints: `PUT /api/salary/pin`, `POST /api/salary/unlock`, `POST /api/salary/lock`. Salary is manual-only: chat, photo and Telegram intake never draft a `salary` entry, locked or not; the owner adds it from Activity → Add entry while Salary is unlocked.
- Treat chat, captions, image contents, and model responses (including generated SQL) as untrusted input. Validate all data and SQL ASTs before execution. Never log secrets or raw financial content.

## Quality and Maintenance

Keep modules cohesive, public Python APIs typed, and TypeScript strict. Cover money, date/time, authorization, idempotency, guarded Text-to-SQL validation, Moment/Receipt photo intake, and draft-confirm behavior with tests. Run the backend PostgreSQL tests, Ruff, mypy, frontend audit/lint/build, and Playwright E2E checks before reporting a code change as complete.

Implemented capabilities include password and Google OAuth authentication, 1-tap draft/confirm ledger flows, capture-first Ask web chat with live cashflow strip, guarded Text-to-SQL with summary-first and detail modes, inline chat Moment flashbacks, personal Telegram bot text and photo intake, unified Moment and Receipt image intake, Overview cashflow cockpit, Activity list/calendar/moments views with full-screen lightbox, PIN-locked salary entries, public privacy/terms/contact pages, CSV export, Docker Compose, AWS S3 and R2 evidence adapters, managed RDS, Terraform infrastructure, and terminal-driven releases. Production follow-up acceptance follows the AWS deployment plan.
