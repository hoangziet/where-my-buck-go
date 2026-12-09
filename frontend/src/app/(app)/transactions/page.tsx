"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AppIcon } from "@/components/AppIcon";
import { CATEGORY_ICONS } from "@/components/CategoryIcon";
import { ProposalCard } from "@/components/chat/ProposalCard";
import type { ConfirmState } from "@/components/chat/messages";
import { CalendarDayModal } from "@/components/transactions/CalendarDayModal";
import { EvidenceModal } from "@/components/transactions/EvidenceModal";
import {
    FlashbackLightbox,
    extractImageAttachment,
    type FlashbackItem,
} from "@/components/transactions/FlashbackLightbox";
import { ClearFiltersButton, RangeFilters, SearchInput, SortableHeader } from "@/components/transactions/TableControls";
import { SalaryPinDialog, type SalaryPinMode } from "@/components/transactions/SalaryPinDialog";
import { TransactionChangePreview, type PendingChange } from "@/components/transactions/TransactionChangePreview";
import { TransactionDetailsModal } from "@/components/transactions/TransactionDetailsModal";
import { TransactionFormModal, type TransactionFormValues } from "@/components/transactions/TransactionFormModal";
import {
    DEFAULT_SORT,
    EMPTY_RANGE,
    SORT_LABELS,
    dayGroup,
    displayDate,
    downloadCsv,
    matchesRange,
    signedAmount,
    sortDirectionLabel,
    sortTransactions,
    type CategoryFilter,
    type RangeFilter,
    type Sort,
    type SortKey,
} from "@/components/transactions/table";
import * as api from "@/lib/api";
import type { Category, ProposalDto, TransactionDto } from "@/lib/api";
import { ApiError, CATEGORY_LABELS } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { useSalaryAutoLock } from "@/lib/use-salary-auto-lock";
import { appLocalISODate, appLocalTime, formatVND, formatVNDSigned } from "@/lib/format";

type ViewMode = "list" | "calendar" | "moments";
type FlowTab = "all" | "expense" | "income" | "pending";

function monthHeading(yyyyMm: string): string {
    const [year, month] = yyyyMm.split("-").map(Number);
    if (!year || !month) return yyyyMm;
    return new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString("en-US", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
    });
}

export default function TransactionsPage() {
    return (
        <Suspense fallback={null}>
            <TransactionsPageInner />
        </Suspense>
    );
}

function TransactionsPageInner() {
    const searchParams = useSearchParams();
    const initialView = ((): ViewMode => {
        const v = searchParams.get("view");
        return v === "moments" || v === "calendar" ? v : "list";
    })();
    const initialCategory = ((): CategoryFilter => {
        const c = searchParams.get("category");
        return c && c in CATEGORY_LABELS ? (c as Category) : "all";
    })();

    const { salaryUnlocked, salaryPinSet, lockSalary } = useAuth();
    const [pinDialog, setPinDialog] = useState<SalaryPinMode | null>(null);
    useSalaryAutoLock();
    const today = appLocalISODate(new Date());
    const [calendarMonth, setCalendarMonth] = useState(today.slice(0, 7));
    const [viewMode, setViewMode] = useState<ViewMode>(initialView);
    const [flowTab, setFlowTab] = useState<FlowTab>("all");
    const [includeReceiptsInMoments, setIncludeReceiptsInMoments] = useState(false);

    const [items, setItems] = useState<TransactionDto[]>([]);
    const [nextCursor, setNextCursor] = useState<string | null>(null);
    const [loadingMore, setLoadingMore] = useState(false);
    const [pendingDrafts, setPendingDrafts] = useState<ProposalDto[]>([]);
    const [draftConfirmState, setDraftConfirmState] = useState<ConfirmState>({});
    const draftKeys = useRef(new Map<string, string>());

    const [loading, setLoading] = useState(true);
    const [query, setQuery] = useState("");
    const [categoryChoice, setCategoryFilter] = useState<CategoryFilter>(initialCategory);
    // When the salary window closes, the Salary chip falls back to "All" instead of showing an empty list.
    const categoryFilter: CategoryFilter = categoryChoice === "salary" && !salaryUnlocked ? "all" : categoryChoice;
    const [range, setRange] = useState<RangeFilter>(EMPTY_RANGE);
    const [sort, setSort] = useState<Sort>(DEFAULT_SORT);
    const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

    const [lastDeleted, setLastDeleted] = useState<{ tx: TransactionDto; deletedVersion: number } | null>(null);
    const [revealedId, setRevealedId] = useState<string | null>(null);
    const [editing, setEditing] = useState<TransactionDto | null>(null);
    const [adding, setAdding] = useState(false);
    const [pendingChange, setPendingChange] = useState<PendingChange | null>(null);
    const [viewingEvidenceFor, setViewingEvidenceFor] = useState<TransactionDto | null>(null);
    const [viewingTransaction, setViewingTransaction] = useState<TransactionDto | null>(null);
    const [viewingDay, setViewingDay] = useState<string | null>(null);
    const [lightboxState, setLightboxState] = useState<{ items: FlashbackItem[]; index: number } | null>(null);

    const [error, setError] = useState<string | null>(null);
    const [deletingIds, setDeletingIds] = useState<Set<string>>(new Set());
    const [undoing, setUndoing] = useState(false);
    const [changeRequestPending, setChangeRequestPending] = useState(false);

    useEffect(() => {
        let active = true;
        Promise.all([api.listTransactions(), api.listOpenProposals().catch(() => ({ items: [] as ProposalDto[] }))])
            .then(([txRes, draftRes]) => {
                if (!active) return;
                setItems(txRes.items);
                setNextCursor(txRes.nextCursor ?? null);
                setPendingDrafts(draftRes.items);
            })
            .catch((err) => {
                if (active) setError(err instanceof Error ? err.message : "Failed to load activity");
            })
            .finally(() => {
                if (active) setLoading(false);
            });
        return () => {
            active = false;
        };
    }, [salaryUnlocked]);

    async function loadMore() {
        if (!nextCursor || loadingMore) return;
        setLoadingMore(true);
        setError(null);
        try {
            const page = await api.listTransactions(nextCursor);
            setItems((previous) => {
                const known = new Set(previous.map((item) => item.id));
                return [...previous, ...page.items.filter((item) => !known.has(item.id))];
            });
            setNextCursor(page.nextCursor ?? null);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to load more activity");
        } finally {
            setLoadingMore(false);
        }
    }

    function draftActionKey(action: "confirm" | "discard", id: string): string {
        const k = `${action}:${id}`;
        const existing = draftKeys.current.get(k);
        if (existing) return existing;
        const created = crypto.randomUUID();
        draftKeys.current.set(k, created);
        return created;
    }

    async function handleConfirmPendingDraft(original: ProposalDto, edits: api.DraftFields | null) {
        const existing = draftConfirmState[original.id];
        if (existing && existing !== "error") return;
        setDraftConfirmState((prev) => ({ ...prev, [original.id]: "pending" }));
        let proposal = original;
        try {
            if (edits) {
                proposal = await api.amendProposal(
                    original.id,
                    original.version,
                    edits,
                    `Edited draft "${edits.description}" in Activity`,
                );
                setPendingDrafts((prev) => prev.map((p) => (p.id === proposal.id ? proposal : p)));
                draftKeys.current.delete(`confirm:${original.id}`);
            }
            const { transaction } = await api.confirmProposal(
                proposal.id,
                proposal.version,
                draftActionKey("confirm", proposal.id),
            );
            const full = await api.getTransaction(transaction.id).catch(() => transaction);
            setItems((prev) => [full, ...prev]);
            setDraftConfirmState((prev) => ({ ...prev, [proposal.id]: { transactionId: transaction.id } }));
            setPendingDrafts((prev) => prev.filter((p) => p.id !== proposal.id));
            draftKeys.current.delete(`confirm:${proposal.id}`);
        } catch {
            setDraftConfirmState((prev) => ({ ...prev, [proposal.id]: "error" }));
        }
    }

    async function handleDiscardPendingDraft(proposal: ProposalDto) {
        const existing = draftConfirmState[proposal.id];
        if (existing && existing !== "discard_error") return;
        setDraftConfirmState((prev) => ({ ...prev, [proposal.id]: "discarding" }));
        try {
            await api.discardProposal(proposal.id, proposal.version, draftActionKey("discard", proposal.id));
            setDraftConfirmState((prev) => ({ ...prev, [proposal.id]: "discarded" }));
            setPendingDrafts((prev) => prev.filter((p) => p.id !== proposal.id));
            draftKeys.current.delete(`discard:${proposal.id}`);
        } catch {
            setDraftConfirmState((prev) => ({ ...prev, [proposal.id]: "discard_error" }));
        }
    }

    const visible = useMemo(() => {
        const filtered = items.filter((t) => {
            if (flowTab === "expense" && t.direction !== "expense") return false;
            if (flowTab === "income" && t.direction !== "income") return false;
            if (categoryFilter !== "all" && t.category !== categoryFilter) return false;
            if (query && !t.description.toLowerCase().includes(query.toLowerCase())) return false;
            return matchesRange(t, range);
        });
        return sortTransactions(filtered, sort);
    }, [items, flowTab, categoryFilter, query, range, sort]);

    const filtersActive =
        query !== "" ||
        (flowTab !== "all" && flowTab !== "pending") ||
        categoryFilter !== "all" ||
        Object.values(range).some(Boolean);

    function clearFilters() {
        setQuery("");
        if (flowTab !== "pending") setFlowTab("all");
        setCategoryFilter("all");
        setRange(EMPTY_RANGE);
    }

    function applyCalendarMonth(month: string) {
        if (!month) return;
        setCalendarMonth(month);
        const [year, monthNumber] = month.split("-").map(Number);
        const start = `${month}-01`;
        const end = new Date(Date.UTC(year, monthNumber, 0)).toISOString().slice(0, 10);
        setRange((current) => ({ ...current, dateFrom: start, dateTo: end }));
    }

    const { visibleIncome, visibleExpense, visibleNet } = useMemo(() => {
        let inc = 0;
        let exp = 0;
        for (const t of visible) {
            const val = Number(t.amount);
            if (t.direction === "income") inc += val;
            else exp += val;
        }
        return { visibleIncome: inc, visibleExpense: exp, visibleNet: inc - exp };
    }, [visible]);

    const visiblePhotoItems: FlashbackItem[] = useMemo(() => {
        const list: FlashbackItem[] = [];
        for (const tx of visible) {
            const img = extractImageAttachment(tx);
            if (!img) continue;
            if (viewMode === "moments" && !includeReceiptsInMoments && img.imageKind !== "moment") {
                continue;
            }
            list.push({ transaction: tx, evidenceId: img.id, imageKind: img.imageKind });
        }
        return list;
    }, [visible, viewMode, includeReceiptsInMoments]);

    const momentsByMonth = useMemo(() => {
        const grouped = new Map<string, FlashbackItem[]>();
        for (const item of visiblePhotoItems) {
            const monthKey = item.transaction.occurredDate.slice(0, 7);
            if (!grouped.has(monthKey)) grouped.set(monthKey, []);
            grouped.get(monthKey)!.push(item);
        }
        return Array.from(grouped.entries());
    }, [visiblePhotoItems]);

    function openLightboxForTransaction(tx: TransactionDto) {
        const allPhotos: FlashbackItem[] = [];
        let targetIdx = 0;
        const source = viewMode === "moments" ? visiblePhotoItems.map((p) => p.transaction) : visible;
        for (const candidate of source) {
            const img = extractImageAttachment(candidate);
            if (!img) continue;
            if (candidate.id === tx.id) targetIdx = allPhotos.length;
            allPhotos.push({ transaction: candidate, evidenceId: img.id, imageKind: img.imageKind });
        }
        if (allPhotos.length > 0) {
            setLightboxState({ items: allPhotos, index: targetIdx });
        }
    }

    async function handleStaleVersion(err: unknown): Promise<boolean> {
        if (!(err instanceof ApiError) || err.status !== 409) return false;
        try {
            const res = await api.listTransactions();
            setItems(res.items);
            setNextCursor(res.nextCursor ?? null);
        } catch {
            /* best-effort refresh */
        }
        setError("This entry changed somewhere else, so the list was reloaded. Please try again.");
        return true;
    }

    async function handleDelete(t: TransactionDto) {
        if (deletingIds.has(t.id) || pendingChange) return;
        setError(null);
        setDeletingIds((prev) => new Set(prev).add(t.id));
        try {
            const proposal = await api.proposeChange("delete", t.id, t.version, `Deleted "${t.description}" from Activity`);
            setPendingChange({
                proposal,
                action: "delete",
                original: t,
                confirmKey: crypto.randomUUID(),
                discardKey: crypto.randomUUID(),
            });
        } catch (err) {
            if (await handleStaleVersion(err)) return;
            setError(err instanceof Error ? err.message : "Failed to delete entry");
        } finally {
            setDeletingIds((prev) => {
                const next = new Set(prev);
                next.delete(t.id);
                return next;
            });
        }
    }

    async function handleCreate(values: TransactionFormValues) {
        const draft = await api.createTransactionDraft(values, `Added "${values.description}" from Activity`);
        const { transaction } = await api.confirmProposal(draft.id, draft.version, crypto.randomUUID());
        setItems((prev) => [transaction, ...prev]);
        setAdding(false);
    }

    async function handleEditSave(fields: TransactionFormValues) {
        if (!editing) return;
        setError(null);
        try {
            const original = editing;
            const proposal = await api.proposeChange(
                "edit",
                original.id,
                original.version,
                `Edited "${original.description}" from Activity`,
                {
                    amount: fields.amount,
                    currency: "VND",
                    direction: fields.direction,
                    description: fields.description,
                    category: fields.category,
                    occurredDate: fields.occurredDate,
                    occurredTime: fields.occurredTime,
                },
            );
            setPendingChange({
                proposal,
                action: "edit",
                original,
                confirmKey: crypto.randomUUID(),
                discardKey: crypto.randomUUID(),
            });
            setEditing(null);
        } catch (err) {
            if (await handleStaleVersion(err)) {
                setEditing(null);
                return;
            }
            setError(err instanceof Error ? err.message : "Failed to save changes");
        }
    }

    async function handleUndo() {
        if (!lastDeleted || undoing || pendingChange) return;
        const { tx: target, deletedVersion } = lastDeleted;
        setError(null);
        setUndoing(true);
        try {
            const proposal = await api.proposeChange("undo", target.id, deletedVersion, `Restored "${target.description}"`);
            setPendingChange({
                proposal,
                action: "undo",
                original: target,
                confirmKey: crypto.randomUUID(),
                discardKey: crypto.randomUUID(),
            });
        } catch (err) {
            if (await handleStaleVersion(err)) {
                setLastDeleted(null);
                return;
            }
            setError(err instanceof Error ? err.message : "Could not restore entry");
        } finally {
            setUndoing(false);
        }
    }

    async function handleConfirmChange() {
        if (!pendingChange || changeRequestPending) return;
        setError(null);
        setChangeRequestPending(true);
        try {
            const { transaction } = await api.confirmProposal(
                pendingChange.proposal.id,
                pendingChange.proposal.version,
                pendingChange.confirmKey,
            );
            if (pendingChange.action === "edit") {
                const prevItem = items.find((i) => i.id === transaction.id);
                setItems((prev) =>
                    prev.map((i) =>
                        i.id === transaction.id
                            ? { ...transaction, evidence: prevItem?.evidence, evidenceIds: prevItem?.evidenceIds }
                            : i,
                    ),
                );
            } else if (pendingChange.action === "delete") {
                setItems((prev) => prev.filter((i) => i.id !== transaction.id));
                setLastDeleted({ tx: pendingChange.original, deletedVersion: transaction.version });
                setRevealedId(null);
            } else {
                const full = await api.getTransaction(transaction.id).catch(() => transaction);
                setItems((prev) => [...prev, full].sort((a, b) => (a.occurredDate < b.occurredDate ? 1 : -1)));
                setLastDeleted(null);
            }
            setPendingChange(null);
        } catch (err) {
            if (await handleStaleVersion(err)) setPendingChange(null);
            else setError(err instanceof Error ? err.message : "Failed to apply this change");
        } finally {
            setChangeRequestPending(false);
        }
    }

    async function handleCancelChange() {
        if (!pendingChange || changeRequestPending) return;
        setError(null);
        setChangeRequestPending(true);
        try {
            await api.discardProposal(
                pendingChange.proposal.id,
                pendingChange.proposal.version,
                pendingChange.discardKey,
            );
            setPendingChange(null);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Could not cancel preview");
        } finally {
            setChangeRequestPending(false);
        }
    }

    const groups = useMemo(() => {
        const now = new Date();
        const todayIso = appLocalISODate(now);
        const yesterdayIso = appLocalISODate(new Date(now.getTime() - 24 * 60 * 60 * 1000));
        if (sort.key !== "date") {
            return [[`Sorted by ${SORT_LABELS[sort.key].toLowerCase()}`, visible] as [string, TransactionDto[]]];
        }
        const map = new Map<string, TransactionDto[]>();
        for (const t of visible) {
            const g = dayGroup(t, todayIso, yesterdayIso);
            if (!map.has(g)) map.set(g, []);
            map.get(g)!.push(t);
        }
        return Array.from(map.entries());
    }, [visible, sort.key]);

    return (
        <main className="flex-1 flex flex-col gap-5 px-4 pb-12 pt-6 lg:px-10 lg:pt-8 lg:pb-14 max-w-[1280px] w-full mx-auto relative">
            {/* Header */}
            <div className="flex flex-wrap items-end justify-between gap-4">
                <div className="flex flex-col gap-1">
                    <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-muted">
                        Ledger &amp; flashbacks
                    </span>
                    <h1 className="m-0 text-[28px] lg:text-[32px] font-normal tracking-tight">Activity</h1>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    {(pendingDrafts.length > 0 || flowTab === "pending") && (
                        <button
                            type="button"
                            aria-pressed={flowTab === "pending"}
                            onClick={() => setFlowTab(flowTab === "pending" ? "all" : "pending")}
                            className={`flex items-center gap-1.5 rounded-[6px] px-3.5 min-h-10 text-sm font-medium cursor-pointer transition-colors duration-150 border ${
                                flowTab === "pending"
                                    ? "bg-ink text-white border-ink"
                                    : "bg-signal-soft text-signal border-signal-soft hover:border-signal"
                            }`}
                        >
                            <AppIcon name={flowTab === "pending" ? "arrow-left" : "clock-outline"} size={16} />
                            {flowTab === "pending" ? (
                                <span>Back to activity</span>
                            ) : (
                                <>
                                    <span className="sm:hidden">{pendingDrafts.length} pending</span>
                                    <span className="hidden sm:inline">
                                        {pendingDrafts.length} waiting for confirmation
                                    </span>
                                </>
                            )}
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => downloadCsv(visible)}
                        disabled={visible.length === 0}
                        className="flex items-center gap-1.5 bg-surface border border-border-input rounded-[6px] px-3.5 min-h-10 text-sm font-medium text-ink cursor-pointer transition-colors duration-150 hover:bg-bg disabled:opacity-50"
                    >
                        <AppIcon name="download" size={16} />
                        <span className="hidden sm:inline">Export CSV</span>
                    </button>
                    <button
                        type="button"
                        aria-label="Add entry"
                        onClick={() => setAdding(true)}
                        className="flex items-center gap-1.5 bg-signal text-on-signal border-0 rounded-[6px] px-4 min-h-10 text-sm font-medium cursor-pointer transition-colors duration-150 hover:bg-signal-hover"
                    >
                        <AppIcon name="plus" size={16} />
                        <span>Add entry</span>
                    </button>
                </div>
            </div>

            {/* Persistent 3-Figure Cashflow Summary Bar */}
            <section
                aria-label="Filtered cashflow summary"
                className="grid grid-cols-3 gap-2.5 sm:gap-4 rounded-[16px] border border-border bg-surface p-3.5 sm:p-4"
            >
                <div className="flex flex-col gap-0.5">
                    <span className="text-[10px] sm:text-[11px] font-medium uppercase tracking-[0.06em] text-muted">
                        Money In
                    </span>
                    <span className="font-mono text-sm sm:text-lg font-medium text-inflow tabular-nums truncate">
                        {loading ? "…" : formatVNDSigned(visibleIncome, "income")}
                    </span>
                </div>
                <div className="flex flex-col gap-0.5 border-x border-border px-2.5 sm:px-4">
                    <span className="text-[10px] sm:text-[11px] font-medium uppercase tracking-[0.06em] text-muted">
                        Money Out
                    </span>
                    <span className="font-mono text-sm sm:text-lg font-medium text-ink tabular-nums truncate">
                        {loading ? "…" : formatVNDSigned(visibleExpense, "expense")}
                    </span>
                </div>
                <div className="flex flex-col gap-0.5 pl-1">
                    <span className="text-[10px] sm:text-[11px] font-medium uppercase tracking-[0.06em] text-muted">
                        Net ({loading ? "…" : visible.length})
                    </span>
                    <span
                        className={`font-mono text-sm sm:text-lg font-medium tabular-nums truncate ${
                            visibleNet > 0 ? "text-inflow" : visibleNet < 0 ? "text-danger" : "text-ink"
                        }`}
                    >
                        {loading ? "…" : formatVND(visibleNet)}
                    </span>
                </div>
            </section>

            {/* Row 1: money direction + view mode */}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div role="tablist" aria-label="Cashflow filter" className="flex items-center gap-1 overflow-x-auto">
                    {(
                        [
                            { key: "all", label: "All" },
                            { key: "expense", label: "Money Out" },
                            { key: "income", label: "Money In" },
                        ] as { key: FlowTab; label: string }[]
                    ).map((tab) => (
                        <button
                            key={tab.key}
                            type="button"
                            role="tab"
                            aria-selected={flowTab === tab.key}
                            onClick={() => setFlowTab(tab.key)}
                            className={`shrink-0 rounded-[6px] px-3 min-h-9 text-xs font-medium cursor-pointer transition-colors ${
                                flowTab === tab.key
                                    ? "bg-ink text-white border border-ink"
                                    : "bg-surface text-muted border border-border-input hover:text-ink hover:bg-bg"
                            }`}
                        >
                            {tab.label}
                        </button>
                    ))}
                </div>

                {flowTab !== "pending" && (
                    <div
                        role="group"
                        aria-label="Activity view mode"
                        className="inline-flex items-center gap-0.5 rounded-[6px] border border-border-input bg-surface p-0.5"
                    >
                        {(
                            [
                                { mode: "list", label: "List", icon: "format-list-bulleted" },
                                { mode: "calendar", label: "Calendar", icon: "calendar-blank-outline" },
                                { mode: "moments", label: "Moments", icon: "image-multiple-outline" },
                            ] as const
                        ).map(({ mode, label, icon }) => (
                            <button
                                key={mode}
                                type="button"
                                aria-pressed={viewMode === mode}
                                onClick={() => setViewMode(mode)}
                                className={`inline-flex items-center gap-1.5 rounded-[4px] px-3 min-h-8 text-xs font-medium border-0 cursor-pointer transition-colors ${
                                    viewMode === mode
                                        ? "bg-signal text-on-signal"
                                        : "bg-transparent text-muted hover:text-ink"
                                }`}
                            >
                                <AppIcon name={icon} size={14} />
                                <span>{label}</span>
                            </button>
                        ))}
                    </div>
                )}
            </div>

            {/* Row 2: categories, with Salary behind the salary PIN */}
            {flowTab !== "pending" && (
                <div className="flex flex-col gap-2">
                    <div role="group" aria-label="Category" className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                        {(["all", ...Object.keys(CATEGORY_LABELS)] as CategoryFilter[]).map((value) => {
                            const lockedSalary = value === "salary" && !salaryUnlocked;
                            const selected = categoryFilter === value;
                            return (
                                <button
                                    key={value}
                                    type="button"
                                    aria-pressed={selected}
                                    onClick={() => {
                                        if (lockedSalary) setPinDialog(salaryPinSet ? "unlock" : "create");
                                        else setCategoryFilter(selected && value !== "all" ? "all" : value);
                                    }}
                                    className={`shrink-0 inline-flex items-center gap-1.5 rounded-full px-3 min-h-8 text-xs font-medium cursor-pointer transition-colors border ${
                                        selected
                                            ? "bg-signal text-on-signal border-signal"
                                            : lockedSalary
                                              ? "bg-bg text-muted border-dashed border-border-input hover:text-ink"
                                              : "bg-surface text-ink-2 border-border-input hover:text-ink hover:bg-bg"
                                    }`}
                                >
                                    {value !== "all" && (
                                        <AppIcon name={lockedSalary ? "lock-outline" : CATEGORY_ICONS[value]} size={14} />
                                    )}
                                    <span>{value === "all" ? "All categories" : CATEGORY_LABELS[value]}</span>
                                </button>
                            );
                        })}
                    </div>
                    {salaryUnlocked && (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                            <span className="inline-flex items-center gap-1.5">
                                <AppIcon name="lock-open-variant-outline" size={14} />
                                Salary is visible. It locks again when you leave this page.
                            </span>
                            <button
                                type="button"
                                onClick={() => void lockSalary().catch(() => setError("Could not lock salary. Please try again."))}
                                className="bg-transparent border-0 p-0 text-xs font-medium text-signal underline underline-offset-2 cursor-pointer"
                            >
                                Lock now
                            </button>
                            <button
                                type="button"
                                onClick={() => setPinDialog("change")}
                                className="bg-transparent border-0 p-0 text-xs font-medium text-signal underline underline-offset-2 cursor-pointer"
                            >
                                Change PIN
                            </button>
                        </div>
                    )}
                </div>
            )}

            {/* Search & range filters (hidden while reviewing pending entries) */}
            {flowTab !== "pending" && (
                <>
                    <div className="flex flex-wrap items-center gap-2.5">
                        <div className="flex-1 min-w-[220px]">
                            <SearchInput
                                id="tx-search"
                                query={query}
                                onChange={setQuery}
                                placeholder="Search description…"
                            />
                        </div>
                        <button
                            type="button"
                            aria-expanded={mobileFiltersOpen}
                            onClick={() => setMobileFiltersOpen((open) => !open)}
                            className="lg:hidden inline-flex items-center gap-1.5 text-xs font-medium bg-surface border border-border-input rounded-[6px] px-3 min-h-10 cursor-pointer"
                        >
                            <AppIcon name="tune-variant" size={14} />
                            <span>More filters</span>
                        </button>
                    </div>

                    <div className="hidden lg:flex flex-wrap gap-2.5 items-end -mt-1">
                        <RangeFilters range={range} onChange={setRange} />
                        {filtersActive && <ClearFiltersButton onClick={clearFilters} />}
                    </div>

                    {mobileFiltersOpen && (
                        <div className="lg:hidden flex flex-col gap-3 bg-surface border border-border rounded-[16px] p-4">
                            <label className="flex flex-col gap-1 text-[11px] uppercase tracking-[0.04em] text-muted">
                                Sort by
                                <select
                                    value={`${sort.key}:${sort.dir}`}
                                    onChange={(e) => {
                                        const [key, dir] = e.target.value.split(":") as [SortKey, Sort["dir"]];
                                        setSort({ key, dir });
                                    }}
                                    className="text-sm normal-case tracking-normal text-ink bg-surface border border-border-input rounded-[10px] px-3 min-h-10"
                                >
                                    {(Object.keys(SORT_LABELS) as SortKey[]).flatMap((key) =>
                                        (["desc", "asc"] as const).map((dir) => (
                                            <option key={`${key}:${dir}`} value={`${key}:${dir}`}>
                                                {SORT_LABELS[key]} · {sortDirectionLabel(key, dir)}
                                            </option>
                                        )),
                                    )}
                                </select>
                            </label>
                            <RangeFilters range={range} onChange={setRange} />
                            {filtersActive && <ClearFiltersButton onClick={clearFilters} />}
                        </div>
                    )}
                </>
            )}

            {error && <p role="alert" className="m-0 text-sm text-danger">{error}</p>}

            {!loading && nextCursor && flowTab !== "pending" && (
                <p className="m-0 text-xs text-muted">
                    Showing the latest {items.length} entries. Filters, totals, and CSV export cover loaded entries only.
                </p>
            )}

            {/* Pending Review Tab */}
            {flowTab === "pending" && (
                <section aria-label="Pending entries" className="flex flex-col gap-3">
                    {pendingDrafts.length === 0 ? (
                        <div className="rounded-[16px] border border-border bg-surface p-8 text-center text-sm text-muted">
                            No pending entries waiting for confirmation.
                        </div>
                    ) : (
                        pendingDrafts.map((proposal) => (
                            <ProposalCard
                                key={`${proposal.id}:${proposal.version}`}
                                proposal={proposal}
                                state={draftConfirmState[proposal.id]}
                                onConfirm={(edits) => handleConfirmPendingDraft(proposal, edits)}
                                onDiscard={() => handleDiscardPendingDraft(proposal)}
                            />
                        ))
                    )}
                </section>
            )}

            {/* Moments View (Flashback Gallery) */}
            {flowTab !== "pending" && viewMode === "moments" && (
                <section aria-label="Moments timeline" className="flex flex-col gap-5">
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-border bg-surface px-4 py-3">
                        <div className="flex flex-col gap-0.5">
                            <h2 className="m-0 text-sm font-medium">Moments timeline</h2>
                            <span className="text-xs text-muted">
                                {includeReceiptsInMoments
                                    ? "Showing moment photos and payment receipts"
                                    : "Showing real-life moment photos only"}
                            </span>
                        </div>
                        <label className="inline-flex items-center gap-2 text-xs font-medium text-ink cursor-pointer">
                            <input
                                type="checkbox"
                                checked={includeReceiptsInMoments}
                                onChange={(e) => setIncludeReceiptsInMoments(e.target.checked)}
                                className="size-4 accent-ink cursor-pointer"
                            />
                            <span>Include receipts</span>
                        </label>
                    </div>

                    {!loading && momentsByMonth.length === 0 && (
                        <div className="rounded-[16px] border border-border bg-surface p-10 text-center flex flex-col items-center gap-2">
                            <AppIcon name="image-multiple-outline" size={26} className="text-muted" />
                            <p className="m-0 text-sm font-medium text-ink">No moments found</p>
                            <p className="m-0 text-xs text-muted max-w-[380px]">
                                Snap a photo of dinner, a cinema outing, or a trip in Ask with a short note like &ldquo;Cinema with friends 200k&rdquo; to build your flashback timeline.
                            </p>
                        </div>
                    )}

                    {momentsByMonth.map(([monthKey, monthItems]) => {
                        const monthNetTotal = monthItems.reduce(
                            (sum, item) => sum + signedAmount(item.transaction),
                            0,
                        );
                        return (
                            <div key={monthKey} className="flex flex-col gap-3">
                                <div className="flex items-baseline justify-between gap-3 border-b border-border pb-2">
                                    <h3 className="m-0 text-base font-medium">{monthHeading(monthKey)}</h3>
                                    <span className="font-mono text-xs text-muted tabular-nums">
                                        {monthItems.length} {monthItems.length === 1 ? "photo" : "photos"} ·{" "}
                                        {formatVND(monthNetTotal)}
                                    </span>
                                </div>
                                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                                    {monthItems.map((item) => {
                                        const tx = item.transaction;
                                        const isIncome = tx.direction === "income";
                                        const globalIdx = visiblePhotoItems.findIndex(
                                            (p) => p.transaction.id === tx.id,
                                        );
                                        return (
                                            <article
                                                key={tx.id}
                                                className="group flex flex-col overflow-hidden rounded-[16px] border border-border bg-surface transition-colors hover:border-ink"
                                            >
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setLightboxState({
                                                            items: visiblePhotoItems,
                                                            index: Math.max(0, globalIdx),
                                                        })
                                                    }
                                                    className="relative aspect-[4/3] w-full overflow-hidden border-0 border-b border-border bg-bg p-0 cursor-pointer"
                                                >
                                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                                    <img
                                                        src={`/api/evidence/${item.evidenceId}`}
                                                        alt={tx.description}
                                                        className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                                                        loading="lazy"
                                                    />
                                                    <span className="absolute top-3 left-3 inline-flex items-center gap-1 rounded-[6px] bg-ink/85 px-2 py-0.5 text-[10px] font-medium uppercase tracking-[0.06em] text-signal-bright">
                                                        <AppIcon
                                                            name={item.imageKind === "moment" ? "image-multiple-outline" : "receipt-text-outline"}
                                                            size={11}
                                                        />
                                                        {item.imageKind === "moment" ? "Moment" : "Receipt"}
                                                    </span>
                                                </button>
                                                <div className="p-4 flex items-start justify-between gap-3">
                                                    <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                                                        <button
                                                            type="button"
                                                            onClick={() => setViewingTransaction(tx)}
                                                            className="m-0 p-0 border-0 bg-transparent text-left text-sm font-medium text-ink truncate cursor-pointer hover:underline underline-offset-2"
                                                        >
                                                            {tx.description}
                                                        </button>
                                                        <span className="text-xs text-muted tabular-nums">
                                                            {CATEGORY_LABELS[tx.category]} · {tx.occurredDate} ·{" "}
                                                            {tx.occurredTime}
                                                        </span>
                                                    </div>
                                                    <span
                                                        className={`shrink-0 font-mono text-sm font-medium tabular-nums ${
                                                            isIncome ? "text-inflow" : "text-ink"
                                                        }`}
                                                    >
                                                        {formatVNDSigned(Number(tx.amount), tx.direction)}
                                                    </span>
                                                </div>
                                            </article>
                                        );
                                    })}
                                </div>
                            </div>
                        );
                    })}
                </section>
            )}

            {/* Calendar View (with Inline Moment/Photo Thumbnails) */}
            {flowTab !== "pending" && viewMode === "calendar" && (
                <section className="bg-surface border border-border rounded-[16px] p-3 lg:p-5">
                    <div className="flex items-center justify-between gap-3 mb-4">
                        <h2 className="m-0 text-base font-medium">Activity calendar</h2>
                        <label className="flex items-center gap-2 text-sm text-muted">
                            <span className="sr-only">Calendar month</span>
                            <input
                                type="month"
                                aria-label="Calendar month"
                                value={calendarMonth}
                                onChange={(event) => applyCalendarMonth(event.target.value)}
                                className="min-h-10 rounded-[10px] border border-border-input bg-surface px-3 text-sm text-ink outline-none focus:border-ink tabular-nums"
                            />
                        </label>
                    </div>
                    <div className="grid grid-cols-7 gap-px overflow-hidden rounded-[12px] border border-border bg-border">
                        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => (
                            <div
                                key={day}
                                className="bg-bg px-1 py-2 text-center text-[11px] font-medium uppercase tracking-[0.04em] text-muted"
                            >
                                {day}
                            </div>
                        ))}
                        {(() => {
                            const [year, month] = calendarMonth.split("-").map(Number);
                            const offset = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
                            const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
                            return Array.from({ length: Math.ceil((offset + days) / 7) * 7 }, (_, index) => {
                                const day = index - offset + 1;
                                if (day < 1 || day > days) {
                                    return <div key={`empty-${index}`} className="min-h-22 bg-surface lg:min-h-30" />;
                                }
                                const date = `${calendarMonth}-${String(day).padStart(2, "0")}`;
                                const dayItems = visible.filter((tx) => tx.occurredDate === date);
                                const total = dayItems.reduce((sum, tx) => sum + signedAmount(tx), 0);
                                const featuredPhotoTx =
                                    dayItems.find((tx) => extractImageAttachment(tx)?.imageKind === "moment") ??
                                    dayItems.find((tx) => extractImageAttachment(tx) !== null);
                                const featuredPhoto = featuredPhotoTx ? extractImageAttachment(featuredPhotoTx) : null;

                                return (
                                    <div key={date} className="min-h-22 overflow-hidden bg-surface p-1.5 lg:min-h-30 lg:p-2 flex flex-col gap-1">
                                        <div className="flex items-center justify-between gap-1">
                                            <span className="text-xs font-medium tabular-nums">{day}</span>
                                            {dayItems.length > 0 && (
                                                <span
                                                    className={`truncate font-mono text-[9px] lg:text-[10px] tabular-nums ${
                                                        total > 0 ? "text-inflow" : "text-muted"
                                                    }`}
                                                >
                                                    {formatVND(total)}
                                                </span>
                                            )}
                                        </div>

                                        {featuredPhoto && featuredPhotoTx && (
                                            <button
                                                type="button"
                                                aria-label={`Open photo for ${featuredPhotoTx.description}`}
                                                onClick={() => openLightboxForTransaction(featuredPhotoTx)}
                                                className="relative h-10 lg:h-12 w-full overflow-hidden rounded-[6px] border border-border p-0 bg-bg cursor-pointer shrink-0"
                                            >
                                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                                <img
                                                    src={`/api/evidence/${featuredPhoto.id}`}
                                                    alt={featuredPhotoTx.description}
                                                    className="h-full w-full object-cover"
                                                    loading="lazy"
                                                />
                                            </button>
                                        )}

                                        <div className="flex flex-col gap-0.5">
                                            {dayItems.slice(0, featuredPhoto ? 2 : 3).map((tx) => (
                                                <button
                                                    type="button"
                                                    key={tx.id}
                                                    title={`${tx.description}: ${formatVNDSigned(Number(tx.amount), tx.direction)}`}
                                                    onClick={() => setViewingTransaction(tx)}
                                                    className={`w-full truncate rounded-[4px] border-0 px-1.5 py-0.5 text-left text-[9px] lg:text-[11px] cursor-pointer ${
                                                        tx.direction === "income"
                                                            ? "bg-inflow-bg text-inflow font-medium"
                                                            : "bg-bg text-ink-2"
                                                    }`}
                                                >
                                                    {tx.description}
                                                </button>
                                            ))}
                                            {dayItems.length > (featuredPhoto ? 2 : 3) && (
                                                <button
                                                    type="button"
                                                    onClick={() => setViewingDay(date)}
                                                    className="border-0 bg-transparent p-0 text-left text-[9px] lg:text-[10px] font-medium text-ink cursor-pointer hover:underline"
                                                >
                                                    +{dayItems.length - (featuredPhoto ? 2 : 3)} more
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                );
                            });
                        })()}
                    </div>
                </section>
            )}

            {/* List View */}
            {flowTab !== "pending" && viewMode === "list" && (
                <>
                    {!loading && visible.length === 0 && (
                        <div className="rounded-[16px] border border-border bg-surface p-8 text-center text-sm text-muted">
                            {items.length > 0
                                ? "No entries match your active filters."
                                : "No entries yet. Log your first one in Ask."}
                        </div>
                    )}

                    {visible.length > 0 && (
                        <>
                            {/* Desktop table */}
                            <div className="hidden lg:block bg-surface border border-border rounded-[16px] overflow-x-auto">
                                <table className="w-full min-w-[680px] border-collapse text-sm">
                                    <thead>
                                        <tr className="text-muted text-[11px] uppercase tracking-[0.06em]">
                                            <SortableHeader column="date" sort={sort} onSort={setSort} className="px-5" />
                                            <SortableHeader column="description" sort={sort} onSort={setSort} />
                                            <SortableHeader column="category" sort={sort} onSort={setSort} />
                                            <SortableHeader column="type" sort={sort} onSort={setSort} />
                                            <SortableHeader column="amount" sort={sort} onSort={setSort} align="right" />
                                            <th className="py-2.5 px-5 border-b border-border">
                                                <span className="sr-only">Actions</span>
                                            </th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {visible.map((t) => {
                                            const img = extractImageAttachment(t);
                                            return (
                                                <tr key={t.id} className="transition-colors duration-150 hover:bg-bg/70">
                                                    <td className="py-3 px-5 border-b border-border-row text-muted whitespace-nowrap font-mono text-xs tabular-nums">
                                                        {displayDate(t)}
                                                    </td>
                                                    <td className="py-3 px-3 border-b border-border-row font-medium">
                                                        <div className="flex items-center gap-2.5">
                                                            {img && (
                                                                <button
                                                                    type="button"
                                                                    aria-label={`Open photo for ${t.description}`}
                                                                    onClick={() => openLightboxForTransaction(t)}
                                                                    className="w-8 h-8 rounded-[6px] border border-border overflow-hidden p-0 bg-bg cursor-pointer shrink-0"
                                                                >
                                                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                                                    <img
                                                                        src={`/api/evidence/${img.id}`}
                                                                        alt={t.description}
                                                                        className="w-full h-full object-cover"
                                                                        loading="lazy"
                                                                    />
                                                                </button>
                                                            )}
                                                            <span>{t.description}</span>
                                                        </div>
                                                    </td>
                                                    <td className="py-3 px-3 border-b border-border-row">
                                                        <span className="inline-block px-2.5 py-0.5 rounded-[6px] border border-border bg-bg text-xs text-ink-2">
                                                            {CATEGORY_LABELS[t.category]}
                                                        </span>
                                                    </td>
                                                    <td className="py-3 px-3 border-b border-border-row text-xs text-muted">
                                                        {t.direction === "income" ? "Money In" : "Money Out"}
                                                    </td>
                                                    <td
                                                        className={`py-3 px-3 border-b border-border-row text-right font-mono font-medium whitespace-nowrap tabular-nums ${
                                                            t.direction === "income" ? "text-inflow" : "text-ink"
                                                        }`}
                                                    >
                                                        {formatVNDSigned(Number(t.amount), t.direction)}
                                                    </td>
                                                    <td className="py-2 pr-5 pl-3 border-b border-border-row whitespace-nowrap text-right">
                                                        <button
                                                            type="button"
                                                            aria-label="View attachment"
                                                            onClick={() =>
                                                                img
                                                                    ? openLightboxForTransaction(t)
                                                                    : setViewingEvidenceFor(t)
                                                            }
                                                            className="w-8 h-8 rounded-[6px] text-muted border-0 bg-transparent cursor-pointer inline-flex items-center justify-center transition-colors duration-150 hover:bg-bg hover:text-ink"
                                                        >
                                                            <AppIcon name={img ? "image-multiple-outline" : "eye-outline"} size={16} />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            aria-label="Edit entry"
                                                            onClick={() => setEditing(t)}
                                                            disabled={Boolean(pendingChange)}
                                                            className="w-8 h-8 rounded-[6px] text-muted border-0 bg-transparent cursor-pointer inline-flex items-center justify-center transition-colors duration-150 hover:bg-bg hover:text-ink"
                                                        >
                                                            <AppIcon name="pencil-outline" size={16} />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            aria-label="Delete entry"
                                                            onClick={() => handleDelete(t)}
                                                            disabled={deletingIds.has(t.id) || Boolean(pendingChange)}
                                                            className="w-8 h-8 rounded-[6px] text-muted border-0 bg-transparent cursor-pointer inline-flex items-center justify-center transition-colors duration-150 hover:bg-danger-bg hover:text-danger disabled:opacity-50 disabled:cursor-not-allowed"
                                                        >
                                                            <AppIcon name="trash-can-outline" size={16} />
                                                        </button>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>

                            {/* Mobile grouped list */}
                            <div className="lg:hidden flex flex-col gap-2">
                                {groups.map(([group, groupItems]) => {
                                    const total = groupItems.reduce((a, t) => a + signedAmount(t), 0);
                                    return (
                                        <div key={group} className="flex flex-col gap-1.5">
                                            <div className="flex justify-between text-[11px] text-muted px-0.5 pt-2">
                                                <span className="font-medium uppercase tracking-[0.06em]">{group}</span>
                                                <span className="font-mono tabular-nums">
                                                    {formatVND(total)}
                                                </span>
                                            </div>
                                            <div className="bg-surface border border-border rounded-[16px] overflow-hidden">
                                                {groupItems.map((t, i) => {
                                                    const img = extractImageAttachment(t);
                                                    return (
                                                        <div
                                                            key={t.id}
                                                            className={`flex items-stretch ${i > 0 ? "border-t border-border-row" : ""}`}
                                                        >
                                                            <button
                                                                type="button"
                                                                onClick={() => setRevealedId(revealedId === t.id ? null : t.id)}
                                                                className="flex-1 flex items-center gap-3 px-3.5 py-2.5 bg-surface border-0 text-left cursor-pointer transition-colors duration-150 active:bg-bg"
                                                            >
                                                                {img && (
                                                                    // eslint-disable-next-line @next/next/no-img-element
                                                                    <img
                                                                        src={`/api/evidence/${img.id}`}
                                                                        alt={t.description}
                                                                        className="w-9 h-9 rounded-[6px] border border-border object-cover shrink-0"
                                                                        loading="lazy"
                                                                    />
                                                                )}
                                                                <div className="flex-1 min-w-0 flex flex-col">
                                                                    <span className="font-medium text-sm truncate">{t.description}</span>
                                                                    <span className="text-xs text-muted tabular-nums">
                                                                        {CATEGORY_LABELS[t.category]} · {t.occurredDate} · {t.occurredTime}
                                                                    </span>
                                                                </div>
                                                                <span
                                                                    className={`font-mono text-[13px] font-medium tabular-nums ${
                                                                        t.direction === "income" ? "text-inflow" : "text-ink"
                                                                    }`}
                                                                >
                                                                    {formatVNDSigned(Number(t.amount), t.direction)}
                                                                </span>
                                                            </button>
                                                            {revealedId === t.id && (
                                                                <>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() =>
                                                                            img
                                                                                ? openLightboxForTransaction(t)
                                                                                : setViewingEvidenceFor(t)
                                                                        }
                                                                        className="text-xs font-medium w-15 border-0 border-l border-border bg-bg text-ink cursor-pointer"
                                                                    >
                                                                        View
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => setEditing(t)}
                                                                        disabled={Boolean(pendingChange)}
                                                                        className="text-xs font-medium w-15 border-0 border-l border-border bg-bg text-ink cursor-pointer"
                                                                    >
                                                                        Edit
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleDelete(t)}
                                                                        disabled={deletingIds.has(t.id) || Boolean(pendingChange)}
                                                                        className="text-xs font-medium w-17 border-0 bg-danger text-white cursor-pointer disabled:opacity-50"
                                                                    >
                                                                        {deletingIds.has(t.id) ? "…" : "Delete"}
                                                                    </button>
                                                                </>
                                                            )}
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </>
                    )}
                </>
            )}

            {flowTab !== "pending" && nextCursor && !loading && (
                <div className="flex justify-center">
                    <button
                        type="button"
                        onClick={() => void loadMore()}
                        disabled={loadingMore}
                        className="min-h-11 rounded-[6px] border border-border-input bg-surface px-5 text-sm font-medium text-ink hover:bg-bg disabled:opacity-50 cursor-pointer"
                    >
                        {loadingMore ? "Loading…" : "Load older entries"}
                    </button>
                </div>
            )}

            {lastDeleted && (
                <div
                    role="status"
                    className="fixed left-4 right-4 bottom-[calc(68px+env(safe-area-inset-bottom))] lg:static lg:self-center lg:left-auto lg:right-auto lg:bottom-auto flex items-center justify-between gap-4 bg-ink text-white rounded-[10px] pl-4 pr-1.5 py-1.5 text-sm z-20"
                >
                    <span>Deleted &ldquo;{lastDeleted.tx.description}&rdquo;</span>
                    <button
                        type="button"
                        onClick={handleUndo}
                        disabled={undoing || Boolean(pendingChange)}
                        className="font-medium bg-signal text-on-signal border-0 rounded-[6px] px-3.5 min-h-8 cursor-pointer transition-colors duration-150 hover:bg-signal-hover disabled:opacity-60"
                    >
                        {undoing ? "…" : "Undo"}
                    </button>
                </div>
            )}

            {viewingDay && (
                <CalendarDayModal
                    date={viewingDay}
                    transactions={visible.filter((item) => item.occurredDate === viewingDay)}
                    onClose={() => setViewingDay(null)}
                    onSelect={(transaction) => {
                        setViewingDay(null);
                        setViewingTransaction(transaction);
                    }}
                />
            )}

            {viewingTransaction && (
                <TransactionDetailsModal
                    transaction={viewingTransaction}
                    onClose={() => setViewingTransaction(null)}
                    onEdit={() => {
                        setEditing(viewingTransaction);
                        setViewingTransaction(null);
                    }}
                    onViewEvidence={() => {
                        const target = viewingTransaction;
                        setViewingTransaction(null);
                        if (extractImageAttachment(target)) {
                            openLightboxForTransaction(target);
                        } else {
                            setViewingEvidenceFor(target);
                        }
                    }}
                />
            )}

            {editing && (
                <TransactionFormModal
                    title="Edit entry"
                    submitLabel="Review changes"
                    savingLabel="Preparing…"
                    initial={editing}
                    onCancel={() => setEditing(null)}
                    onSave={handleEditSave}
                />
            )}

            {adding && (
                <TransactionFormModal
                    title="Add entry"
                    submitLabel="Save entry"
                    savingLabel="Saving…"
                    initial={{
                        amount: "",
                        direction: "expense",
                        description: "",
                        category: "food_drink",
                        occurredDate: appLocalISODate(new Date()),
                        occurredTime: appLocalTime(new Date()),
                    }}
                    maxDate={appLocalISODate(new Date())}
                    onCancel={() => setAdding(false)}
                    onSave={handleCreate}
                />
            )}

            {pendingChange && (
                <TransactionChangePreview
                    pending={pendingChange}
                    busy={changeRequestPending}
                    error={error}
                    onCancel={handleCancelChange}
                    onConfirm={handleConfirmChange}
                />
            )}

            {pinDialog && (
                <SalaryPinDialog
                    mode={pinDialog}
                    onClose={() => setPinDialog(null)}
                    onDone={() => {
                        if (pinDialog !== "change") setCategoryFilter("salary");
                        setPinDialog(null);
                    }}
                />
            )}
            {viewingEvidenceFor && (
                <EvidenceModal transaction={viewingEvidenceFor} onClose={() => setViewingEvidenceFor(null)} />
            )}

            {lightboxState && (
                <FlashbackLightbox
                    items={lightboxState.items}
                    activeIndex={lightboxState.index}
                    onChangeIndex={(index) => setLightboxState((prev) => (prev ? { ...prev, index } : null))}
                    onClose={() => setLightboxState(null)}
                />
            )}
        </main>
    );
}
