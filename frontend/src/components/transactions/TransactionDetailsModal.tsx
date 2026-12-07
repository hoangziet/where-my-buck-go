"use client";

import { AppIcon } from "@/components/AppIcon";
import type { TransactionDto } from "@/lib/api";
import { CATEGORY_LABELS } from "@/lib/api";
import { formatVND } from "@/lib/format";
import { useEscapeKey } from "@/lib/use-escape-key";

interface Props {
    transaction: TransactionDto;
    onClose: () => void;
    onEdit: () => void;
    onViewEvidence: () => void;
}

export function TransactionDetailsModal({ transaction, onClose, onEdit, onViewEvidence }: Props) {
    useEscapeKey(onClose);
    const amount = Number(transaction.amount) * (transaction.direction === "income" ? 1 : -1);
    const hasEvidence = Boolean(transaction.evidence?.length || transaction.evidenceIds?.length);

    return (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-ink/45 px-4" onClick={onClose}>
            <section
                role="dialog"
                aria-modal="true"
                aria-labelledby="transaction-details-title"
                className="w-full max-w-[440px] rounded-[16px] border border-border bg-surface p-5"
                onClick={(event) => event.stopPropagation()}
            >
                <div className="flex items-start justify-between gap-3">
                    <div>
                        <p className="m-0 text-[11px] font-medium uppercase tracking-[0.06em] text-muted">Entry</p>
                        <h2 id="transaction-details-title" className="m-0 mt-1 text-lg font-medium">{transaction.description}</h2>
                    </div>
                    <button
                        type="button"
                        aria-label="Close entry details"
                        onClick={onClose}
                        className="rounded-[6px] p-2 text-muted hover:bg-bg hover:text-ink border-0 bg-transparent cursor-pointer flex items-center justify-center"
                    >
                        <AppIcon name="x" size={16} />
                    </button>
                </div>
                <p className={`my-4 font-mono text-2xl font-medium tabular-nums ${transaction.direction === "income" ? "text-inflow" : "text-ink"}`}>
                    {transaction.direction === "income" ? `+${formatVND(Number(transaction.amount))}` : formatVND(amount)}
                </p>
                <dl className="grid grid-cols-2 gap-4 border-y border-border py-4 text-sm">
                    <div>
                        <dt className="text-xs text-muted">When</dt>
                        <dd className="m-0 mt-1 font-medium tabular-nums">{transaction.occurredDate} · {transaction.occurredTime}</dd>
                    </div>
                    <div>
                        <dt className="text-xs text-muted">Category</dt>
                        <dd className="m-0 mt-1 font-medium">{CATEGORY_LABELS[transaction.category]}</dd>
                    </div>
                    <div>
                        <dt className="text-xs text-muted">Flow</dt>
                        <dd className="m-0 mt-1 font-medium">{transaction.direction === "income" ? "Money In" : "Money Out"}</dd>
                    </div>
                </dl>
                <div className="mt-5 flex flex-wrap gap-2">
                    <button
                        type="button"
                        onClick={onEdit}
                        className="rounded-[6px] bg-signal px-4 py-2.5 text-sm font-medium text-ink border-0 cursor-pointer transition-colors hover:bg-signal-hover"
                    >
                        Edit entry
                    </button>
                    {hasEvidence && (
                        <button
                            type="button"
                            onClick={onViewEvidence}
                            className="rounded-[6px] border border-border-input bg-surface px-4 py-2.5 text-sm font-medium text-ink cursor-pointer transition-colors hover:bg-bg"
                        >
                            View attachment
                        </button>
                    )}
                </div>
            </section>
        </div>
    );
}
