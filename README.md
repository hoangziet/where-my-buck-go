<div align="center">

  # Where My Buck Go

  **A personal cashflow & moments assistant that keeps every decision in your hands.**

  Log money in and out naturally, snap a moment or receipt, or ask *"where did my money go this week?"* in plain language.
  The assistant drafts entries for 1-tap confirmation, preserves the memories behind your spending, and answers questions with inspectable, RLS-guarded SQL.

  [Live app](https://d1498jatb9ljtb.cloudfront.net) · [Deployment runbook](deploy/aws/README.md)
</div>

---

## How it works

### Log it

<table>
  <tr>
    <td width="33%"><img src="docs/assets/demo-15s/draft-review.png" alt="A chat message becomes a draft preview awaiting review" /></td>
    <td width="33%"><img src="docs/assets/demo-15s/confirmed.png" alt="The owner confirms the draft and it is saved" /></td>
    <td width="33%"><img src="docs/assets/demo-15s/dashboard.png" alt="The monthly dashboard reflects the confirmed expense" /></td>
  </tr>
  <tr>
    <td align="center"><strong>1. Say it or snap it</strong><br />Describe money in or out in plain language, or attach a moment photo or receipt. Missing dates and times default to the moment you send the message.</td>
    <td align="center"><strong>2. Confirm in one tap</strong><br />Check the compact card and confirm in one tap (or expand to edit) &mdash; the model can never save on its own.</td>
    <td align="center"><strong>3. Track cashflow &amp; moments</strong><br />Confirmed entries update Net Cashflow, Daily Burn, categories, and your Moments flashback timeline right away.</td>
  </tr>
</table>

### Ask it

Ask about your money the way you would ask a friend, in Vietnamese or English: *"Hai ngày qua tôi đã chi bao nhiêu, cho mấy việc gì?"*, *"How much did I spend on food this month?"*, *"Which category did I spend the most on last month?"*

<table>
  <tr>
    <td width="52%"><img src="docs/assets/demo-15s/ask-answer.png" alt="A plain-language question answered with a total and a table of the matching transactions" /></td>
    <td width="48%"><img src="docs/assets/demo-15s/ask-sql.png" alt="The Steps and SQL panel showing the exact parameterized query that produced the answer" /></td>
  </tr>
  <tr>
    <td align="center"><strong>A real answer, not a guess</strong><br />Totals, the category breakdown and a table of the matching transactions, ready to pin to your dashboard.</td>
    <td align="center"><strong>See exactly what ran</strong><br />Open <em>Steps &amp; SQL</em> to inspect every query and its parameters.</td>
  </tr>
</table>

Gemini translates financial questions into read-only PostgreSQL queries that the backend validates with a `sqlglot` AST gate (single `SELECT` / `WITH ... SELECT` over safe ledger tables, salary-privacy scoping, `SET TRANSACTION READ ONLY`, PostgreSQL Row-Level Security, `3000ms` timeout, and a 50-row cap). Aggregate questions return concise totals first with a 1-tap *Show details* option; detail lookups surface matching entries and inline Moment photo cards.

## Product highlights

- **1-tap review before saving:** entries stay drafts until you explicitly confirm them.
- **Moments &amp; receipts:** attach real-life photos (*"Cinema with friends 200k"*) or payment receipts and revisit them in the Moments flashback timeline, calendar thumbnails, or full-screen lightbox.
- **Cashflow cockpit:** track Net Cashflow, Money In, Money Out, Daily Burn, and period-over-period changes at a glance.

### Core capabilities

- Record Money In and Money Out through web chat, a personal Telegram bot, or a single Moment/Receipt photo.
- Sign in with a bootstrapped username/password or a verified Google account. Google sign-in creates a separate owner-scoped account on first use.
- Ask questions in natural language and get concise summary-first or detailed answers backed by guarded, inspectable Text-to-SQL.
- Preview and confirm creates, edits, soft deletes, and undo operations.
- Browse Activity across `List`, `Calendar`, and `Moments` views, unlock `Salary` entries with a 6-digit PIN, and export filtered views to CSV.
- Load older Activity entries in 200-entry pages. Filters, visible totals, and CSV export apply to entries loaded so far.
- Install it as a standalone PWA on iOS, or use it in any browser.
- Run locally with Docker Compose or use the deployed AWS application.

## Run locally

### Requirements

- Docker Engine with Docker Compose
- A Gemini API key for AI chat and receipt extraction (optional for the rest of the app)

### Start the stack

```sh
cp .env.example .env
# Set AUTH_HMAC_KEY to a random secret of at least 32 bytes.
# Set GEMINI_API_KEY to enable AI features.
docker compose -f compose.local.yml up -d --build
docker compose -f compose.local.yml exec backend wmbg-bootstrap owner
```

Open [http://localhost:3100](http://localhost:3100). On later starts, omit the bootstrap command if an owner already exists. Stop the services with `docker compose -f compose.local.yml down`; this preserves local database and evidence volumes. Avoid `-v` unless you intend to delete that data.

For host-based development, Python and frontend commands are documented in [AGENTS.md](AGENTS.md). The current AWS architecture, provisioning and release process are in [deployment plan](deploy/aws/DEPLOYMENT_PLAN.md) and the [AWS operations runbook](deploy/aws/README.md).

## Architecture

```text
Next.js web app ── same-origin API proxy ── Flask API ── PostgreSQL
                                              ├── Gemini (structured extraction and chat)
                                              └── private evidence storage
```

- **Frontend:** Next.js, React, TypeScript, a teal design palette, offline Material Design Icons (`@iconify/react`, `@iconify-json/mdi`).
- **Backend:** Python, Flask, SQLAlchemy, Alembic, PostgreSQL with Row-Level Security.
- **AI:** Gemini structured function calls for full-AI timestamp resolution, Moment/Receipt photo intake, and `sqlglot`-guarded read-only Text-to-SQL.
- **Local evidence:** private filesystem volume. **Production evidence:** private AWS S3 bucket.
- **Production:** AWS EC2 and CloudFront with managed RDS PostgreSQL and Terraform-managed infrastructure.

More on the product and its safety rules: [SRD](docs/SRD.md). Contributor conventions: [AGENTS.md](AGENTS.md).

## Safety model

- Password accounts are bootstrapped by an operator; Google sign-in accepts verified Google emails and creates owner-scoped accounts on first use. There is no password registration endpoint.
- Model output is untrusted: it can never mutate data or confirm a ledger change, and generated Q&A SQL is AST-validated and executed inside a read-only, RLS-isolated transaction.
- Mutating requests require authentication, CSRF protection, idempotency keys, and version checks.
- Receipt and chat content are private evidence; never commit real financial records or credentials.

## Checks

```sh
./.venv/bin/pytest backend/tests -q
./.venv/bin/ruff check backend
./.venv/bin/mypy --config-file backend/pyproject.toml backend/src/where_my_buck_go
cd frontend && npm ci && npm run lint && npm run build
```

PostgreSQL integration tests require a disposable `TEST_DATABASE_URL`. Browser tests use `npm run test:e2e` from `frontend/` and Playwright Chromium.

## Demo video

The 15-second demo shown on the landing page is authored as code with [HyperFrames](https://github.com/heygen-com/hyperframes) in [`demo/`](demo/). It uses synthetic data only; interface elements are rebuilt from the frontend source, not recorded from a real account.

To edit or re-render, install Node.js 22+ and FFmpeg, then run:

```sh
cd demo
npm run dev                             # live preview in the browser
npm run check                           # lint, layout, motion, and contrast checks
npx hyperframes render -o ../frontend/public/demo.mp4   # served by the landing page
```

## License

This project is licensed under the [MIT License](LICENSE).
