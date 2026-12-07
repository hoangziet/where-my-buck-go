"use client";

import { AppIcon } from "@/components/AppIcon";
import type { TransactionDto } from "@/lib/api";
import { formatVND } from "@/lib/format";
import { useEscapeKey } from "@/lib/use-escape-key";

interface Props {
    date: string;
    transactions: TransactionDto[];
    onClose: () => void;
    onSelect: (transaction: TransactionDto) => void;
}

export function CalendarDayModal({ date, transactions, onClose, onSelect }: Props) {
    useEscapeKey(onClose);
    return (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-ink/45 px-4" onClick={onClose}>
            <section
                role="dialog"
                aria-modal="true"
                aria-labelledby="calendar-day-title"
                className="flex max-h-[80vh] w-full max-w-[440px] flex-col rounded-[16px] border border-border bg-surface p-5"
                onClick={(event) => event.stopPropagation()}
            >
                <div className="flex items-center justify-between gap-3">
                    <h2 id="calendar-day-title" className="m-0 text-base font-medium tabular-nums">Activity on {date}</h2>
                    <button
                        type="button"
                        aria-label="Close day activity"
                        onClick={onClose}
                        className="rounded-[6px] p-2 text-muted hover:bg-bg hover:text-ink border-0 bg-transparent cursor-pointer flex items-center justify-center"
                    >
                        <AppIcon name="x" size={16} />
                    </button>
                </div>
                <div className="mt-4 overflow-y-auto">
                    {transactions.map((transaction) => (
                        <button
                            key={transaction.id}
                            type="button"
                            onClick={() => onSelect(transaction)}
                            className="flex w-full items-center justify-between gap-3 border-t border-border-row px-1 py-3 text-left bg-transparent border-x-0 border-b-0 cursor-pointer hover:bg-bg"
                        >
                            <span className="min-w-0 truncate text-sm">{transaction.description}</span>
                            <span className={`shrink-0 font-mono text-sm tabular-nums ${transaction.direction === "income" ? "text-inflow" : "text-ink"}`}>
                                {transaction.direction === "income"
                                    ? `+${formatVND(Number(transaction.amount))}`
                                    : formatVND(-Number(transaction.amount))}
                            </span>
                        </button>
                    ))}
                </div>
            </section>
        </div>
    );
}
