"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AppIcon } from "@/components/AppIcon";
import { chartBuckets, type DashboardPeriod } from "@/components/dashboard/period";
import {
    FlashbackLightbox,
    extractImageAttachment,
    type FlashbackItem,
} from "@/components/transactions/FlashbackLightbox";
import * as api from "@/lib/api";
import type { Category, DashboardSummary, PinDto, TransactionDto } from "@/lib/api";
import { CATEGORY_LABELS } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { formatNumber, formatVND } from "@/lib/format";

const CATEGORY_SHADES: Record<Category, string> = {
    housing: "#0C0A08",
    food_drink: "#242220",
    bills: "#3D3B38",
    shopping: "#575450",
    transport: "#706D69",
    entertainment: "#8C8984",
    income: "#15803D",
    salary: "#166534",
    other: "#B5B2AC",
};

function deltaLabel(current: number, previous: number, period: DashboardPeriod): { text: string; tone: "good" | "warn" | "neutral"; isPositiveChange?: boolean } {
    const noun = period === "week" ? "prior week" : "prior month";
    if (previous === 0 && current === 0) {
        return { text: `No change vs. ${noun}`, tone: "neutral" };
    }
    if (previous === 0) {
        return { text: `New vs. ${noun}`, tone: "neutral" };
    }
    const pct = Math.round(((current - previous) / previous) * 100);
    if (pct === 0) {
        return { text: `Flat vs. ${noun}`, tone: "neutral" };
    }
    const arrow = pct > 0 ? "↑" : "↓";
    return {
        text: `${arrow} ${Math.abs(pct)}% vs. ${noun}`,
        tone: pct > 0 ? "warn" : "good",
        isPositiveChange: pct > 0,
    };
}

export default function DashboardPage() {
    const { username, salaryModeEnabled } = useAuth();
    const [period, setPeriod] = useState<DashboardPeriod>("month");
    const [summary, setSummary] = useState<DashboardSummary | null>(null);
    const [activeTooltip, setActiveTooltip] = useState<string | null>(null);
    const [transactions, setTransactions] = useState<TransactionDto[]>([]);
    const [pins, setPins] = useState<PinDto[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

    useEffect(() => {
        let cancelled = false;
        Promise.all([api.dashboardSummary(period), api.listTransactions(), api.listPins()])
            .then(([report, tx, pinned]) => {
                if (cancelled) return;
                setSummary(report);
                setTransactions(tx.items);
                setPins(pinned.items);
            })
            .catch((err) => {
                if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load overview");
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [period, salaryModeEnabled]);

    function changePeriod(value: DashboardPeriod) {
        if (value === period) return;
        setLoading(true);
        setError(null);
        setSummary(null);
        setActiveTooltip(null);
        setPeriod(value);
    }

    async function handleUnpin(id: string) {
        try {
            await api.deletePin(id);
            setPins((prev) => prev.filter((p) => p.id !== id));
        } catch {
            /* non-critical convenience action */
        }
    }

    const income = Number(summary?.totals.income ?? 0);
    const expense = Number(summary?.totals.expense ?? 0);
    const netCashflow = income - expense;
    const prevIncome = Number(summary?.previousTotals?.income ?? 0);
    const prevExpense = Number(summary?.previousTotals?.expense ?? 0);
    const balance = Number(summary?.balance.income ?? 0) - Number(summary?.balance.expense ?? 0);
    const daysElapsed = summary?.daysElapsed ?? 1;
    const dailyBurn = Number(summary?.dailyBurn ?? (daysElapsed > 0 ? Math.round(expense / daysElapsed) : 0));
    const spentRatioPct = income > 0 ? Math.min(100, Math.round((expense / income) * 100)) : expense > 0 ? 100 : 0;

    const incomeDelta = deltaLabel(income, prevIncome, period);
    const expenseDelta = deltaLabel(expense, prevExpense, period);

    const buckets = useMemo(() => (summary ? chartBuckets(summary, period) : []), [summary, period]);
    const maxBucket = useMemo(
        () => Math.max(1, ...buckets.flatMap((bucket) => [bucket.income, bucket.expense])),
        [buckets],
    );

    const recent = useMemo(
        () =>
            transactions
                .filter((tx) => summary && tx.occurredDate >= summary.start && tx.occurredDate <= summary.end)
                .slice(0, 6),
        [transactions, summary],
    );

    const categorySpend = useMemo(() => {
        const entries = Object.entries(summary?.categories ?? {}) as [Category, string][];
        return entries
            .map(([category, amount]) => ({ category, amount: Number(amount) }))
            .filter((c) => c.amount > 0)
            .sort((a, b) => b.amount - a.amount);
    }, [summary]);
    const maxCategory = Math.max(1, ...categorySpend.map((c) => c.amount));
    const totalCategorySpend = categorySpend.reduce((a, c) => a + c.amount, 0);

    const momentItems: FlashbackItem[] = useMemo(() => {
        const source = summary?.recentMoments ?? transactions;
        const list: FlashbackItem[] = [];
        for (const tx of source) {
            const img = extractImageAttachment(tx);
            if (img && img.imageKind === "moment") {
                list.push({ transaction: tx, evidenceId: img.id, imageKind: "moment" });
            }
            if (list.length >= 4) break;
        }
        return list;
    }, [summary?.recentMoments, transactions]);

    return (
        <main className="flex-1 flex flex-col gap-6 px-4 pb-12 pt-6 lg:px-10 lg:pt-8 lg:pb-14 max-w-[1280px] w-full mx-auto">
            {error && <p role="alert" className="m-0 text-sm text-danger">{error}</p>}

            <div className="flex flex-wrap items-end justify-between gap-4">
                <div className="flex flex-col gap-1">
                    <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-muted">
                        Cashflow cockpit · {username}
                    </span>
                    <h1 className="m-0 text-[28px] lg:text-[32px] font-normal tracking-tight">Overview</h1>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                    <PeriodFilter period={period} onChange={changePeriod} />
                    <Link
                        href="/chat"
                        className="inline-flex items-center gap-1.5 rounded-[6px] bg-signal px-3.5 min-h-10 text-sm font-medium text-ink no-underline transition-colors hover:bg-signal-hover"
                    >
                        <AppIcon name="plus" size={15} />
                        <span>Quick log</span>
                    </Link>
                </div>
            </div>

            {/* Verdict Row: Net Cashflow, Money In, Money Out, Daily Burn & Balance */}
            <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
                <div className="bg-ink text-[#F4F2F0] border border-ink rounded-[16px] p-5 flex flex-col justify-between gap-3">
                    <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#A8A6A3]">
                            Net cashflow ({period === "week" ? "this week" : "this month"})
                        </span>
                        <span className="size-2 rounded-full bg-signal" />
                    </div>
                    <span
                        className={`font-mono text-[26px] lg:text-[28px] font-medium tracking-tight tabular-nums ${
                            loading ? "text-white" : netCashflow > 0 ? "text-signal" : netCashflow < 0 ? "text-[#FCA5A5]" : "text-white"
                        }`}
                    >
                        {loading ? "…" : netCashflow > 0 ? `+${formatVND(netCashflow)}` : formatVND(netCashflow)}
                    </span>
                    <div className="flex flex-col gap-1.5">
                        <div className="h-1.5 bg-white/12 rounded-full overflow-hidden">
                            <div
                                className="h-full bg-signal transition-all duration-300"
                                style={{ width: `${loading ? 0 : Math.max(0, 100 - spentRatioPct)}%` }}
                            />
                        </div>
                        <span className="text-xs text-[#A8A6A3] tabular-nums">
                            {loading
                                ? "Calculating…"
                                : income > 0
                                  ? `${spentRatioPct}% of Money In spent`
                                  : `Ledger balance: ${formatVND(balance)}`}
                        </span>
                    </div>
                </div>

                <div className="bg-surface border border-border rounded-[16px] p-5 flex flex-col justify-between gap-2">
                    <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-muted">Money In</span>
                        <AppIcon name="trend-up" size={16} className="text-inflow" />
                    </div>
                    <span className="font-mono text-[26px] lg:text-[28px] font-medium tracking-tight text-inflow tabular-nums">
                        {loading ? "…" : `+${formatVND(income)}`}
                    </span>
                    <span
                        className={`text-xs tabular-nums ${
                            incomeDelta.isPositiveChange === true
                                ? "text-inflow"
                                : incomeDelta.isPositiveChange === false
                                  ? "text-muted"
                                  : "text-muted"
                        }`}
                    >
                        {loading ? "…" : incomeDelta.text}
                    </span>
                </div>

                <div className="bg-surface border border-border rounded-[16px] p-5 flex flex-col justify-between gap-2">
                    <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-muted">Money Out</span>
                        <AppIcon name="trend-down" size={16} className="text-ink" />
                    </div>
                    <span className="font-mono text-[26px] lg:text-[28px] font-medium tracking-tight text-ink tabular-nums">
                        {loading ? "…" : formatVND(-expense)}
                    </span>
                    <span
                        className={`text-xs tabular-nums ${
                            expenseDelta.tone === "good"
                                ? "text-inflow"
                                : expenseDelta.tone === "warn"
                                  ? "text-danger"
                                  : "text-muted"
                        }`}
                    >
                        {loading ? "…" : expenseDelta.text}
                    </span>
                </div>

                <div className="bg-surface border border-border rounded-[16px] p-5 flex flex-col justify-between gap-2">
                    <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-muted">Daily burn</span>
                        <AppIcon name="fire" size={16} className="text-muted" />
                    </div>
                    <span className="font-mono text-[26px] lg:text-[28px] font-medium tracking-tight text-ink tabular-nums">
                        {loading ? "…" : formatVND(dailyBurn)}
                    </span>
                    <span className="text-xs text-muted tabular-nums">
                        {loading ? "…" : `Avg/day (${daysElapsed}d) · Balance ${formatVND(balance)}`}
                    </span>
                </div>
            </div>

            {/* Charts Row */}
            <div className="grid gap-4 lg:grid-cols-2">
                <section className="bg-surface border border-border rounded-[16px] p-5 flex flex-col gap-4">
                    <div className="flex justify-between items-start gap-3">
                        <div className="flex flex-col gap-0.5">
                            <h2 className="m-0 text-base font-medium">Money In vs. Money Out</h2>
                            <span className="text-xs text-muted">
                                {period === "week" ? "Daily totals this week" : "Weekly totals this month"}
                            </span>
                        </div>
                        <div className="flex gap-3.5 text-xs text-muted">
                            <Legend color="var(--color-signal)" border label="In" />
                            <Legend color="var(--color-ink)" label="Out" />
                        </div>
                    </div>
                    <div className="flex flex-col gap-2">
                        <div
                            className="h-[200px] grid gap-2.5 items-end border-b border-border"
                            style={{
                                gridTemplateColumns: `repeat(${buckets.length || 1}, minmax(0, 1fr))`,
                                backgroundImage: "linear-gradient(var(--color-border-row) 1px, transparent 1px)",
                                backgroundSize: "100% 50px",
                            }}
                        >
                            {buckets.map((bucket) => (
                                <div key={bucket.key} className="flex gap-1 items-end justify-center h-full">
                                    <ChartBar
                                        label={`${bucket.description} · In: +${formatNumber(bucket.income)} ₫`}
                                        amount={bucket.income}
                                        max={maxBucket}
                                        color="bg-signal border border-ink/20"
                                        active={activeTooltip === `${bucket.key}-income`}
                                        onToggle={() =>
                                            setActiveTooltip(activeTooltip === `${bucket.key}-income` ? null : `${bucket.key}-income`)
                                        }
                                    />
                                    <ChartBar
                                        label={`${bucket.description} · Out: −${formatNumber(bucket.expense)} ₫`}
                                        amount={bucket.expense}
                                        max={maxBucket}
                                        color="bg-ink"
                                        active={activeTooltip === `${bucket.key}-expense`}
                                        onToggle={() =>
                                            setActiveTooltip(activeTooltip === `${bucket.key}-expense` ? null : `${bucket.key}-expense`)
                                        }
                                    />
                                </div>
                            ))}
                        </div>
                        <div
                            className="grid gap-2.5 text-xs text-muted text-center tabular-nums"
                            style={{ gridTemplateColumns: `repeat(${buckets.length || 1}, minmax(0, 1fr))` }}
                        >
                            {buckets.map((bucket) => (
                                <span key={bucket.key}>{bucket.label}</span>
                            ))}
                        </div>
                    </div>
                </section>

                <section className="bg-surface border border-border rounded-[16px] p-5 flex flex-col gap-4">
                    <div className="flex items-center justify-between gap-3">
                        <div className="flex flex-col gap-0.5">
                            <h2 className="m-0 text-base font-medium">Spending by category</h2>
                            <span className="text-xs text-muted">
                                Tap any category to inspect matching entries
                            </span>
                        </div>
                        {totalCategorySpend > 0 && (
                            <span className="font-mono text-xs text-muted tabular-nums">
                                {formatVND(totalCategorySpend)}
                            </span>
                        )}
                    </div>
                    {categorySpend.length === 0 && !loading && (
                        <span className="text-sm text-muted py-6">
                            No spending recorded {period === "week" ? "this week" : "this month"}.
                        </span>
                    )}
                    <div className="flex flex-col gap-3">
                        {categorySpend.map((c) => {
                            const share = totalCategorySpend > 0 ? Math.round((c.amount / totalCategorySpend) * 100) : 0;
                            return (
                                <Link
                                    key={c.category}
                                    href={`/transactions?category=${c.category}`}
                                    className="group flex flex-col gap-1.5 no-underline text-ink"
                                >
                                    <div className="flex items-center justify-between text-sm">
                                        <span className="font-normal group-hover:underline underline-offset-2">
                                            {CATEGORY_LABELS[c.category]}
                                        </span>
                                        <span className="font-mono text-xs text-ink-2 tabular-nums">
                                            {formatVND(c.amount)} <span className="text-muted">({share}%)</span>
                                        </span>
                                    </div>
                                    <div className="h-2 w-full rounded-full bg-bg overflow-hidden">
                                        <div
                                            className="h-full rounded-full transition-all duration-200"
                                            style={{
                                                width: `${Math.max(3, (c.amount / maxCategory) * 100)}%`,
                                                background: CATEGORY_SHADES[c.category],
                                            }}
                                        />
                                    </div>
                                </Link>
                            );
                        })}
                    </div>
                </section>
            </div>

            {/* Pinned Ranges */}
            {pins.length > 0 && (
                <section className="flex flex-col gap-3">
                    <h2 className="m-0 text-sm font-medium uppercase tracking-[0.06em] text-muted">Pinned ranges</h2>
                    <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                        {pins.map((pin) => (
                            <PinCard key={pin.id} pin={pin} onUnpin={() => void handleUnpin(pin.id)} />
                        ))}
                    </div>
                </section>
            )}

            {/* Recent Moments Flashback Strip */}
            {momentItems.length > 0 && (
                <section className="bg-surface border border-border rounded-[16px] p-5 flex flex-col gap-4">
                    <div className="flex items-center justify-between gap-3">
                        <div className="flex flex-col gap-0.5">
                            <h2 className="m-0 text-base font-medium">Recent moments</h2>
                            <span className="text-xs text-muted">Memories behind your spending</span>
                        </div>
                        <Link
                            href="/transactions?view=moments"
                            className="inline-flex items-center gap-1 text-xs font-medium text-ink no-underline hover:underline underline-offset-2"
                        >
                            <span>View all moments</span>
                            <AppIcon name="arrow-right" size={13} />
                        </Link>
                    </div>
                    <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
                        {momentItems.map((item, idx) => {
                            const isIncome = item.transaction.direction === "income";
                            return (
                                <button
                                    key={item.transaction.id}
                                    type="button"
                                    onClick={() => setLightboxIndex(idx)}
                                    className="group flex flex-col overflow-hidden rounded-[12px] border border-border bg-bg p-0 text-left cursor-pointer transition-colors hover:border-ink"
                                >
                                    <div className="h-32 w-full overflow-hidden border-b border-border bg-surface">
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img
                                            src={`/api/evidence/${item.evidenceId}`}
                                            alt={item.transaction.description}
                                            className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                                            loading="lazy"
                                        />
                                    </div>
                                    <div className="p-2.5 flex flex-col gap-0.5 w-full">
                                        <span className="text-xs font-medium text-ink truncate">
                                            {item.transaction.description}
                                        </span>
                                        <div className="flex items-center justify-between gap-1 text-[11px] tabular-nums">
                                            <span className="text-muted">{item.transaction.occurredDate}</span>
                                            <span className={`font-mono font-medium ${isIncome ? "text-inflow" : "text-ink"}`}>
                                                {isIncome
                                                    ? `+${formatNumber(Number(item.transaction.amount))}`
                                                    : `−${formatNumber(Number(item.transaction.amount))}`}{" "}
                                                ₫
                                            </span>
                                        </div>
                                    </div>
                                </button>
                            );
                        })}
                    </div>
                </section>
            )}

            {/* Recent Activity */}
            <section className="bg-surface border border-border rounded-[16px] p-5 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-3 pb-2">
                    <h2 className="m-0 text-base font-medium">Recent activity</h2>
                    <Link
                        href="/transactions"
                        className="inline-flex items-center gap-1 text-xs font-medium text-ink no-underline hover:underline underline-offset-2"
                    >
                        <span>All activity</span>
                        <AppIcon name="arrow-right" size={13} />
                    </Link>
                </div>
                {recent.length === 0 && !loading && (
                    <span className="text-sm text-muted py-3">No entries in this period yet.</span>
                )}
                {recent.map((t) => {
                    const img = extractImageAttachment(t);
                    return (
                        <div
                            key={t.id}
                            className="flex items-center gap-3 py-2.5 px-2 -mx-2 rounded-[8px] border-t border-border-row first:border-t-0 transition-colors duration-150 hover:bg-bg"
                        >
                            {img ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                    src={`/api/evidence/${img.id}`}
                                    alt={t.description}
                                    className="w-9 h-9 rounded-[6px] border border-border object-cover shrink-0"
                                    loading="lazy"
                                />
                            ) : (
                                <span className="w-9 h-9 rounded-[6px] border border-border bg-bg flex items-center justify-center text-xs font-medium text-muted shrink-0">
                                    {t.description.slice(0, 2).toUpperCase()}
                                </span>
                            )}
                            <div className="flex-1 min-w-0 flex flex-col">
                                <span className="text-sm font-medium truncate">{t.description}</span>
                                <span className="text-xs text-muted tabular-nums">
                                    {CATEGORY_LABELS[t.category]} · {t.occurredDate} · {t.occurredTime}
                                </span>
                            </div>
                            <span
                                className={`font-mono text-sm font-medium tabular-nums ${
                                    t.direction === "income" ? "text-inflow" : "text-ink"
                                }`}
                            >
                                {t.direction === "income" ? `+${formatVND(Number(t.amount))}` : formatVND(-Number(t.amount))}
                            </span>
                        </div>
                    );
                })}
            </section>

            {lightboxIndex !== null && momentItems[lightboxIndex] && (
                <FlashbackLightbox
                    items={momentItems}
                    activeIndex={lightboxIndex}
                    onChangeIndex={setLightboxIndex}
                    onClose={() => setLightboxIndex(null)}
                />
            )}
        </main>
    );
}

function PeriodFilter({ period, onChange }: { period: DashboardPeriod; onChange: (period: DashboardPeriod) => void }) {
    return (
        <div role="group" aria-label="Overview period" className="inline-flex w-fit gap-1 rounded-[6px] border border-border-input bg-surface p-0.5">
            {(["week", "month"] as const).map((option) => (
                <button
                    key={option}
                    type="button"
                    aria-pressed={period === option}
                    onClick={() => onChange(option)}
                    className={`rounded-[4px] px-3.5 min-h-9 text-xs font-medium cursor-pointer border-0 transition-colors ${
                        period === option ? "bg-ink text-white" : "bg-transparent text-muted hover:text-ink"
                    }`}
                >
                    This {option}
                </button>
            ))}
        </div>
    );
}

function ChartBar({
    label,
    amount,
    max,
    color,
    active,
    onToggle,
}: {
    label: string;
    amount: number;
    max: number;
    color: string;
    active: boolean;
    onToggle: () => void;
}) {
    const height = amount > 0 ? Math.max(4, Math.round((amount / max) * 186)) : 0;
    return (
        <div className="flex h-full w-[42%] max-w-[22px] items-end">
            <div className="group relative w-full" style={{ height: `${height}px` }}>
                {amount > 0 && (
                    <>
                        <button
                            type="button"
                            aria-label={label}
                            onClick={onToggle}
                            className={`block h-full w-full rounded-t-[3px] ${color} cursor-pointer hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink`}
                        />
                        <span
                            className={`pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 -translate-x-1/2 whitespace-nowrap rounded-[6px] bg-ink px-2.5 py-1 text-xs text-white tabular-nums ${
                                active ? "block" : "hidden group-hover:block group-focus-within:block"
                            }`}
                        >
                            {label}
                        </span>
                    </>
                )}
            </div>
        </div>
    );
}

function PinCard({ pin, onUnpin }: { pin: PinDto; onUnpin: () => void }) {
    return (
        <div className="bg-surface border border-border rounded-[16px] p-4 flex flex-col gap-2.5">
            <div className="flex justify-between items-start gap-2">
                <span className="text-xs font-medium text-ink flex items-center gap-1.5 truncate">
                    <AppIcon name="bookmark-simple-fill" size={13} className="shrink-0 text-muted" />
                    {pin.title}
                </span>
                <button
                    type="button"
                    aria-label="Unpin"
                    onClick={onUnpin}
                    className="w-7 h-7 shrink-0 rounded-[6px] text-muted border-0 bg-transparent cursor-pointer flex items-center justify-center transition-colors duration-150 hover:bg-bg hover:text-ink"
                >
                    <AppIcon name="x" size={14} />
                </button>
            </div>
            <div className="flex gap-5 tabular-nums">
                <div className="flex flex-col">
                    <span className="text-[11px] text-muted">Money In</span>
                    <span className="font-mono text-sm text-inflow">+{formatNumber(Number(pin.totals.income))} ₫</span>
                </div>
                <div className="flex flex-col">
                    <span className="text-[11px] text-muted">Money Out</span>
                    <span className="font-mono text-sm text-ink">−{formatNumber(Number(pin.totals.expense))} ₫</span>
                </div>
            </div>
            <span className="text-[11px] text-muted tabular-nums">
                {pin.start} → {pin.end}
            </span>
        </div>
    );
}

function Legend({ color, label, border }: { color: string; label: string; border?: boolean }) {
    return (
        <span className="flex items-center gap-1.5">
            <span
                className={`w-2.5 h-2.5 rounded-[3px] ${border ? "border border-ink/25" : ""}`}
                style={{ background: color }}
            />
            {label}
        </span>
    );
}
