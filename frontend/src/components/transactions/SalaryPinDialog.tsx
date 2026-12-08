"use client";

import { useState } from "react";
import { AppIcon } from "@/components/AppIcon";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { useEscapeKey } from "@/lib/use-escape-key";

export type SalaryPinMode = "create" | "unlock" | "change";

const COPY: Record<SalaryPinMode, { title: string; body: string; submit: string }> = {
    create: {
        title: "Create a salary PIN",
        body: "Salary entries stay hidden until you enter this PIN. Pick 6 digits you'll remember. We only keep a hash of it.",
        submit: "Save PIN and unlock",
    },
    unlock: {
        title: "Unlock salary",
        body: "Enter your 6-digit salary PIN. Salary entries stay visible while you're on this page and lock again when you leave it.",
        submit: "Unlock",
    },
    change: {
        title: "Change salary PIN",
        body: "Enter your current PIN, then the new one. Salary entries lock again after the change.",
        submit: "Change PIN",
    },
};

const PIN_PATTERN = /^\d{6}$/;

function PinField({ label, value, onChange, autoFocus = false }: {
    label: string;
    value: string;
    onChange: (value: string) => void;
    autoFocus?: boolean;
}) {
    return (
        <label className="flex flex-col gap-1.5 text-xs font-medium text-muted">
            {label}
            <input
                type="password"
                inputMode="numeric"
                autoComplete="off"
                pattern="\d{6}"
                autoFocus={autoFocus}
                value={value}
                onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 6))}
                className="font-mono text-lg tracking-[0.5em] text-ink bg-bg border border-border-input rounded-[10px] px-3.5 min-h-11 outline-none focus:border-ink"
            />
        </label>
    );
}

export function SalaryPinDialog({ mode, onClose, onDone }: {
    mode: SalaryPinMode;
    onClose: () => void;
    onDone: () => void;
}) {
    const { setSalaryPin, unlockSalary } = useAuth();
    const [currentPin, setCurrentPin] = useState("");
    const [pin, setPin] = useState("");
    const [confirmPin, setConfirmPin] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    useEscapeKey(onClose);
    const copy = COPY[mode];

    async function handleSubmit(e: React.FormEvent) {
        e.preventDefault();
        setError(null);
        if (!PIN_PATTERN.test(pin) || (mode === "change" && !PIN_PATTERN.test(currentPin))) {
            setError("A PIN is exactly 6 digits.");
            return;
        }
        if (mode !== "unlock" && pin !== confirmPin) {
            setError("The two new PINs don't match.");
            return;
        }
        setBusy(true);
        try {
            if (mode === "create") {
                await setSalaryPin(pin);
                await unlockSalary(pin);
            } else if (mode === "change") {
                await setSalaryPin(pin, currentPin);
            } else {
                await unlockSalary(pin);
            }
            onDone();
        } catch (err) {
            setError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
            setPin("");
            setConfirmPin("");
            setCurrentPin("");
        } finally {
            setBusy(false);
        }
    }

    return (
        <div className="fixed inset-0 bg-ink/45 z-30 flex items-center justify-center px-4" onClick={onClose}>
            <form
                role="dialog"
                aria-modal="true"
                aria-labelledby="salary-pin-title"
                onClick={(e) => e.stopPropagation()}
                onSubmit={handleSubmit}
                className="bg-surface border border-border rounded-[16px] p-5 flex flex-col gap-4 w-full max-w-[400px]"
            >
                <div className="flex items-center justify-between">
                    <h2 id="salary-pin-title" className="m-0 flex items-center gap-2 text-base font-medium">
                        <AppIcon name="lock-outline" size={18} />
                        {copy.title}
                    </h2>
                    <button
                        type="button"
                        aria-label="Close"
                        onClick={onClose}
                        className="w-8 h-8 rounded-[6px] text-muted border-0 bg-transparent cursor-pointer flex items-center justify-center transition-colors duration-150 hover:bg-bg hover:text-ink"
                    >
                        <AppIcon name="close" size={16} />
                    </button>
                </div>
                <p className="m-0 text-sm text-muted leading-relaxed">{copy.body}</p>
                {mode === "change" && (
                    <PinField label="Current PIN" value={currentPin} onChange={setCurrentPin} autoFocus />
                )}
                <PinField
                    label={mode === "unlock" ? "PIN" : "New PIN"}
                    value={pin}
                    onChange={setPin}
                    autoFocus={mode !== "change"}
                />
                {mode !== "unlock" && <PinField label="Repeat new PIN" value={confirmPin} onChange={setConfirmPin} />}
                {error && <p role="alert" className="m-0 text-sm text-danger">{error}</p>}
                <button
                    type="submit"
                    disabled={busy}
                    className="bg-signal text-on-signal border-0 rounded-[6px] px-4 min-h-10 text-sm font-medium cursor-pointer transition-colors duration-150 hover:bg-signal-hover disabled:opacity-60"
                >
                    {busy ? "Checking…" : copy.submit}
                </button>
            </form>
        </div>
    );
}
