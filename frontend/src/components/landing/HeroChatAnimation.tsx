import { AppIcon } from "@/components/AppIcon";

/**
 * Looping, CSS-only sketch of the product: a note becomes a draft, the draft is saved,
 * then a question gets a short answer. Timing lives in globals.css (`hero-step-*`).
 */
export function HeroChatAnimation() {
    return (
        <div
            className="hero-chat relative mx-auto w-full max-w-[460px] rounded-[20px] border border-border bg-surface/90 p-4 shadow-[0_24px_60px_-28px_rgb(15_118_110/0.45)] backdrop-blur sm:p-5"
            role="img"
            aria-label="Example chat: a user sends a photo of their phở with 'phở bò 55k', confirms the draft, then asks how much they spent this week and gets a total."
        >
            <div className="mb-4 flex items-center gap-2 border-b border-border pb-3 text-xs text-muted">
                <span className="size-2 rounded-full bg-signal" />
                <span className="font-medium text-ink">Ask</span>
                <span className="ml-auto font-mono tabular-nums">Today</span>
            </div>

            <div className="flex min-h-[440px] flex-col gap-3" aria-hidden="true">
                <div data-step="1" className="hero-step self-end flex max-w-[70%] flex-col items-end gap-1.5">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                        src="/landing/moment-pho.webp"
                        alt=""
                        width={720}
                        height={720}
                        className="h-28 w-36 rounded-[14px] rounded-br-[4px] border border-border object-cover shadow-sm"
                    />
                    <p className="m-0 rounded-[14px] rounded-br-[4px] bg-ink px-3.5 py-2 text-sm text-white">phở bò 55k</p>
                </div>

                <div data-step="2" className="hero-step self-start w-[88%] rounded-[14px] border border-border bg-bg p-3.5">
                    <div className="flex items-center gap-2 text-[10px] font-medium uppercase tracking-[0.06em] text-muted">
                        <span className="rounded-[4px] border border-border bg-surface px-1.5 py-0.5">Money out</span>
                        <span className="rounded-[4px] border border-border bg-surface px-1.5 py-0.5">Moment</span>
                        <span className="rounded-[4px] border border-border bg-surface px-1.5 py-0.5">Food &amp; Drink</span>
                    </div>
                    <div className="mt-2 flex items-baseline justify-between gap-3">
                        <span className="text-sm font-medium text-ink">Phở bò</span>
                        <span className="font-mono text-base font-medium tabular-nums text-ink">−55.000 ₫</span>
                    </div>
                    <div className="mt-3 flex items-center gap-2">
                        <span className="hero-confirm inline-flex items-center gap-1.5 rounded-[6px] bg-signal px-3 py-1.5 text-xs font-medium text-on-signal">
                            <AppIcon name="check" size={13} />
                            <span className="hero-confirm-label">Confirm</span>
                        </span>
                        <span data-step="3" className="hero-step text-xs font-medium text-inflow">Saved to your ledger</span>
                    </div>
                </div>

                <p data-step="4" className="hero-step m-0 self-end rounded-[14px] rounded-br-[4px] bg-ink px-3.5 py-2 text-sm text-white">
                    How much did I spend this week?
                </p>

                <div data-step="5" className="hero-step self-start w-[88%] rounded-[14px] border border-border bg-bg p-3.5 text-sm leading-relaxed text-ink-2">
                    <span className="font-mono font-medium tabular-nums text-ink">1.240.000 ₫</span> across 9 entries. Food &amp; Drink
                    is the largest at <span className="font-mono tabular-nums">520.000 ₫</span>.
                </div>
            </div>
        </div>
    );
}
