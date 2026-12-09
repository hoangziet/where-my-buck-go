"use client";

import { useState } from "react";
import type { Category } from "@/lib/api";
import { CATEGORY_LABELS } from "@/lib/api";
import { useEscapeKey } from "@/lib/use-escape-key";
import { useAuth } from "@/lib/auth-context";

export type TransactionFormValues = {
    amount: string;
    direction: "income" | "expense";
    description: string;
    category: Category;
    occurredDate: string;
    occurredTime: string;
};

export function TransactionFormModal({
    title,
    submitLabel,
    savingLabel,
    initial,
    maxDate,
    onCancel,
    onSave,
}: {
    title: string;
    submitLabel: string;
    savingLabel: string;
    initial: TransactionFormValues;
    maxDate?: string;
    onCancel: () => void;
    onSave: (values: TransactionFormValues) => Promise<void>;
}) {
    const { salaryUnlocked } = useAuth();
    const [description, setDescription] = useState(initial.description);
    const [amount, setAmount] = useState(initial.amount);
    const [direction, setDirection] = useState<"income" | "expense">(initial.direction);
    const [category, setCategory] = useState<Category>(initial.category);
    const [occurredDate, setOccurredDate] = useState(initial.occurredDate);
    const [occurredTime, setOccurredTime] = useState(initial.occurredTime);
    const [saving, setSaving] = useState(false);
    const [formError, setFormError] = useState<string | null>(null);
    useEscapeKey(onCancel);

    async function handleSubmit(e: React.FormEvent) {
        e.preventDefault();
        setSaving(true);
        setFormError(null);
        try {
            await onSave({ amount, direction, description, category, occurredDate, occurredTime });
        } catch (err) {
            setFormError(err instanceof Error ? err.message : "Something went wrong");
        } finally {
            setSaving(false);
        }
    }

    return (
        <div className="fixed inset-0 bg-ink/45 z-30 flex items-center justify-center px-4" onClick={onCancel}>
            <form
                onSubmit={handleSubmit}
                onClick={(e) => e.stopPropagation()}
                className="bg-surface border border-border rounded-[16px] p-5 flex flex-col gap-3.5 w-full max-w-[420px]"
            >
                <h2 className="m-0 text-base font-medium">{title}</h2>
                <label className="flex flex-col gap-1 text-xs font-medium uppercase tracking-[0.04em] text-muted">
                    Description
                    <input
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        required
                        className="text-sm font-normal normal-case tracking-normal text-ink border border-border-input rounded-[10px] px-3.5 min-h-11 bg-surface outline-none transition-colors duration-150 focus:border-ink"
                    />
                </label>
                <div className="grid grid-cols-2 gap-3">
                    <label className="flex flex-col gap-1 text-xs font-medium uppercase tracking-[0.04em] text-muted">
                        Amount (VND)
                        <input
                            type="number"
                            min="1"
                            step="1"
                            value={amount}
                            onChange={(e) => setAmount(e.target.value)}
                            required
                            className="text-sm font-mono font-normal normal-case tracking-normal text-ink border border-border-input rounded-[10px] px-3.5 min-h-11 bg-surface outline-none transition-colors duration-150 focus:border-ink tabular-nums"
                        />
                    </label>
                    <label className="flex flex-col gap-1 text-xs font-medium uppercase tracking-[0.04em] text-muted">
                        Flow
                        <select
                            value={direction}
                            onChange={(e) => setDirection(e.target.value as "income" | "expense")}
                            className="text-sm font-normal normal-case tracking-normal text-ink border border-border-input rounded-[10px] px-3 min-h-11 bg-surface outline-none transition-colors duration-150 focus:border-ink"
                        >
                            <option value="expense">Money Out (−)</option>
                            <option value="income">Money In (+)</option>
                        </select>
                    </label>
                </div>
                <label className="flex flex-col gap-1 text-xs font-medium uppercase tracking-[0.04em] text-muted">
                    Category
                    <select
                        value={category}
                        onChange={(e) => {
                            const next = e.target.value as Category;
                            setCategory(next);
                            // Salary is always money in; don't let the form submit something the server rejects.
                            if (next === "salary") setDirection("income");
                        }}
                        className="text-sm font-normal normal-case tracking-normal text-ink border border-border-input rounded-[10px] px-3.5 min-h-11 bg-surface outline-none transition-colors duration-150 focus:border-ink"
                    >
                        {Object.entries(CATEGORY_LABELS).filter(([value]) => value !== "salary" || salaryUnlocked).map(([value, label]) => (
                            <option key={value} value={value}>
                                {label}
                            </option>
                        ))}
                    </select>
                </label>
                <div className="grid grid-cols-2 gap-3">
                    <label className="flex flex-col gap-1 text-xs font-medium uppercase tracking-[0.04em] text-muted">
                        Date
                        <input
                            type="date"
                            value={occurredDate}
                            max={maxDate}
                            onChange={(e) => setOccurredDate(e.target.value)}
                            required
                            className="text-sm font-normal normal-case tracking-normal text-ink border border-border-input rounded-[10px] px-3.5 min-h-11 bg-surface outline-none transition-colors duration-150 focus:border-ink tabular-nums"
                        />
                    </label>
                    <label className="flex flex-col gap-1 text-xs font-medium uppercase tracking-[0.04em] text-muted">
                        Time
                        <input
                            type="time"
                            value={occurredTime}
                            onChange={(e) => setOccurredTime(e.target.value)}
                            required
                            className="text-sm font-normal normal-case tracking-normal text-ink border border-border-input rounded-[10px] px-3.5 min-h-11 bg-surface outline-none transition-colors duration-150 focus:border-ink tabular-nums"
                        />
                    </label>
                </div>
                {formError && <p role="alert" className="m-0 text-sm text-danger">{formError}</p>}
                <div className="flex justify-end gap-2 pt-1">
                    <button
                        type="button"
                        onClick={onCancel}
                        disabled={saving}
                        className="font-medium text-sm bg-surface text-ink border border-border-input rounded-[6px] px-3.5 min-h-10 cursor-pointer transition-colors duration-150 hover:bg-bg disabled:opacity-50"
                    >
                        Cancel
                    </button>
                    <button
                        type="submit"
                        disabled={saving}
                        className="font-medium text-sm bg-signal text-on-signal border-0 rounded-[6px] px-4 min-h-10 cursor-pointer transition-colors duration-150 hover:bg-signal-hover disabled:opacity-50"
                    >
                        {saving ? savingLabel : submitLabel}
                    </button>
                </div>
            </form>
        </div>
    );
}
