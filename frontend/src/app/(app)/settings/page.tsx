"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AppIcon } from "@/components/AppIcon";
import * as api from "@/lib/api";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";

export default function SettingsPage() {
    const router = useRouter();
    const { username, logout, invalidate, salaryModeEnabled, setSalaryModeEnabled } = useAuth();
    const [currentPassword, setCurrentPassword] = useState("");
    const [newPassword, setNewPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);
    const [telegram, setTelegram] = useState<api.TelegramConnectionDto | null>(null);
    const [botToken, setBotToken] = useState("");
    const [pairingCode, setPairingCode] = useState<string | null>(null);
    const [telegramError, setTelegramError] = useState<string | null>(null);
    const [telegramBusy, setTelegramBusy] = useState(false);
    const [salaryBusy, setSalaryBusy] = useState(false);
    const [salaryError, setSalaryError] = useState<string | null>(null);

    async function handleSalaryModeChange(enabled: boolean) {
        setSalaryBusy(true);
        setSalaryError(null);
        try {
            await setSalaryModeEnabled(enabled);
        } catch (err) {
            setSalaryError(err instanceof ApiError ? err.message : "Could not update salary privacy settings.");
        } finally {
            setSalaryBusy(false);
        }
    }

    useEffect(() => {
        api.getTelegramConnection().then(setTelegram).catch((err: unknown) => {
            setTelegramError(err instanceof ApiError ? err.message : "Could not load Telegram settings.");
        });
    }, []);

    async function handleTelegramConnect(e: React.FormEvent) {
        e.preventDefault();
        setTelegramBusy(true);
        setTelegramError(null);
        setPairingCode(null);
        try {
            const result = await api.connectTelegramBot(botToken.trim());
            setTelegram({ connected: true, botUsername: result.botUsername, paired: false });
            setPairingCode(result.pairingCode);
            setBotToken("");
        } catch (err) {
            setTelegramError(err instanceof ApiError ? err.message : "Could not connect this Telegram bot.");
        } finally {
            setTelegramBusy(false);
        }
    }

    async function handleTelegramDisconnect() {
        setTelegramBusy(true);
        setTelegramError(null);
        try {
            await api.disconnectTelegramBot();
            setTelegram({ connected: false, botUsername: null, paired: false });
            setPairingCode(null);
        } catch (err) {
            setTelegramError(err instanceof ApiError ? err.message : "Could not disconnect Telegram.");
        } finally {
            setTelegramBusy(false);
        }
    }

    async function handlePairingRefresh() {
        setTelegramBusy(true);
        setTelegramError(null);
        try {
            const result = await api.refreshTelegramPairingCode();
            setPairingCode(result.pairingCode);
        } catch (err) {
            setTelegramError(err instanceof ApiError ? err.message : "Could not create a pairing code.");
        } finally {
            setTelegramBusy(false);
        }
    }

    async function handleSubmit(e: React.FormEvent) {
        e.preventDefault();
        setError(null);
        if (newPassword !== confirmPassword) {
            setError("New password and confirmation do not match.");
            return;
        }
        setSubmitting(true);
        try {
            await api.changePassword(currentPassword, newPassword);
            invalidate();
            router.push("/login");
        } catch (err) {
            setError(err instanceof ApiError ? err.message : "Something went wrong");
        } finally {
            setSubmitting(false);
        }
    }

    async function handleLogout() {
        await logout();
        router.push("/login");
    }

    return (
        <main className="flex-1 flex flex-col gap-6 px-4 pb-24 pt-6 lg:px-10 lg:pt-8 lg:pb-12 max-w-[960px] w-full mx-auto">
            <div className="flex flex-wrap items-end justify-between gap-4">
                <div className="flex flex-col gap-1">
                    <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-muted">Account &amp; privacy</span>
                    <h1 className="m-0 text-[28px] lg:text-[32px] font-normal tracking-tight">Settings</h1>
                    <span className="text-sm text-muted">Signed in as <strong className="font-medium text-ink">{username}</strong></span>
                </div>
                <button
                    type="button"
                    onClick={handleLogout}
                    className="inline-flex items-center gap-2 rounded-[6px] border border-border-input bg-surface px-3.5 min-h-10 text-sm font-medium text-ink cursor-pointer transition-colors hover:bg-surface-wash"
                >
                    <AppIcon name="logout" size={16} />
                    <span>Sign out</span>
                </button>
            </div>

            <section className="bg-surface border border-border rounded-[16px] p-6 flex flex-col gap-4 max-w-[560px]">
                <div className="flex items-start gap-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-[6px] border border-border bg-bg text-ink">
                        <AppIcon name="shield-check-outline" size={18} />
                    </span>
                    <div>
                        <h2 className="m-0 text-base font-medium">Salary privacy</h2>
                        <p className="mt-1 mb-0 text-sm text-muted leading-relaxed">
                            Keep salary entries hidden across Overview, Activity, and Ask until you explicitly turn Salary Mode on.
                        </p>
                    </div>
                </div>
                <label className="flex items-center justify-between gap-4 rounded-[10px] border border-border bg-bg px-4 py-3 cursor-pointer">
                    <span className="text-sm font-medium">Enable salary mode</span>
                    <input
                        type="checkbox"
                        role="switch"
                        aria-label="Enable salary mode"
                        checked={salaryModeEnabled}
                        disabled={salaryBusy}
                        onChange={(event) => void handleSalaryModeChange(event.target.checked)}
                        className="size-5 accent-ink cursor-pointer"
                    />
                </label>
                {salaryError && <p role="alert" className="m-0 text-sm text-danger">{salaryError}</p>}
            </section>

            <section className="bg-surface border border-border rounded-[16px] p-6 flex flex-col gap-4 max-w-[560px]">
                <div className="flex items-start gap-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-[6px] border border-border bg-bg text-ink">
                        <AppIcon name="telegram" size={18} />
                    </span>
                    <div>
                        <h2 className="m-0 text-base font-medium">Telegram bot</h2>
                        <p className="mt-1 mb-0 text-sm text-muted leading-relaxed">
                            Pair a private BotFather bot to log notes, receipts, and moment photos from Telegram. Your bot token is encrypted at rest.
                        </p>
                    </div>
                </div>
                {telegram?.connected ? (
                    <div className="flex flex-col gap-3">
                        <div className="rounded-[10px] border border-border bg-bg px-4 py-3 flex items-center justify-between gap-3 text-sm">
                            <span>Bot <strong className="font-medium">@{telegram.botUsername}</strong></span>
                            <span className="rounded-[6px] bg-surface border border-border px-2.5 py-0.5 text-xs font-medium text-ink">
                                {telegram.paired ? "Paired" : "Awaiting code"}
                            </span>
                        </div>
                        {pairingCode && (
                            <div className="rounded-[10px] border border-border bg-bg p-4 flex flex-col gap-2">
                                <p className="m-0 text-sm">
                                    Open{" "}
                                    <a className="text-ink font-medium underline underline-offset-2" href={`https://t.me/${telegram.botUsername}`} target="_blank" rel="noreferrer">
                                        @{telegram.botUsername}
                                    </a>{" "}
                                    and send this command within 15 minutes:
                                </p>
                                <code className="rounded-[6px] border border-border bg-surface px-3 py-2 font-mono text-sm select-all">
                                    /connect {pairingCode}
                                </code>
                                <p className="m-0 text-xs text-muted">One-time pairing code. Expires after 15 minutes.</p>
                            </div>
                        )}
                        <div className="flex flex-wrap gap-2">
                            {!telegram.paired && (
                                <button
                                    type="button"
                                    disabled={telegramBusy}
                                    onClick={handlePairingRefresh}
                                    className="border border-border-input bg-surface hover:bg-bg rounded-[6px] px-4 min-h-10 text-sm font-medium cursor-pointer transition-colors disabled:opacity-60"
                                >
                                    Generate new code
                                </button>
                            )}
                            <button
                                type="button"
                                disabled={telegramBusy}
                                onClick={handleTelegramDisconnect}
                                className="border border-border-input bg-surface hover:bg-danger-bg hover:text-danger rounded-[6px] px-4 min-h-10 text-sm font-medium cursor-pointer transition-colors disabled:opacity-60"
                            >
                                Disconnect bot
                            </button>
                        </div>
                    </div>
                ) : (
                    <form onSubmit={handleTelegramConnect} className="flex flex-col gap-3">
                        <label htmlFor="telegram-token" className="text-xs font-medium uppercase tracking-[0.04em] text-muted">
                            Bot token
                        </label>
                        <input
                            id="telegram-token"
                            type="password"
                            autoComplete="off"
                            required
                            value={botToken}
                            onChange={(e) => setBotToken(e.target.value)}
                            placeholder="123456:ABC…"
                            className="text-sm border border-border-input rounded-[10px] px-3.5 min-h-11 bg-surface text-ink outline-none focus:border-ink"
                        />
                        <button
                            type="submit"
                            disabled={telegramBusy}
                            className="self-start font-medium text-sm bg-signal text-on-signal border-0 rounded-[6px] px-4 min-h-11 cursor-pointer transition-colors hover:bg-signal-hover disabled:opacity-60"
                        >
                            {telegramBusy ? "Connecting…" : "Connect Telegram bot"}
                        </button>
                    </form>
                )}
                {telegramError && <p role="alert" className="m-0 text-sm text-danger">{telegramError}</p>}
            </section>

            <form
                onSubmit={handleSubmit}
                className="bg-surface border border-border rounded-[16px] p-6 flex flex-col gap-4 max-w-[560px]"
            >
                <div className="flex items-start gap-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-[6px] border border-border bg-bg text-ink">
                        <AppIcon name="lock-outline" size={18} />
                    </span>
                    <div>
                        <h2 className="m-0 text-base font-medium">Change password</h2>
                        <p className="mt-1 mb-0 text-sm text-muted">
                            Updating your password signs out active sessions across devices.
                        </p>
                    </div>
                </div>
                <div className="flex flex-col gap-1.5">
                    <label htmlFor="current-password" className="text-xs font-medium uppercase tracking-[0.04em] text-muted">
                        Current password
                    </label>
                    <input
                        id="current-password"
                        type="password"
                        autoComplete="current-password"
                        required
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        className="text-sm border border-border-input rounded-[10px] px-3.5 min-h-11 bg-surface text-ink outline-none transition-colors duration-150 focus:border-ink"
                    />
                </div>
                <div className="flex flex-col gap-1.5">
                    <label htmlFor="new-password" className="text-xs font-medium uppercase tracking-[0.04em] text-muted">
                        New password
                    </label>
                    <input
                        id="new-password"
                        type="password"
                        autoComplete="new-password"
                        required
                        minLength={12}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        className="text-sm border border-border-input rounded-[10px] px-3.5 min-h-11 bg-surface text-ink outline-none transition-colors duration-150 focus:border-ink"
                    />
                    <span className="text-xs text-muted">Minimum 12 characters.</span>
                </div>
                <div className="flex flex-col gap-1.5">
                    <label htmlFor="confirm-password" className="text-xs font-medium uppercase tracking-[0.04em] text-muted">
                        Confirm new password
                    </label>
                    <input
                        id="confirm-password"
                        type="password"
                        autoComplete="new-password"
                        required
                        minLength={12}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        className="text-sm border border-border-input rounded-[10px] px-3.5 min-h-11 bg-surface text-ink outline-none transition-colors duration-150 focus:border-ink"
                    />
                </div>
                {error && <p role="alert" className="m-0 text-sm text-danger">{error}</p>}
                <button
                    type="submit"
                    disabled={submitting}
                    className="self-start font-medium text-sm bg-signal text-on-signal border-0 rounded-[6px] px-4 min-h-11 cursor-pointer transition-colors duration-150 hover:bg-signal-hover disabled:opacity-60"
                >
                    {submitting ? "Updating…" : "Update password"}
                </button>
            </form>
        </main>
    );
}
