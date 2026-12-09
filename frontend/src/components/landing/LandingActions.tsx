"use client";

import Link from "next/link";
import { useAuth } from "@/lib/auth-context";

interface Props {
    placement: "nav" | "hero" | "footer";
    onNavigate?: () => void;
}

export function LandingActions({ placement, onNavigate }: Props) {
    const { username, loading } = useAuth();
    if (loading) return <span aria-hidden="true" className="h-9 w-24 animate-pulse rounded-[6px] bg-border-row" />;

    if (placement === "nav") {
        return username ? (
            <Link
                href="/chat"
                onClick={onNavigate}
                className="rounded-[6px] bg-signal px-4 py-2 text-sm font-medium text-on-signal no-underline transition-colors hover:bg-signal-hover"
            >
                Open app
            </Link>
        ) : (
            <>
                <Link href="/login" onClick={onNavigate} className="text-sm font-medium text-ink no-underline transition-colors hover:text-muted">
                    Sign in
                </Link>
                <Link
                    href="/chat"
                    onClick={onNavigate}
                    className="rounded-[6px] bg-signal px-4 py-2 text-sm font-medium text-on-signal no-underline transition-colors hover:bg-signal-hover"
                >
                    Get started
                </Link>
            </>
        );
    }

    return (
        <Link
            href="/chat"
            className={`inline-flex items-center justify-center rounded-[6px] bg-signal font-medium text-on-signal no-underline transition-colors hover:bg-signal-hover ${
                placement === "hero" ? "px-6 py-3.5 text-[15px]" : "px-7 py-3.5 text-base"
            }`}
        >
            {username ? "Open app" : placement === "footer" ? "Get started" : "Start logging"}
        </Link>
    );
}
