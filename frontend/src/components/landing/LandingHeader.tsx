"use client";

import { useEffect, useRef, useState } from "react";
import { AppIcon } from "@/components/AppIcon";
import { LogoMark } from "@/components/Logo";
import { LandingActions } from "@/components/landing/LandingActions";

const links = [
    { href: "#features", label: "Features" },
    { href: "#how", label: "How it works" },
    { href: "#answers", label: "Answers" },
];

export function LandingHeader() {
    const [menuOpen, setMenuOpen] = useState(false);
    const menuButtonRef = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        if (!menuOpen) return;

        function handleKeyDown(event: KeyboardEvent) {
            if (event.key === "Escape") {
                setMenuOpen(false);
                menuButtonRef.current?.focus();
            }
        }

        document.addEventListener("keydown", handleKeyDown);
        return () => document.removeEventListener("keydown", handleKeyDown);
    }, [menuOpen]);

    function closeMenu() {
        setMenuOpen(false);
    }

    return (
        <header className="sticky top-0 z-30 border-b border-border bg-bg/95 backdrop-blur-md">
            <div className="relative mx-auto flex max-w-[1200px] items-center justify-between gap-4 px-5 py-3.5 sm:px-8">
                <a href="#top" onClick={closeMenu} className="flex items-center gap-2.5 text-ink no-underline">
                    <LogoMark size={30} />
                    <span className="text-[16px] font-medium tracking-tight">Where My Buck Go</span>
                </a>

                <button
                    ref={menuButtonRef}
                    type="button"
                    className="flex size-10 cursor-pointer items-center justify-center rounded-[6px] border border-border-input bg-surface text-ink md:hidden"
                    aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
                    aria-expanded={menuOpen}
                    aria-controls="landing-mobile-navigation"
                    onClick={() => setMenuOpen((open) => !open)}
                >
                    <AppIcon name={menuOpen ? "close" : "menu"} size={20} />
                </button>

                <nav aria-label="Main" className="hidden items-center gap-x-7 text-sm md:flex">
                    {links.map((link) => (
                        <a key={link.href} href={link.href} className="text-muted no-underline transition-colors duration-150 hover:text-ink">
                            {link.label}
                        </a>
                    ))}
                    <LandingActions placement="nav" />
                </nav>

                <nav
                    id="landing-mobile-navigation"
                    aria-label="Main mobile"
                    className={`${menuOpen ? "flex" : "hidden"} absolute inset-x-0 top-full flex-col gap-1 border-b border-border bg-surface px-5 py-4 md:hidden`}
                >
                    {links.map((link) => (
                        <a
                            key={link.href}
                            href={link.href}
                            onClick={closeMenu}
                            className="rounded-[6px] px-3 py-2.5 text-sm text-ink-2 no-underline hover:bg-bg"
                        >
                            {link.label}
                        </a>
                    ))}
                    <div className="flex flex-wrap items-center gap-3 px-3 pt-2">
                        <LandingActions placement="nav" onNavigate={closeMenu} />
                    </div>
                </nav>
            </div>
        </header>
    );
}
