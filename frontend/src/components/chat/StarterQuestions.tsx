"use client";

import { AppIcon } from "@/components/AppIcon";

const STARTER_PROMPTS = [
    { label: "− Money Out", prompt: "Coffee 35k" },
    { label: "+ Money In", prompt: "Received freelance payout 5m" },
    { label: "Summary", prompt: "How is my cashflow this month?" },
    { label: "Top spend", prompt: "Which category cost me the most this month?" },
];

export function StarterQuestions({ onAsk }: { onAsk: (question: string) => void }) {
    return (
        <nav aria-label="Quick prompts" className="flex flex-col gap-2">
            <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-muted">Quick start</span>
            <ul className="m-0 p-0 list-none grid gap-2 sm:grid-cols-2">
                {STARTER_PROMPTS.map(({ label, prompt }) => (
                    <li key={prompt}>
                        <button
                            type="button"
                            onClick={() => onAsk(prompt)}
                            className="w-full h-full flex items-center justify-between gap-3 text-left text-sm text-ink bg-surface border border-border rounded-[10px] px-3.5 min-h-11 py-2.5 cursor-pointer transition-colors duration-150 hover:bg-surface-wash"
                        >
                            <span className="flex flex-col gap-0.5 min-w-0">
                                <span className="text-[10px] font-medium uppercase tracking-[0.06em] text-muted">{label}</span>
                                <span className="truncate">{prompt}</span>
                            </span>
                            <AppIcon name="arrow-elbow-down-right" size={15} className="shrink-0 text-muted" />
                        </button>
                    </li>
                ))}
            </ul>
        </nav>
    );
}
