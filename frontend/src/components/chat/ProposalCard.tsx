"use client";

import { useState } from "react";
import { AppIcon } from "@/components/AppIcon";
import { appLocalISODate, formatNumber } from "@/lib/format";
import type { Category, DraftFields, ProposalDto } from "@/lib/api";
import { CATEGORY_LABELS } from "@/lib/api";
import { isEditableDraft, type ConfirmState } from "./messages";
import { useAuth } from "@/lib/auth-context";

const DRAFT_FIELD = "min-w-0 border border-border-input rounded-[10px] bg-surface px-3 min-h-10 text-sm text-ink outline-none transition-colors duration-150 focus:border-ink";
const DRAFT_INPUT = `w-full ${DRAFT_FIELD}`;

export function ProposalCard({
    proposal,
    state,
    onConfirm,
    onDiscard,
}: {
    proposal: ProposalDto;
    state: ConfirmState[string];
    onConfirm: (edits: DraftFields | null) => void;
    onDiscard: () => void;
}) {
    const { salaryModeEnabled } = useAuth();
    const showActions = !state || state === "error";
    const editable = showActions && isEditableDraft(proposal);
    const missingRequired = !proposal.amount || !proposal.occurredDate || !proposal.description?.trim();
    const [editing, setEditing] = useState(missingRequired);
    const [description, setDescription] = useState(proposal.description);
    const [amount, setAmount] = useState(proposal.amount ?? "");
    const [direction, setDirection] = useState<"income" | "expense">(proposal.direction);
    const [category, setCategory] = useState<Category>(proposal.category);
    const [occurredDate, setOccurredDate] = useState(proposal.occurredDate ?? "");
    const [occurredTime, setOccurredTime] = useState(proposal.occurredTime);
    const timeTouched = occurredTime !== proposal.occurredTime;
    const dirty = description.trim() !== proposal.description || amount !== (proposal.amount ?? "")
        || direction !== proposal.direction || category !== proposal.category
        || occurredDate !== (proposal.occurredDate ?? "") || timeTouched;
    const validAmount = /^[1-9][0-9]{0,17}$/.test(amount);
    const canConfirm = editable ? validAmount && occurredDate !== "" && description.trim() !== "" : proposal.canConfirm;
    const sign = direction === "income" ? "+" : "−";
    const today = appLocalISODate(new Date());

    if (proposal.category === "salary" && !salaryModeEnabled) {
        return (
            <aside className="rounded-[12px] border border-border bg-surface px-4 py-3 text-sm text-muted">
                Salary entry hidden. Enable Salary Mode in Settings to view it.
            </aside>
        );
    }

    function confirm() {
        if (!dirty) {
            onConfirm(null);
            return;
        }
        onConfirm({
            amount,
            currency: "VND",
            direction,
            description: description.trim(),
            category,
            occurredDate: occurredDate || null,
            occurredTime: timeTouched || proposal.timeSource === "explicit" ? occurredTime : null,
            period: timeTouched ? null : proposal.period,
        });
    }

    const operationBadge = proposal.operation === "delete"
        ? "Delete entry"
        : proposal.operation === "edit"
            ? "Update entry"
            : proposal.operation === "undo"
                ? "Restore entry"
                : direction === "income" ? "Money In" : "Money Out";
    const imageAttachment = proposal.evidence?.find((ev) => ev.kind === "image");

    return (
        <article className="bg-surface border border-border rounded-[16px] overflow-hidden">
            <div className="p-4 flex flex-col gap-3">
                <div className="flex items-start justify-between gap-3">
                    {imageAttachment && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                            src={`/api/evidence/${imageAttachment.id}`}
                            alt={description || "Draft attachment"}
                            className="w-12 h-12 rounded-[10px] border border-border object-cover shrink-0"
                        />
                    )}
                    <div className="min-w-0 flex-1 flex flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex items-center rounded-[6px] border border-border bg-bg px-2 py-0.5 text-[10px] font-medium uppercase tracking-[0.06em] text-muted">
                                {operationBadge}
                            </span>
                            {imageAttachment && (
                                <span className="inline-flex items-center gap-1 rounded-[6px] bg-bg px-2 py-0.5 text-[10px] font-medium uppercase tracking-[0.06em] text-ink">
                                    <AppIcon name={imageAttachment.imageKind === "moment" ? "image-multiple-outline" : "receipt-text-outline"} size={11} />
                                    {imageAttachment.imageKind === "moment" ? "Moment" : "Receipt"}
                                </span>
                            )}
                            <span className="inline-flex items-center rounded-[6px] bg-bg px-2 py-0.5 text-xs text-muted">
                                {CATEGORY_LABELS[category]}
                            </span>
                            <span className="text-xs text-muted tabular-nums">
                                {occurredDate || "Date needed"} · {occurredTime}
                            </span>
                        </div>
                        <p className="m-0 text-[15px] font-medium text-ink truncate">
                            {description.trim() || "Untitled entry"}
                        </p>
                    </div>
                    <div className={`shrink-0 font-mono text-lg font-medium tabular-nums ${direction === "income" ? "text-inflow" : "text-ink"}`}>
                        {validAmount ? `${sign}${formatNumber(Number(amount))} ₫` : "Amount needed"}
                    </div>
                </div>

                {editable && editing && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-border-row">
                        <label className="sm:col-span-2 flex flex-col gap-1 text-[11px] font-medium uppercase tracking-[0.04em] text-muted">
                            Description
                            <input
                                id={`draft-desc-${proposal.id}`}
                                value={description}
                                maxLength={200}
                                onChange={(e) => setDescription(e.target.value)}
                                className={DRAFT_INPUT}
                            />
                        </label>
                        <div className="flex flex-col gap-1">
                            <label
                                htmlFor={`draft-amount-${proposal.id}`}
                                className="text-[11px] font-medium uppercase tracking-[0.04em] text-muted"
                            >
                                Amount (VND)
                            </label>
                            <div className="flex gap-1.5">
                                <select
                                    aria-label="Flow"
                                    value={direction}
                                    onChange={(e) => setDirection(e.target.value as "income" | "expense")}
                                    className={`${DRAFT_FIELD} shrink-0`}
                                >
                                    <option value="expense">− Out</option>
                                    <option value="income">+ In</option>
                                </select>
                                <input
                                    id={`draft-amount-${proposal.id}`}
                                    inputMode="numeric"
                                    autoComplete="off"
                                    autoFocus={!proposal.amount}
                                    value={amount ? formatNumber(Number(amount)) : ""}
                                    onChange={(e) => setAmount(e.target.value.replace(/[^0-9]/g, "").replace(/^0+/, "").slice(0, 18))}
                                    aria-invalid={!validAmount}
                                    className={`${DRAFT_INPUT} font-mono tabular-nums`}
                                    placeholder="Enter amount"
                                />
                            </div>
                        </div>
                        <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-[0.04em] text-muted">
                            Category
                            <select
                                id={`draft-cat-${proposal.id}`}
                                value={category}
                                onChange={(e) => setCategory(e.target.value as Category)}
                                className={DRAFT_INPUT}
                            >
                                {Object.entries(CATEGORY_LABELS).filter(([value]) => value !== "salary" || salaryModeEnabled).map(([value, label]) => (
                                    <option key={value} value={value}>{label}</option>
                                ))}
                            </select>
                        </label>
                        <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-[0.04em] text-muted">
                            Date
                            <input
                                type="date"
                                aria-label="Date"
                                value={occurredDate}
                                max={today}
                                onChange={(e) => setOccurredDate(e.target.value)}
                                aria-invalid={occurredDate === ""}
                                className={`${DRAFT_INPUT} tabular-nums`}
                            />
                        </label>
                        <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-[0.04em] text-muted">
                            Time
                            <input
                                type="time"
                                aria-label="Time"
                                value={occurredTime}
                                onChange={(e) => setOccurredTime(e.target.value || proposal.occurredTime)}
                                className={`${DRAFT_INPUT} tabular-nums`}
                            />
                        </label>
                    </div>
                )}

                {state === "error" && <p role="alert" className="m-0 text-xs text-danger">Could not confirm entry. Try again.</p>}

                {showActions && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <div className="flex flex-wrap items-center gap-2">
                            {canConfirm ? (
                                <button
                                    type="button"
                                    onClick={editable ? confirm : () => onConfirm(null)}
                                    className="inline-flex items-center gap-1.5 font-medium text-sm bg-signal text-on-signal border-0 rounded-[6px] px-4 min-h-9 cursor-pointer transition-colors duration-150 hover:bg-signal-hover"
                                >
                                    <AppIcon name="check" size={15} />
                                    <span>{state === "error" ? "Retry" : dirty ? "Save & confirm" : "Confirm"}</span>
                                </button>
                            ) : (
                                <span className="text-xs text-muted">
                                    {!occurredDate ? "Select a date to confirm." : "Enter an amount to confirm."}
                                </span>
                            )}
                            {editable && (
                                <button
                                    type="button"
                                    onClick={() => setEditing((open) => !open)}
                                    className="inline-flex items-center gap-1 font-medium text-xs bg-surface text-ink border border-border-input rounded-[6px] px-3 min-h-9 cursor-pointer transition-colors duration-150 hover:bg-bg"
                                >
                                    <AppIcon name="pencil-outline" size={13} />
                                    <span>{editing ? "Done" : "Edit"}</span>
                                </button>
                            )}
                        </div>
                        <button
                            type="button"
                            onClick={onDiscard}
                            className="font-medium text-xs bg-transparent text-muted border-0 rounded-[6px] px-2.5 min-h-9 cursor-pointer transition-colors duration-150 hover:bg-bg hover:text-ink"
                        >
                            Discard
                        </button>
                    </div>
                )}

                {state === "pending" && <p className="m-0 text-xs text-muted">Saving…</p>}
                {state === "discarding" && <p className="m-0 text-xs text-muted">Discarding…</p>}
                {state === "discarded" && <p className="m-0 text-xs text-muted">Discarded</p>}
                {state === "discard_error" && (
                    <div className="flex flex-wrap items-center gap-2">
                        <p role="alert" className="m-0 text-xs text-danger">Could not discard.</p>
                        <button
                            type="button"
                            onClick={onDiscard}
                            className="font-medium text-xs bg-surface border border-border-input rounded-[6px] px-3 min-h-8 cursor-pointer hover:bg-bg"
                        >
                            Retry
                        </button>
                    </div>
                )}
                {state && typeof state === "object" && (
                    <div className="flex items-center gap-2 text-xs font-medium text-inflow">
                        <AppIcon name="check" size={15} />
                        <span>Confirmed</span>
                    </div>
                )}
            </div>
        </article>
    );
}
