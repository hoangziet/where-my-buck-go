"use client";

import { useRef } from "react";
import { AppIcon } from "@/components/AppIcon";

const transactions = [
    { date: "18 Nov", time: "08:15", description: "Morning espresso", amount: "35.000 ₫" },
    { date: "17 Nov", time: "12:20", description: "Lunch bowl", amount: "65.000 ₫" },
    { date: "16 Nov", time: "19:30", description: "Cinema night with friends", amount: "200.000 ₫" },
    { date: "16 Nov", time: "12:10", description: "Noodle soup", amount: "45.000 ₫" },
];

const sampleSql = `SELECT category,
       COUNT(*) AS entry_count,
       COALESCE(SUM(amount), 0) AS total_vnd
FROM transactions
WHERE deleted_at IS NULL
  AND direction = 'expense'
  AND occurred_date BETWEEN DATE '2026-11-16' AND DATE '2026-11-22'
GROUP BY category
ORDER BY total_vnd DESC;`;

export function ReportPreview() {
    const dialogRef = useRef<HTMLDialogElement>(null);

    return (
        <div className="overflow-hidden rounded-[16px] border border-white/15 bg-surface text-ink">
            <div className="border-b border-border px-5 py-4 sm:px-6">
                <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                        <span className="flex size-9 items-center justify-center rounded-[6px] bg-bg border border-border text-ink">
                            <AppIcon name="database-outline" size={18} />
                        </span>
                        <div>
                            <p className="m-0 text-sm font-medium">Cashflow Q&amp;A · This week</p>
                            <p className="m-0 text-xs text-muted tabular-nums">16–22 Nov 2026 · VND</p>
                        </div>
                    </div>
                    <div className="flex items-center gap-2">
                        <span className="hidden items-center gap-1.5 rounded-[6px] border border-border bg-bg px-2.5 py-1 text-[11px] font-medium text-ink sm:inline-flex">
                            <AppIcon name="lock-outline" size={12} /> Row-level isolated
                        </span>
                    </div>
                </div>
                <p className="mb-0 mt-4 rounded-[10px] border border-border bg-bg px-4 py-2.5 text-sm text-ink-2">
                    &ldquo;How much did I spend this week?&rdquo;
                </p>
                <p className="mb-0 mt-3.5 text-sm leading-6 text-ink-2">
                    You spent <strong className="font-semibold text-ink tabular-nums">345.000 ₫</strong> across 4 entries this week. Want to see the breakdown?
                </p>
            </div>

            <div className="overflow-x-auto px-5 py-2.5 sm:px-6">
                <table className="w-full min-w-[380px] border-collapse text-sm">
                    <thead>
                        <tr className="border-b border-border text-[11px] uppercase tracking-[0.04em] text-muted">
                            <th scope="col" className="py-2.5 text-left font-medium">When</th>
                            <th scope="col" className="py-2.5 text-left font-medium">Entry</th>
                            <th scope="col" className="py-2.5 text-right font-medium">Amount</th>
                        </tr>
                    </thead>
                    <tbody>
                        {transactions.map((transaction) => (
                            <tr key={`${transaction.date}-${transaction.time}`} className="border-b border-border-row last:border-b-0">
                                <td className="py-2.5 text-left text-xs text-muted tabular-nums">{transaction.date} · {transaction.time}</td>
                                <th scope="row" className="py-2.5 text-left font-normal text-ink">{transaction.description}</th>
                                <td className="py-2.5 text-right font-mono text-[13px] tabular-nums">−{transaction.amount}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            <button
                type="button"
                onClick={() => dialogRef.current?.showModal()}
                className="flex w-full cursor-pointer items-center justify-between gap-4 border-0 border-t border-border bg-bg px-5 py-3.5 text-left text-sm font-medium text-ink transition-colors hover:bg-surface-wash sm:px-6"
            >
                <span className="flex items-center gap-2">
                    <AppIcon name="database-outline" size={16} /> Inspect generated SQL
                </span>
                <AppIcon name="arrow-top-right" size={16} className="text-muted" />
            </button>

            <dialog
                ref={dialogRef}
                onClick={(event) => {
                    if (event.target === dialogRef.current) {
                        dialogRef.current.close();
                    }
                }}
                aria-labelledby="report-query-title"
                className="report-query-dialog overflow-y-auto rounded-[16px] border border-border bg-surface p-0 text-ink"
            >
                <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-border bg-surface px-5 py-4 sm:px-7">
                    <div>
                        <p className="m-0 text-[11px] font-medium uppercase tracking-[0.06em] text-muted">Verified execution</p>
                        <h3 id="report-query-title" className="mb-0 mt-1 text-xl font-medium">Guarded SQL &amp; steps</h3>
                    </div>
                    <button
                        type="button"
                        onClick={() => dialogRef.current?.close()}
                        aria-label="Close query details"
                        className="flex size-9 cursor-pointer items-center justify-center rounded-[6px] border border-border bg-surface text-ink hover:bg-bg"
                    >
                        <AppIcon name="close" size={16} />
                    </button>
                </div>
                <div className="px-5 py-6 sm:px-7">
                    <ol className="m-0 grid list-none gap-3 p-0 text-sm text-ink-2 sm:grid-cols-2">
                        <li><span className="mr-2 font-mono text-muted">01</span> Route question to guarded SQL engine</li>
                        <li><span className="mr-2 font-mono text-muted">02</span> Validate read-only AST &amp; table allow-list</li>
                        <li><span className="mr-2 font-mono text-muted">03</span> Execute under PostgreSQL Row-Level Security</li>
                        <li><span className="mr-2 font-mono text-muted">04</span> Answer concisely from returned rows</li>
                    </ol>
                    <p className="mb-2 mt-6 text-[11px] font-medium uppercase tracking-[0.06em] text-muted">Executed read-only SQL</p>
                    <pre className="m-0 overflow-x-auto rounded-[10px] bg-ink p-4 text-xs leading-relaxed text-[#F4F2F0]">
                        <code>{sampleSql}</code>
                    </pre>
                    <p className="mb-0 mt-4 text-xs leading-relaxed text-muted">
                        Every query runs in a read-only transaction, limited to your account by PostgreSQL row-level security, with a statement timeout and a row cap.
                    </p>
                </div>
            </dialog>
        </div>
    );
}
