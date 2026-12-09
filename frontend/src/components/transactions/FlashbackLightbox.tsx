"use client";

import { useCallback, useEffect } from "react";
import { AppIcon } from "@/components/AppIcon";
import { CATEGORY_LABELS, type ImageKind, type TransactionDto } from "@/lib/api";
import { formatVNDSigned } from "@/lib/format";

export interface FlashbackItem {
    transaction: TransactionDto;
    evidenceId: string;
    imageKind: ImageKind;
}

export function extractImageAttachment(tx: TransactionDto): { id: string; imageKind: ImageKind } | null {
    const img = tx.evidence?.find((ev) => ev.kind === "image");
    if (!img) return null;
    return { id: img.id, imageKind: img.imageKind ?? "receipt" };
}

export function FlashbackLightbox({
    items,
    activeIndex,
    onChangeIndex,
    onClose,
}: {
    items: FlashbackItem[];
    activeIndex: number;
    onChangeIndex: (nextIndex: number) => void;
    onClose: () => void;
}) {
    const total = items.length;
    const current = items[activeIndex];

    const goPrev = useCallback(() => {
        if (total <= 1) return;
        onChangeIndex((activeIndex - 1 + total) % total);
    }, [activeIndex, onChangeIndex, total]);

    const goNext = useCallback(() => {
        if (total <= 1) return;
        onChangeIndex((activeIndex + 1) % total);
    }, [activeIndex, onChangeIndex, total]);

    useEffect(() => {
        function onKeyDown(event: KeyboardEvent) {
            if (event.key === "Escape") onClose();
            else if (event.key === "ArrowLeft") goPrev();
            else if (event.key === "ArrowRight") goNext();
        }
        document.addEventListener("keydown", onKeyDown);
        return () => document.removeEventListener("keydown", onKeyDown);
    }, [goNext, goPrev, onClose]);

    if (!current) return null;
    const { transaction, evidenceId, imageKind } = current;
    const isIncome = transaction.direction === "income";
    const formattedAmount = formatVNDSigned(Number(transaction.amount), transaction.direction);

    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-label={`Moment: ${transaction.description}`}
            className="fixed inset-0 z-50 flex flex-col justify-between bg-ink/95 text-[#F4F2F0] backdrop-blur-md p-4 sm:p-6"
            onClick={onClose}
        >
            <header
                className="flex items-center justify-between gap-3 max-w-[1100px] w-full mx-auto"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-[6px] border border-white/15 bg-obsidian px-2.5 py-1 text-[11px] font-medium uppercase tracking-[0.06em] text-signal-bright">
                        <AppIcon name={imageKind === "moment" ? "image-multiple-outline" : "receipt-text-outline"} size={13} />
                        {imageKind === "moment" ? "Moment" : "Receipt"}
                    </span>
                    {total > 1 && (
                        <span className="text-xs text-[#A8A6A3] font-mono tabular-nums">
                            {activeIndex + 1} / {total}
                        </span>
                    )}
                </div>
                <button
                    type="button"
                    aria-label="Close flashback"
                    onClick={onClose}
                    className="w-9 h-9 rounded-[6px] border border-white/15 bg-obsidian text-white flex items-center justify-center cursor-pointer transition-colors hover:bg-white/15"
                >
                    <AppIcon name="close" size={17} />
                </button>
            </header>

            <div
                className="relative flex-1 min-h-0 flex items-center justify-center my-3 max-w-[1100px] w-full mx-auto"
                onClick={(e) => e.stopPropagation()}
            >
                {total > 1 && (
                    <button
                        type="button"
                        aria-label="Previous memory"
                        onClick={goPrev}
                        className="absolute left-0 sm:left-2 z-10 w-10 h-10 rounded-[6px] border border-white/15 bg-obsidian/90 text-white flex items-center justify-center cursor-pointer transition-colors hover:bg-white/15"
                    >
                        <AppIcon name="chevron-left" size={20} />
                    </button>
                )}

                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                    key={evidenceId}
                    src={`/api/evidence/${evidenceId}`}
                    alt={transaction.description}
                    className="max-h-[68dvh] max-w-full rounded-[12px] border border-white/12 object-contain"
                />

                {total > 1 && (
                    <button
                        type="button"
                        aria-label="Next memory"
                        onClick={goNext}
                        className="absolute right-0 sm:right-2 z-10 w-10 h-10 rounded-[6px] border border-white/15 bg-obsidian/90 text-white flex items-center justify-center cursor-pointer transition-colors hover:bg-white/15"
                    >
                        <AppIcon name="chevron-right" size={20} />
                    </button>
                )}
            </div>

            <footer
                className="max-w-[760px] w-full mx-auto rounded-[16px] border border-white/12 bg-obsidian px-5 py-4 flex flex-wrap items-center justify-between gap-4"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="min-w-0 flex flex-col gap-0.5">
                    <h3 className="m-0 text-base font-medium text-white truncate">{transaction.description}</h3>
                    <span className="text-xs text-[#A8A6A3] tabular-nums">
                        {CATEGORY_LABELS[transaction.category]} · {transaction.occurredDate} · {transaction.occurredTime}
                    </span>
                </div>
                <span className={`font-mono text-lg font-medium tabular-nums ${isIncome ? "text-signal-bright" : "text-white"}`}>
                    {formattedAmount}
                </span>
            </footer>
        </div>
    );
}
