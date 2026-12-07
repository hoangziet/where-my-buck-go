import Link from "next/link";
import { AppIcon, type PhosphorIconName } from "@/components/AppIcon";
import { LandingHeader } from "@/components/landing/LandingHeader";
import { LandingActions } from "@/components/landing/LandingActions";
import { ReportPreview } from "@/components/landing/ReportPreview";

const features: { icon: PhosphorIconName; title: string; body: string }[] = [
    {
        icon: "chat-teardrop-text",
        title: "Just say what happened",
        body: "Type “coffee 35k” or “received bonus 5m” naturally. Amounts, timestamps, and categories are prepared in seconds.",
    },
    {
        icon: "images",
        title: "Capture moments, not just receipts",
        body: "Snap dinner with friends, a movie night, or a payment slip. Look back on the memories behind your spending anytime.",
    },
    {
        icon: "database",
        title: "Ask real questions",
        body: "Get concise answers first, drill into details when you want, and inspect the exact read-only SQL behind every figure.",
    },
    {
        icon: "check",
        title: "One-tap confirmation",
        body: "Nothing touches your ledger until you confirm it. Review in a glance, tap once to save, or adjust any detail.",
    },
    {
        icon: "squares-four",
        title: "Cashflow at a glance",
        body: "Track Money In, Money Out, Net balance, and daily burn rate without wrestling spreadsheets.",
    },
    {
        icon: "clock-counter-clockwise",
        title: "Full history & export",
        body: "Browse by list, calendar, or photo timeline. Undo mistakes cleanly and export any view to CSV.",
    },
];

const steps = [
    { n: "01", title: "Say it or snap it", body: "Send a quick note, a photo of the moment, or a receipt from the web app or Telegram." },
    { n: "02", title: "Confirm in one tap", body: "Check the compact card. If everything looks right, confirm immediately." },
    { n: "03", title: "Stay on top of cashflow", body: "See Money In vs. Money Out clearly and revisit the moments worth spending on." },
];

export default function LandingPage() {
    return (
        <div className="landing-page min-h-screen bg-bg text-ink">
            <LandingHeader />

            <section
                id="top"
                className="mx-auto max-w-[1200px] px-5 sm:px-8 pt-16 pb-20 lg:pt-24 lg:pb-28 grid items-center gap-12 lg:gap-16"
                style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))" }}
            >
                <div className="flex flex-col items-start gap-6">
                    <span className="inline-flex items-center gap-2 rounded-[6px] border border-border bg-surface px-3 py-1 text-[11px] font-medium uppercase tracking-[0.06em] text-ink">
                        <span className="size-2 rounded-full bg-signal" /> Personal cashflow &amp; moments
                    </span>
                    <h1
                        className="m-0 font-normal tracking-tight text-ink"
                        style={{ fontSize: "clamp(40px, 5.2vw, 64px)", lineHeight: 1.02, letterSpacing: "-0.035em" }}
                    >
                        Know what came in, what went out, and what it meant.
                    </h1>
                    <p className="m-0 text-[17px] leading-relaxed text-muted max-w-[520px]">
                        Log money in and out the way you talk. Attach a receipt or a photo of the moment, confirm in one tap, and ask clear questions whenever you want the bigger picture.
                    </p>
                    <div className="flex flex-wrap gap-3">
                        <LandingActions placement="hero" />
                        <a
                            href="#how"
                            className="inline-flex items-center gap-2 rounded-[6px] border border-border-input bg-surface px-5 py-3.5 text-[15px] font-medium text-ink no-underline transition-colors duration-150 hover:bg-surface-wash"
                        >
                            How it works <AppIcon name="arrow-right" size={16} />
                        </a>
                    </div>
                    <div className="flex flex-wrap gap-x-6 gap-y-2 border-t border-border pt-5 text-xs uppercase tracking-[0.04em] text-muted">
                        <span>Money In &amp; Out</span>
                        <span>One-tap confirm</span>
                        <span>Inspectable SQL</span>
                    </div>
                </div>

                <figure className="relative m-0">
                    <video
                        controls
                        playsInline
                        preload="metadata"
                        poster="/demo-poster.jpg"
                        aria-label="Product demo showing a quick note, one-tap review, and cashflow answers"
                        className="w-full aspect-video rounded-[16px] border border-border bg-surface"
                    >
                        <source src="/demo.mp4" type="video/mp4" />
                    </video>
                </figure>
            </section>

            <section id="features" className="scroll-mt-20 border-y border-border bg-surface">
                <div className="mx-auto max-w-[1200px] px-5 sm:px-8 py-20 lg:py-24 flex flex-col gap-12">
                    <div className="flex flex-col gap-3 max-w-[640px]">
                        <span className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted">Built for everyday clarity</span>
                        <h2 className="m-0 text-[36px] sm:text-[42px] font-normal leading-[1.06] tracking-tight">
                            Fast enough to use in line. Clear enough to trust all year.
                        </h2>
                    </div>
                    <div
                        className="grid gap-4"
                        style={{ gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))" }}
                    >
                        {features.map(({ icon, title, body }) => (
                            <div
                                key={title}
                                className="rounded-[16px] border border-border bg-bg p-6 flex flex-col gap-3.5"
                            >
                                <span className="flex size-10 items-center justify-center rounded-[6px] border border-border bg-surface text-ink">
                                    <AppIcon name={icon} size={20} />
                                </span>
                                <h3 className="m-0 text-lg font-medium">{title}</h3>
                                <p className="m-0 text-sm leading-relaxed text-muted">{body}</p>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            <section aria-labelledby="telegram-title" className="bg-ink text-[#F4F2F0]">
                <div className="mx-auto grid max-w-[1200px] gap-10 px-5 py-20 sm:px-8 lg:grid-cols-[1fr_0.9fr] lg:items-center lg:gap-16 lg:py-24">
                    <div className="flex flex-col items-start gap-5">
                        <span className="inline-flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.08em] text-signal">
                            <AppIcon name="telegram-logo" size={14} /> Personal Telegram bot
                        </span>
                        <h2 id="telegram-title" className="m-0 max-w-[600px] text-[34px] sm:text-[40px] font-normal leading-[1.08] tracking-tight">
                            Log notes and photos straight from Telegram.
                        </h2>
                        <p className="m-0 max-w-[540px] text-base leading-7 text-[#A8A6A3]">
                            Pair your private BotFather bot in Settings. Send a quick message, receipt, or moment photo on the go — each entry waits as a clean draft until you confirm it.
                        </p>
                        <a href="#start" className="rounded-[6px] bg-signal px-5 py-3 text-sm font-medium text-ink no-underline transition-colors hover:bg-signal-hover">
                            Get started
                        </a>
                    </div>
                    <ol className="m-0 grid list-none gap-3 p-0">
                        {[
                            ["01", "Create your bot", "Create a personal bot with Telegram's BotFather."],
                            ["02", "Pair in Settings", "Paste the token once and pair your private chat with a short-lived code."],
                            ["03", "Send notes or photos", "Confirm on Telegram or review with full photo context on the web."],
                        ].map(([number, title, body]) => (
                            <li key={number} className="flex gap-4 rounded-[16px] border border-white/12 bg-obsidian p-5">
                                <span className="font-mono text-xs text-signal">{number}</span>
                                <div className="flex flex-col gap-1">
                                    <h3 className="m-0 text-base font-medium text-white">{title}</h3>
                                    <p className="m-0 text-sm leading-6 text-[#A8A6A3]">{body}</p>
                                </div>
                            </li>
                        ))}
                    </ol>
                </div>
            </section>

            <section id="how" className="scroll-mt-20 mx-auto max-w-[1200px] px-5 sm:px-8 py-20 lg:py-24 flex flex-col gap-12">
                <div className="flex flex-col gap-3 max-w-[640px]">
                    <span className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted">How it works</span>
                    <h2 className="m-0 text-[36px] sm:text-[42px] font-normal leading-[1.06] tracking-tight">A calm habit in three steps.</h2>
                </div>
                <div className="grid gap-8" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }}>
                    {steps.map((s) => (
                        <div key={s.n} className="flex flex-col gap-2.5 pt-5 border-t border-ink">
                            <span className="font-mono text-xs text-muted">{s.n}</span>
                            <h3 className="m-0 text-lg font-medium">{s.title}</h3>
                            <p className="m-0 text-sm leading-relaxed text-muted">{s.body}</p>
                        </div>
                    ))}
                </div>
            </section>

            <section id="answers" className="scroll-mt-20 bg-ink text-[#F4F2F0]">
                <div className="mx-auto max-w-[1200px] px-5 sm:px-8 py-20 lg:py-24 grid items-center gap-12" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 420px), 1fr))" }}>
                    <div className="flex flex-col gap-4">
                        <span className="text-[11px] font-medium uppercase tracking-[0.08em] text-signal">Transparent answers</span>
                        <h2 className="m-0 text-[36px] sm:text-[42px] font-normal leading-[1.06] tracking-tight">
                            Concise totals first. Verified SQL underneath.
                        </h2>
                        <p className="m-0 text-base leading-7 text-[#A8A6A3]">
                            Ask anything about your cashflow. You get a clean summary right away, an option to drill into matching entries and moments, and full visibility into the read-only SQL executed.
                        </p>
                        <p className="m-0 border-l-2 border-signal pl-4 text-sm leading-6 text-[#D3D3D3]">
                            Isolated at the database row level. Asking a question never alters your ledger.
                        </p>
                    </div>
                    <ReportPreview />
                </div>
            </section>

            <section aria-labelledby="privacy-title" className="border-b border-border bg-surface">
                <div className="mx-auto max-w-[1200px] px-5 py-20 sm:px-8 lg:py-24">
                    <div className="mb-10 max-w-[680px]">
                        <span className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted">Private by design</span>
                        <h2 id="privacy-title" className="mb-0 mt-2.5 text-[34px] sm:text-[40px] font-normal leading-[1.08] tracking-tight">
                            Your ledger stays under your control.
                        </h2>
                    </div>
                    <div className="grid gap-4 md:grid-cols-3">
                        {[
                            ["No bank credentials", "Record only what you choose through quick notes, receipts, and moment photos."],
                            ["Explicit confirmation", "Every entry, edit, delete, and restore waits for your confirmation."],
                            ["Portable data", "Export your activity to CSV anytime, hide salary entries on demand, or clear chat history."],
                        ].map(([title, body]) => (
                            <article key={title} className="rounded-[16px] border border-border bg-bg p-6">
                                <h3 className="m-0 text-base font-medium">{title}</h3>
                                <p className="mb-0 mt-2.5 text-sm leading-relaxed text-muted">{body}</p>
                            </article>
                        ))}
                    </div>
                    <p className="mb-0 mt-5 text-xs text-muted">
                        For data questions or deletion requests, read our <Link href="/privacy" className="text-ink underline underline-offset-2">Privacy Policy</Link>.
                    </p>
                </div>
            </section>

            <section id="start" className="mx-auto max-w-[1200px] px-5 sm:px-8 py-24 flex flex-col items-center gap-5 text-center">
                <p className="m-0 text-[11px] font-medium uppercase tracking-[0.12em] text-muted">Ready when you are</p>
                <h2
                    className="m-0 font-normal tracking-tight max-w-[700px]"
                    style={{ fontSize: "clamp(32px, 4.6vw, 48px)", lineHeight: 1.05, letterSpacing: "-0.03em" }}
                >
                    Clarity for every buck in and out.
                </h2>
                <p className="m-0 text-base text-muted max-w-[480px]">
                    Capture entries in seconds, keep your ledger accurate, and revisit the moments behind your money.
                </p>
                <LandingActions placement="footer" />
            </section>

            <footer className="border-t border-border bg-surface">
                <div className="mx-auto max-w-[1200px] px-5 sm:px-8 py-7 flex flex-wrap justify-between gap-4 text-xs text-muted">
                    <span>© 2026 Where My Buck Go</span>
                    <div className="flex flex-wrap gap-6">
                        <Link href="/privacy" className="text-muted no-underline transition-colors duration-150 hover:text-ink">Privacy</Link>
                        <Link href="/terms" className="text-muted no-underline transition-colors duration-150 hover:text-ink">Terms</Link>
                        <Link href="/contact" className="text-muted no-underline transition-colors duration-150 hover:text-ink">Contact</Link>
                    </div>
                </div>
            </footer>
        </div>
    );
}
