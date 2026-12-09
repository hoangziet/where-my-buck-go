# Where My Buck Go

Shared domain language for capturing personal cashflow, confirming ledger changes, and revisiting the memories behind money in and out.

## Ledger & Cashflow

**Entry**:
A confirmed inflow or outflow recorded in the owner's personal ledger.
_Avoid_: Unconfirmed transaction, raw message

**Money In**:
An inflow that increases the owner's net cashflow and ledger balance.

**Money Out**:
An outflow that decreases the owner's net cashflow and ledger balance.

**Net Cashflow**:
Money In minus Money Out over a selected period.

**Daily Burn**:
Average Money Out per elapsed day in the active period.

**Occurred Time**:
The local date and clock time when an entry happened. When the owner omits a date or clock time, it defaults to the moment the message was sent.

**Proposal**:
A candidate create, edit, delete, or restore action presented for explicit owner confirmation before changing the ledger.
_Avoid_: Pending transaction

**Draft**:
An open proposal that is awaiting missing details or explicit confirmation.

**Entry Version**:
The sequential state of an entry after each confirmed creation, edit, soft deletion, or restoration.

**Soft Delete**:
Marking an entry inactive so it no longer counts toward cashflow while preserving its history and evidence for audit or restoration.

**Undo**:
A confirmed proposal that restores a previously soft-deleted entry without erasing prior history.

**Salary Mode**:
An owner-controlled privacy toggle that reveals or conceals salary inflows across balances, answers, and activity views.

## Evidence & Flashbacks

**Evidence**:
The original source note or photo attached to a draft and its confirmed entry.

**Moment**:
A real-life photo of a place, meal, outing, or people attached to an entry so the owner can revisit the memory behind the money.
_Avoid_: Generic attachment

**Receipt**:
A photo or screenshot of a bill, invoice, or payment transfer slip used to verify merchant, amount, and payment time.

**Flashback**:
Revisiting confirmed entries through their Moment photos across the timeline, calendar, or conversational answers.
