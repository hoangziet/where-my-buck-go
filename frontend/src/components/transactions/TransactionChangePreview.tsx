"use client";

import { formatVND } from "@/lib/format";
import * as api from "@/lib/api";
import type { TransactionDto } from "@/lib/api";
import { CATEGORY_LABELS } from "@/lib/api";

export type ChangeAction = "edit" | "delete" | "undo";
export type PendingChange = {
    proposal: api.ProposalDto;
    action: ChangeAction;
    original: TransactionDto;
    confirmKey: string;
    discardKey: string;
};

export function TransactionChangePreview({
    pending,
    busy,
    error,
    onCancel,
    onConfirm,
}: {
    pending: PendingChange;
    busy: boolean;
    error: string | null;
    onCancel: () => void;
    onConfirm: () => void;
}) {
    const labels: Record<ChangeAction, { title: string; confirm: string; explanation: string }> = {
        edit: {
            title: "Confirm changes",
            confirm: "Confirm edit",
            explanation: "Review the updated details before saving to your ledger.",
        },
        delete: {
            title: "Delete entry?",
            confirm: "Delete entry",
            explanation: "You can restore this entry right away with Undo.",
        },
        undo: {
            title: "Restore entry?",
            confirm: "Restore entry",
            explanation: "Confirm to bring this entry back into your ledger.",
        },
    };
    const { proposal, action } = pending;
    const label = labels[action];

    return (
        <div className="fixed inset-0 bg-ink/45 z-30 flex items-center justify-center px-4" role="presentation">
            <section
                role="dialog"
                aria-modal="true"
                aria-labelledby="transaction-change-title"
                className="bg-surface border border-border rounded-[16px] p-5 flex flex-col gap-4 w-full max-w-[460px]"
            >
                <div>
                    <h2 id="transaction-change-title" className="m-0 text-base font-medium">{label.title}</h2>
                    <p className="m-0 mt-1 text-xs text-muted">{label.explanation}</p>
                </div>
                <dl className="m-0 grid grid-cols-2 gap-3 rounded-[10px] border border-border bg-bg p-4 text-sm">
                    <div className="col-span-2">
                        <dt className="text-[11px] uppercase tracking-[0.04em] text-muted">Description</dt>
                        <dd className="m-0 mt-1 font-medium">{proposal.description || "Not provided"}</dd>
                    </div>
                    <div>
                        <dt className="text-[11px] uppercase tracking-[0.04em] text-muted">Amount</dt>
                        <dd className="m-0 mt-1 font-mono tabular-nums">
                            {proposal.amount
                                ? (proposal.direction === "income"
                                    ? `+${formatVND(Number(proposal.amount))}`
                                    : formatVND(-Number(proposal.amount)))
                                : "Missing"}
                        </dd>
                    </div>
                    <div>
                        <dt className="text-[11px] uppercase tracking-[0.04em] text-muted">Category</dt>
                        <dd className="m-0 mt-1">{CATEGORY_LABELS[proposal.category]}</dd>
                    </div>
                    <div className="col-span-2">
                        <dt className="text-[11px] uppercase tracking-[0.04em] text-muted">When</dt>
                        <dd className="m-0 mt-1 tabular-nums">{proposal.occurredDate ?? "Date missing"} · {proposal.occurredTime}</dd>
                    </div>
                </dl>
                {error && <p role="alert" className="m-0 text-sm text-danger">{error}</p>}
                <div className="flex justify-end gap-2">
                    <button
                        type="button"
                        onClick={onCancel}
                        disabled={busy}
                        className="font-medium text-sm bg-surface text-ink border border-border-input rounded-[6px] px-3.5 min-h-10 cursor-pointer hover:bg-bg disabled:opacity-50"
                    >
                        {busy ? "Please wait…" : "Cancel"}
                    </button>
                    <button
                        type="button"
                        onClick={onConfirm}
                        disabled={busy || !proposal.canConfirm}
                        className={`font-medium text-sm border-0 rounded-[6px] px-4 min-h-10 cursor-pointer disabled:opacity-50 ${
                            action === "delete"
                                ? "bg-danger text-white hover:opacity-90"
                                : "bg-signal text-ink hover:bg-signal-hover"
                        }`}
                    >
                        {busy ? "Saving…" : label.confirm}
                    </button>
                </div>
            </section>
        </div>
    );
}
