"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AppIcon, type PhosphorIconName } from "./AppIcon";
import { LogoMark } from "./Logo";
import { useAuth } from "@/lib/auth-context";

const navItems: { href: string; label: string; icon: PhosphorIconName; activeIcon: PhosphorIconName }[] = [
    { href: "/chat", label: "Ask", icon: "chat-teardrop-text", activeIcon: "chat-teardrop-text-fill" },
    { href: "/dashboard", label: "Overview", icon: "squares-four", activeIcon: "squares-four-fill" },
    { href: "/transactions", label: "Activity", icon: "list-dashes", activeIcon: "list-dashes-fill" },
];

export function TopNav() {
    const pathname = usePathname();
    const router = useRouter();
    const { username, logout } = useAuth();

    async function handleLogout() {
        await logout();
        router.push("/login");
    }

    return (
        <>
            <header className="sticky top-0 z-30 shrink-0 border-b border-border bg-surface pt-[env(safe-area-inset-top)]">
                <div className="h-14 lg:h-16 px-4 lg:px-7 xl:px-10 flex items-center justify-between gap-3 lg:justify-start lg:gap-8">
                    <Link href="/" className="flex min-w-0 shrink-0 items-center gap-2.5 no-underline text-ink rounded-[6px] transition-opacity duration-150 hover:opacity-80">
                        <LogoMark size={28} />
                        <span className="font-medium text-sm sm:text-[15px] tracking-tight whitespace-nowrap">Where My Buck Go</span>
                    </Link>

                    <nav aria-label="App" className="hidden h-full flex-1 items-center gap-1 lg:flex">
                        {navItems.map((item) => {
                            const active = pathname === item.href;
                            return (
                                <Link
                                    key={item.href}
                                    href={item.href}
                                    aria-current={active ? "page" : undefined}
                                    className={`flex h-9 items-center gap-2 rounded-[6px] px-3 no-underline text-sm transition-colors duration-150 ${
                                        active
                                            ? "bg-signal text-on-signal font-medium"
                                            : "text-muted font-normal hover:bg-bg hover:text-ink"
                                    }`}
                                >
                                    <AppIcon name={active ? item.activeIcon : item.icon} size={17} />
                                    {item.label}
                                </Link>
                            );
                        })}
                    </nav>

                    <div className="flex shrink-0 items-center gap-1.5 lg:gap-2">
                        <span className="hidden lg:flex w-7 h-7 rounded-[6px] border border-border bg-bg text-ink items-center justify-center font-medium text-xs">
                            {(username ?? "?").slice(0, 2).toUpperCase()}
                        </span>
                        <span className="hidden max-w-36 truncate text-sm text-ink-2 lg:inline">{username}</span>
                        <Link
                            href="/settings"
                            aria-label="Settings"
                            aria-current={pathname === "/settings" ? "page" : undefined}
                            className={`w-9 h-9 rounded-[6px] no-underline flex items-center justify-center transition-colors duration-150 hover:bg-bg hover:text-ink ${
                                pathname === "/settings" ? "bg-signal text-on-signal" : "text-muted"
                            }`}
                        >
                            <AppIcon name={pathname === "/settings" ? "gear-six-fill" : "gear-six"} size={17} />
                        </Link>
                        <button
                            type="button"
                            aria-label="Sign out"
                            onClick={handleLogout}
                            className="w-9 h-9 rounded-[6px] text-muted border-0 bg-transparent cursor-pointer flex items-center justify-center transition-colors duration-150 hover:bg-bg hover:text-ink"
                        >
                            <AppIcon name="sign-out" size={17} />
                        </button>
                    </div>
                </div>
            </header>

            <nav
                aria-label="Mobile app"
                className="fixed bottom-0 inset-x-0 z-30 flex items-center justify-around border-t border-border bg-surface/95 backdrop-blur-md px-2 pb-[env(safe-area-inset-bottom)] h-[calc(58px+env(safe-area-inset-bottom))] lg:hidden"
            >
                {[...navItems, { href: "/settings", label: "Settings", icon: "gear-six" as const, activeIcon: "gear-six-fill" as const }].map((item) => {
                    const active = pathname === item.href;
                    return (
                        <Link
                            key={item.href}
                            href={item.href}
                            aria-current={active ? "page" : undefined}
                            className={`flex flex-1 flex-col items-center justify-center gap-0.5 py-1.5 rounded-[6px] no-underline text-[11px] transition-colors duration-150 ${
                                active ? "text-ink font-medium" : "text-muted font-normal"
                            }`}
                        >
                            <span className={`flex items-center justify-center rounded-[6px] px-2.5 py-0.5 ${active ? "bg-signal text-on-signal" : ""}`}>
                                <AppIcon name={active ? item.activeIcon : item.icon} size={19} />
                            </span>
                            <span>{item.label}</span>
                        </Link>
                    );
                })}
            </nav>
        </>
    );
}
