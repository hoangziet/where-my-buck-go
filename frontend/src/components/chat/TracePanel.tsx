"use client";

import { AppIcon } from "@/components/AppIcon";
import { SqlBlock } from "@/components/chat/SqlBlock";
import { formatVNDSigned } from "@/lib/format";
import type { TraceEntry } from "@/lib/api";

function StepDataPreview({ data }: { data: unknown }) {
    if (!data || typeof data !== "object") return null;
    const obj = data as Record<string, unknown>;

    if (obj.totals && typeof obj.totals === "object") {
        const totals = obj.totals as { income?: string; expense?: string };
        const range = obj.range as { start?: string; end?: string } | undefined;
        const txCount = typeof obj.transactionCount === "number" ? obj.transactionCount : undefined;
        return (
            <div className="mt-2 p-2.5 rounded-[6px] bg-bg border border-border flex flex-wrap items-center gap-2 text-xs">
                <span className="text-[10px] font-medium uppercase tracking-[0.06em] text-muted mr-1">Result</span>
                {range && (
                    <span className="px-2 py-0.5 rounded-[4px] bg-surface border border-border text-[11px] font-mono text-muted">
                        {range.start} → {range.end}
                    </span>
                )}
                {totals.income !== undefined && (
                    <span className="px-2 py-0.5 rounded-[4px] bg-surface border border-border text-[11px] font-mono font-medium text-inflow">
                        {formatVNDSigned(Number(totals.income), "income")}
                    </span>
                )}
                {totals.expense !== undefined && (
                    <span className="px-2 py-0.5 rounded-[4px] bg-surface border border-border text-[11px] font-mono font-medium text-ink">
                        {formatVNDSigned(Number(totals.expense), "expense")}
                    </span>
                )}
                {txCount !== undefined && (
                    <span className="text-[11px] text-muted">
                        ({txCount} {txCount === 1 ? "entry" : "entries"})
                    </span>
                )}
            </div>
        );
    }

    if (obj.rowCount !== undefined) {
        return (
            <div className="mt-2 p-2 rounded-[6px] bg-bg border border-border text-[11px] text-ink-2 font-mono flex items-center gap-2">
                <span className="font-medium text-muted uppercase text-[10px]">Rows:</span>
                <span>{String(obj.rowCount)} returned</span>
            </div>
        );
    }

    if (obj.itemCount !== undefined) {
        return (
            <div className="mt-2 p-2 rounded-[6px] bg-bg border border-border text-[11px] text-ink-2 font-mono flex items-center gap-2">
                <span className="font-medium text-muted uppercase text-[10px]">Parsed:</span>
                <span>{String(obj.itemCount)} item(s)</span>
            </div>
        );
    }

    if (obj.matchCount !== undefined) {
        return (
            <div className="mt-2 p-2 rounded-[6px] bg-bg border border-border text-[11px] text-ink-2 font-mono flex items-center gap-2">
                <span className="font-medium text-muted uppercase text-[10px]">Matched:</span>
                <span>{String(obj.matchCount)} entry(s)</span>
            </div>
        );
    }

    return null;
}

function ParametersTable({ rawParams }: { rawParams: string }) {
    let parsed: unknown;
    try {
        parsed = JSON.parse(rawParams);
    } catch {
        parsed = null;
    }

    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const entries = Object.entries(parsed as Record<string, unknown>);
        if (entries.length === 0) return null;
        return (
            <div className="mt-2 overflow-x-auto rounded-[6px] border border-border bg-surface">
                <table className="w-full text-left text-[11px] font-mono border-collapse">
                    <thead>
                        <tr className="bg-bg text-ink-2 border-b border-border">
                            <th className="px-2.5 py-1.5 font-medium text-muted text-[10px] uppercase tracking-[0.06em]">Parameter</th>
                            <th className="px-2.5 py-1.5 font-medium text-muted text-[10px] uppercase tracking-[0.06em]">Value</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-border-row">
                        {entries.map(([key, val]) => (
                            <tr key={key} className="hover:bg-bg">
                                <td className="px-2.5 py-1.5 text-ink font-medium select-all">{key}</td>
                                <td className="px-2.5 py-1.5 text-ink-2 select-all">{typeof val === "object" ? JSON.stringify(val) : String(val)}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        );
    }

    return (
        <div className="mt-1.5 px-3 py-2 rounded-[6px] bg-bg border border-border text-[11px] font-mono text-ink-2 break-all">
            <span className="font-medium text-muted select-none">PARAMS: </span>
            <span>{rawParams}</span>
        </div>
    );
}

function SqlEntry({ entry }: { entry: TraceEntry }) {
    const executed = entry.inlinedSql ?? entry.sql ?? "";
    const hasTemplate = !!entry.inlinedSql && entry.inlinedSql !== entry.sql;
    return (
        <div className="mt-2 flex flex-col gap-2">
            <SqlBlock sql={executed} tall={entry.primary} />
            {(hasTemplate || entry.parameters) && (
                <details className="group/params">
                    <summary className="cursor-pointer select-none text-[11px] text-muted hover:text-ink">
                        Template &amp; parameters
                    </summary>
                    <div className="mt-2 flex flex-col gap-2">
                        {hasTemplate && entry.sql && <SqlBlock label="SQL Template" sql={entry.sql} muted />}
                        {entry.parameters && <ParametersTable rawParams={entry.parameters} />}
                    </div>
                </details>
            )}
        </div>
    );
}

function TraceRow({ entry }: { entry: TraceEntry }) {
    const isSql = entry.kind === "sql";
    return (
        <div className="px-3.5 py-3">
            <div className="flex items-center gap-2 text-xs font-medium text-ink">
                <AppIcon name={isSql ? "database-outline" : "check"} size={14} />
                <span>{isSql && entry.primary ? "Generated query" : entry.title}</span>
                {isSql && entry.detail && <span className="font-normal text-muted">· {entry.detail}</span>}
            </div>
            {!isSql && entry.detail && <p className="mt-1 mb-0 text-xs text-muted">{entry.detail}</p>}
            {entry.data && <StepDataPreview data={entry.data} />}
            {isSql && <SqlEntry entry={entry} />}
        </div>
    );
}

export function TracePanel({ entries }: { entries: TraceEntry[] }) {
    const main = entries.filter((entry) => entry.kind !== "sql" || entry.primary);
    const supporting = entries.filter((entry) => entry.kind === "sql" && !entry.primary);
    const steps = entries.filter((entry) => entry.kind !== "sql").length;
    const queries = entries.length - steps;
    return (
        <details className="group rounded-[10px] border border-border bg-surface overflow-hidden">
            <summary className="flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium text-ink-2 cursor-pointer select-none hover:bg-bg">
                <AppIcon name="creation-outline" size={14} className="text-ink" />
                <span>Steps &amp; SQL</span>
                <span className="text-muted font-normal tabular-nums">
                    {steps} steps · {queries} {queries === 1 ? "query" : "queries"}
                </span>
            </summary>
            <div className="border-t border-border divide-y divide-border">
                {main.map((entry, index) => (
                    <TraceRow key={`main-${index}`} entry={entry} />
                ))}
                {supporting.length > 0 && (
                    <details className="group/support">
                        <summary className="px-3.5 py-2.5 text-xs text-muted cursor-pointer select-none hover:bg-bg hover:text-ink">
                            {supporting.length} supporting {supporting.length === 1 ? "query" : "queries"}
                            <span className="ml-1">(row-level security, idempotency, history)</span>
                        </summary>
                        <div className="border-t border-border divide-y divide-border bg-bg/40">
                            {supporting.map((entry, index) => (
                                <TraceRow key={`support-${index}`} entry={entry} />
                            ))}
                        </div>
                    </details>
                )}
                <p className="m-0 px-3.5 py-2.5 text-[11px] text-muted bg-bg">
                    System actions and read-only PostgreSQL queries executed for this request.
                </p>
            </div>
        </details>
    );
}
