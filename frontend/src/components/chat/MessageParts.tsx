"use client";

import { useState } from "react";
import { AppIcon } from "@/components/AppIcon";
import { LogoMark } from "@/components/Logo";
import { extractImageAttachment } from "@/components/transactions/FlashbackLightbox";
import { formatNumber, formatVNDSigned } from "@/lib/format";
import * as api from "@/lib/api";
import type { TransactionDto } from "@/lib/api";
import { CATEGORY_LABELS } from "@/lib/api";

export function UserBubble({ children, imagePreviewUrl, imageEvidenceId }: {
    children: React.ReactNode;
    imagePreviewUrl?: string;
    imageEvidenceId?: string;
}) {
    return (
        <div className="self-end max-w-[78%] flex flex-col items-end gap-1.5">
            {(imagePreviewUrl || imageEvidenceId) && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                    src={imagePreviewUrl ?? `/api/evidence/${imageEvidenceId}`}
                    alt="Attached photo"
                    className="max-w-[220px] max-h-[220px] rounded-[12px] border border-border object-cover"
                />
            )}
            {children && (
                <div className="bg-ink text-white px-4 py-2.5 rounded-[14px_14px_4px_14px] text-sm whitespace-pre-wrap">
                    {children}
                </div>
            )}
        </div>
    );
}

export function AiMessage({ children }: { children: React.ReactNode }) {
    return (
        <div className="flex gap-3 items-start">
            <LogoMark size={28} />
            <div className="flex-1 min-w-0 flex flex-col gap-3">{children}</div>
        </div>
    );
}

export function RefreshRangeDataButton({ start, end }: { start: string; end: string }) {
    const [loading, setLoading] = useState(false);
    const [liveTotals, setLiveTotals] = useState<{
        income: number;
        expense: number;
        count: number;
        refreshedAt: string;
    } | null>(null);

    async function handleRefresh() {
        setLoading(true);
        try {
            const res = await api.listTransactions();
            const inRange = res.items.filter((t) => !t.deleted && t.occurredDate >= start && t.occurredDate <= end);
            let income = 0;
            let expense = 0;
            for (const t of inRange) {
                const val = Number(t.amount);
                if (t.direction === "income") income += val;
                else expense += val;
            }
            const now = new Date();
            const timeStr = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}:${String(now.getSeconds()).padStart(2, "0")}`;
            setLiveTotals({ income, expense, count: inRange.length, refreshedAt: timeStr });
        } catch {
            // silently fallback
        } finally {
            setLoading(false);
        }
    }

    return (
        <div className="flex flex-col gap-2">
            <button
                type="button"
                onClick={handleRefresh}
                disabled={loading}
                className="flex items-center gap-1.5 border rounded-[6px] px-3 min-h-8 text-xs font-medium bg-surface text-ink border-border-input hover:bg-bg cursor-pointer transition-colors duration-150 disabled:opacity-50"
            >
                <AppIcon name="refresh" size={13} className={loading ? "animate-spin" : "text-muted"} />
                <span>{loading ? "Updating…" : "Recalculate"}</span>
            </button>
            {liveTotals && (
                <div className="p-3 rounded-[10px] border border-border bg-surface text-xs flex flex-col gap-1.5">
                    <div className="flex items-center justify-between text-muted text-[11px] tabular-nums">
                        <span className="font-medium text-ink">{start} → {end}</span>
                        <span>Updated {liveTotals.refreshedAt}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-4 font-mono text-[13px] tabular-nums">
                        <span className="text-inflow font-medium">In: {formatVNDSigned(liveTotals.income, "income")}</span>
                        <span className="text-ink font-medium">Out: {formatVNDSigned(liveTotals.expense, "expense")}</span>
                        <span className="text-muted text-xs">({liveTotals.count} entries)</span>
                    </div>
                </div>
            )}
        </div>
    );
}

export function CandidateCard({
    candidate,
    onSelect,
    disabled,
}: {
    candidate: TransactionDto;
    onSelect: () => void;
    disabled?: boolean;
}) {
    const amount = formatNumber(Number(candidate.amount));
    const sign = candidate.direction === "income" ? "+" : "−";
    return (
        <button
            type="button"
            onClick={onSelect}
            disabled={disabled}
            className="w-full flex items-center justify-between gap-3 bg-surface border border-border rounded-[12px] px-4 py-3 text-left cursor-pointer transition-colors duration-150 hover:bg-bg disabled:opacity-50 disabled:cursor-not-allowed"
        >
            <div className="flex flex-col gap-0.5">
                <span className="font-medium text-sm">{candidate.description}</span>
                <span className="text-xs text-muted tabular-nums">
                    {CATEGORY_LABELS[candidate.category]} · {candidate.occurredDate} · {candidate.occurredTime}
                </span>
            </div>
            <span className={`font-mono text-sm font-medium tabular-nums ${candidate.direction === "income" ? "text-inflow" : "text-ink"}`}>
                {sign}{amount} ₫
            </span>
        </button>
    );
}

export function ReferencedTransactionsGrid({
    transactions,
    onOpenPhoto,
    onOpenNote,
}: {
    transactions: TransactionDto[];
    onOpenPhoto: (tx: TransactionDto) => void;
    onOpenNote: (tx: TransactionDto) => void;
}) {
    const withPhotos = transactions.filter((tx) => extractImageAttachment(tx) !== null);
    const notesOnly = transactions.filter((tx) => extractImageAttachment(tx) === null && (tx.evidence?.length ?? 0) > 0);
    if (withPhotos.length === 0 && notesOnly.length === 0) return null;

    return (
        <div className="flex flex-col gap-2.5">
            {withPhotos.length > 0 && (
                <div className="grid gap-2.5 sm:grid-cols-2">
                    {withPhotos.map((tx) => {
                        const img = extractImageAttachment(tx)!;
                        const isIncome = tx.direction === "income";
                        return (
                            <button
                                key={tx.id}
                                type="button"
                                onClick={() => onOpenPhoto(tx)}
                                className="group flex flex-col overflow-hidden rounded-[14px] border border-border bg-surface p-0 text-left cursor-pointer transition-colors hover:border-ink"
                            >
                                <div className="relative h-36 w-full overflow-hidden bg-bg border-b border-border">
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                        src={`/api/evidence/${img.id}`}
                                        alt={tx.description}
                                        className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                                        loading="lazy"
                                    />
                                    <span className="absolute top-2.5 left-2.5 inline-flex items-center gap-1 rounded-[6px] bg-ink/85 px-2 py-0.5 text-[10px] font-medium uppercase tracking-[0.06em] text-signal-bright">
                                        <AppIcon name={img.imageKind === "moment" ? "image-multiple-outline" : "receipt-text-outline"} size={11} />
                                        {img.imageKind === "moment" ? "Moment" : "Receipt"}
                                    </span>
                                </div>
                                <div className="p-3 flex items-start justify-between gap-2.5 w-full">
                                    <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                                        <span className="text-sm font-medium text-ink truncate">{tx.description}</span>
                                        <span className="text-[11px] text-muted tabular-nums">
                                            {CATEGORY_LABELS[tx.category]} · {tx.occurredDate} · {tx.occurredTime}
                                        </span>
                                    </div>
                                    <span className={`shrink-0 font-mono text-xs font-medium tabular-nums ${isIncome ? "text-inflow" : "text-ink"}`}>
                                        {formatVNDSigned(Number(tx.amount), tx.direction)}
                                    </span>
                                </div>
                            </button>
                        );
                    })}
                </div>
            )}

            {notesOnly.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                    {notesOnly.slice(0, 6).map((tx) => (
                        <button
                            key={tx.id}
                            type="button"
                            onClick={() => onOpenNote(tx)}
                            className="inline-flex items-center gap-1.5 rounded-[6px] border border-border-input bg-surface px-2.5 py-1 text-xs text-ink cursor-pointer transition-colors hover:bg-bg"
                        >
                            <AppIcon name="eye-outline" size={13} className="text-muted" />
                            <span className="max-w-[180px] truncate">{tx.description}</span>
                            <span className="font-mono text-[11px] text-muted tabular-nums">
                                {tx.direction === "income" ? `+${formatNumber(Number(tx.amount))}` : `−${formatNumber(Number(tx.amount))}`} ₫
                            </span>
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}
