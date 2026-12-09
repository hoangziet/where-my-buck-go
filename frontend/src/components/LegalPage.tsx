import Link from "next/link";
import type { ReactNode } from "react";
import { AppIcon } from "@/components/AppIcon";
import { LogoMark } from "@/components/Logo";

export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
    return (
        <main className="min-h-screen bg-bg text-ink">
            <header className="border-b border-border bg-surface">
                <div className="mx-auto flex max-w-[900px] items-center justify-between px-6 py-4">
                    <Link href="/" className="flex items-center gap-2.5 text-ink no-underline">
                        <LogoMark size={30} />
                        <span className="text-[16px] font-medium tracking-tight">Where My Buck Go</span>
                    </Link>
                    <Link href="/" className="inline-flex items-center gap-1.5 text-sm text-muted no-underline transition-colors hover:text-ink">
                        <AppIcon name="arrow-left" size={14} /> Home
                    </Link>
                </div>
            </header>
            <article className="mx-auto max-w-[900px] px-6 pb-20 pt-10">
                <div className="rounded-[16px] border border-border bg-surface p-6 sm:p-10">
                    <h1 className="m-0 text-3xl sm:text-4xl font-normal tracking-tight">{title}</h1>
                    <p className="mt-2.5 text-xs uppercase tracking-[0.06em] text-muted">Last updated December 7, 2026</p>
                    <div className="mt-8 flex flex-col gap-7 text-[15px] leading-7 text-ink-2 [&_h2]:mb-2 [&_h2]:mt-0 [&_h2]:text-lg [&_h2]:font-medium [&_p]:m-0 [&_ul]:my-0 [&_ul]:pl-6">
                        {children}
                    </div>
                </div>
            </article>
        </main>
    );
}
