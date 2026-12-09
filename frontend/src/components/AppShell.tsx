import { TopNav } from "./TopNav";

export function AppShell({ children }: { children: React.ReactNode }) {
    return (
        <div className="min-h-dvh flex flex-col pb-[calc(58px+env(safe-area-inset-bottom))] lg:pb-0">
            <TopNav />
            <div className="flex-1 min-w-0 flex flex-col">{children}</div>
        </div>
    );
}
