import Link from "next/link";
import { AppIcon, type IconName } from "@/components/AppIcon";
import { LandingHeader } from "@/components/landing/LandingHeader";
import { LandingActions } from "@/components/landing/LandingActions";
import { HeroChatAnimation } from "@/components/landing/HeroChatAnimation";
import { HeroReceiptStream } from "@/components/landing/HeroReceiptStream";
import { ReportPreview } from "@/components/landing/ReportPreview";

const featured = {
    icon: "image-multiple-outline" as IconName,
    title: "Receipts and moment photos",
    body: "Snap a payment slip or dinner with friends, and the photo stays with the entry. Scroll back later to see what the money went on.",
};

const features: { icon: IconName; title: string; body: string }[] = [
    {
        icon: "message-text-outline",
        title: "Log it the way you would say it",
        body: 'Type "coffee 35k" or "received bonus 5m". The app fills in the amount, time, and category.',
    },
    {
        icon: "database-outline",
        title: "Ask about your money",
        body: "Answers come back short. Open the details to see the matching entries and the read-only SQL behind each number.",
    },
    {
        icon: "check",
        title: "One-tap confirmation",
        body: "Each entry waits as a draft until you confirm it. Tap once to save, or edit a field first.",
    },
    {
        icon: "view-grid-outline",
        title: "This month at a glance",
        body: "See money in, money out, your net balance, and how much you spend per day.",
    },
    {
        icon: "history",
        title: "History and CSV export",
        body: "Browse entries as a list, a calendar, or a photo timeline. Undo a mistake, or export any view to CSV.",
    },
];

const steps = [
    { n: "01", title: "Say it or snap it", body: "Send a note, a receipt, or a photo from the web app or Telegram." },
    { n: "02", title: "Confirm in one tap", body: "Check the draft card and tap Confirm if it looks right." },
    { n: "03", title: "Check your totals", body: "Compare money in and out, and look back at what you spent it on." },
];

export default function LandingPage() {
    return (
        <div className="landing-page min-h-screen bg-bg text-ink">
            <LandingHeader />

            <div className="hero-backdrop">
            <HeroReceiptStream />
            <section
                id="top"
                className="relative z-10 mx-auto max-w-[1200px] px-5 sm:px-8 pt-16 pb-20 lg:pt-24 lg:pb-28 grid items-center gap-12 lg:gap-16"
                style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))" }}
            >
                <div className="flex flex-col items-start gap-6">
                    <h1
                        className="m-0 font-normal tracking-tight text-ink"
                        style={{ fontSize: "clamp(40px, 5.2vw, 64px)", lineHeight: 1.02, letterSpacing: "-0.035em" }}
                    >
                        Log your spending in a chat and see where the money goes.
                    </h1>
                    <p className="m-0 text-[17px] leading-relaxed text-muted max-w-[520px]">
                        Type what you spent or earned, or send a photo of the receipt. Confirm the draft with one tap, then ask things like &quot;How much did I spend on food this month?&quot;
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

                <div className="relative">
                    <HeroChatAnimation />
                </div>
            </section>
            </div>

            <section id="features" className="scroll-mt-20 border-y border-border bg-surface">
                <div className="mx-auto max-w-[1200px] px-5 sm:px-8 py-20 lg:py-24 flex flex-col gap-12">
                    <div className="flex flex-col gap-3 max-w-[640px]">
                        <span className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted">Features</span>
                        <h2 className="m-0 text-[36px] sm:text-[42px] font-normal leading-[1.06] tracking-tight">
                            Quick enough to log a coffee while you wait in line.
                        </h2>
                    </div>
                    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                        <div className="flex flex-col overflow-hidden rounded-[16px] border border-border bg-bg md:col-span-2 lg:row-span-2">
                            <div className="relative min-h-[220px] flex-1" aria-hidden="true">
                            <div className="absolute inset-2 grid grid-cols-[1.25fr_1fr] grid-rows-1 gap-2">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src="/landing/moment-pho.webp" alt="" width={720} height={720} loading="lazy"
                                    className="size-full rounded-[10px] object-cover" />
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src="/landing/receipt-coffee.webp" alt="" width={600} height={800} loading="lazy"
                                    className="size-full rounded-[10px] object-cover object-[center_40%]" />
                            </div>
                            </div>
                            <div className="flex shrink-0 flex-col gap-3.5 p-6 pt-4">
                                <span className="flex size-10 items-center justify-center rounded-[6px] border border-border bg-surface text-ink">
                                    <AppIcon name={featured.icon} size={20} />
                                </span>
                                <h3 className="m-0 text-lg font-medium">{featured.title}</h3>
                                <p className="m-0 max-w-[520px] text-sm leading-relaxed text-muted">{featured.body}</p>
                            </div>
                        </div>
                        {features.map(({ icon, title, body }, i) => (
                            <div
                                key={title}
                                className={`flex flex-col gap-3.5 rounded-[16px] border border-border bg-bg p-6 ${
                                    i === features.length - 1 ? "md:col-span-2 lg:col-span-1" : ""
                                }`}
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

            <section aria-labelledby="telegram-title" className="section-aurora text-[#F4F2F0]">
                <div className="mx-auto grid max-w-[1200px] gap-10 px-5 py-20 sm:px-8 lg:grid-cols-[1fr_0.9fr] lg:items-center lg:gap-16 lg:py-24">
                    <div className="flex flex-col items-start gap-5">
                        <span className="inline-flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.08em] text-signal-bright">
                            <AppIcon name="telegram" size={14} /> Personal Telegram bot
                        </span>
                        <h2 id="telegram-title" className="m-0 max-w-[600px] text-[34px] sm:text-[40px] font-normal leading-[1.08] tracking-tight">
                            Log notes and photos straight from Telegram.
                        </h2>
                        <p className="m-0 max-w-[540px] text-base leading-7 text-[#A8A6A3]">
                            Pair your own BotFather bot in Settings, then send messages, receipts, or photos from your phone. Each one waits as a draft until you confirm it.
                        </p>
                        <a href="#start" className="rounded-[6px] bg-signal px-5 py-3 text-sm font-medium text-on-signal no-underline transition-colors hover:bg-signal-hover">
                            Get started
                        </a>
                    </div>
                    <ol className="m-0 grid list-none gap-3 p-0">
                        {[
                            ["01", "Create your bot", "Use Telegram's BotFather to make a bot that only you use."],
                            ["02", "Pair in Settings", "Paste the token once and pair your private chat with a short-lived code."],
                            ["03", "Send notes or photos", "Confirm in Telegram, or open the web app to review the entry next to its photo."],
                        ].map(([number, title, body]) => (
                            <li key={number} className="flex gap-4 rounded-[16px] border border-white/12 bg-obsidian/70 p-5 backdrop-blur">
                                <span className="font-mono text-xs text-signal-bright">{number}</span>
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
                    <h2 className="m-0 text-[36px] sm:text-[42px] font-normal leading-[1.06] tracking-tight">From a note to your ledger in three steps.</h2>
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
                <figure className="m-0 mt-4 mx-auto w-full max-w-[880px]">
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

            <section id="answers" className="section-aurora scroll-mt-20 text-[#F4F2F0]">
                <div className="mx-auto max-w-[1200px] px-5 sm:px-8 py-20 lg:py-24 grid items-center gap-12" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 420px), 1fr))" }}>
                    <div className="flex flex-col gap-4">
                        <span className="text-[11px] font-medium uppercase tracking-[0.08em] text-signal-bright">Questions</span>
                        <h2 className="m-0 text-[36px] sm:text-[42px] font-normal leading-[1.06] tracking-tight">
                            Short answers, with the SQL behind them.
                        </h2>
                        <p className="m-0 text-base leading-7 text-[#A8A6A3]">
                            Ask how much you spent or earned over any period. You get the total first, and you can open the matching entries, the photos, and the read-only SQL query that produced the answer.
                        </p>
                        <p className="m-0 border-l-2 border-signal-bright pl-4 text-sm leading-6 text-[#D3D3D3]">
                            Queries run in a read-only transaction under PostgreSQL row-level security, so a question can only read your own entries and cannot change them.
                        </p>
                    </div>
                    <ReportPreview />
                </div>
            </section>

            <section aria-labelledby="privacy-title" className="border-b border-border bg-surface">
                <div className="mx-auto max-w-[1200px] px-5 py-20 sm:px-8 lg:py-24">
                    <div className="mb-10 max-w-[680px]">
                        <span className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted">Privacy</span>
                        <h2 id="privacy-title" className="mb-0 mt-2.5 text-[34px] sm:text-[40px] font-normal leading-[1.08] tracking-tight">
                            You decide what goes into your ledger.
                        </h2>
                    </div>
                    <div className="grid gap-4 md:grid-cols-3">
                        {[
                            ["No bank credentials", "The app never connects to your bank. It only stores what you type or photograph."],
                            ["Explicit confirmation", "Nothing is added, edited, deleted, or restored until you confirm it."],
                            ["Portable data", "Export your activity to CSV, keep salary entries behind a PIN, or clear your chat history at any time."],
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
                <p className="m-0 text-[11px] font-medium uppercase tracking-[0.12em] text-muted">Get started</p>
                <h2
                    className="m-0 font-normal tracking-tight max-w-[700px]"
                    style={{ fontSize: "clamp(32px, 4.6vw, 48px)", lineHeight: 1.05, letterSpacing: "-0.03em" }}
                >
                    Start with today&apos;s coffee.
                </h2>
                <p className="m-0 text-base text-muted max-w-[480px]">
                    Sign in, type your first expense, and confirm it.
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
