import { AppIcon } from "@/components/AppIcon";
import type { IconName } from "@/components/icons";
import { CATEGORY_LABELS, type Category } from "@/lib/api";

export const CATEGORY_ICONS: Record<Category, IconName> = {
    food_drink: "silverware-fork-knife",
    transport: "bus",
    bills: "flash-outline",
    shopping: "shopping-outline",
    entertainment: "movie-open-outline",
    housing: "home-outline",
    income: "hand-coin-outline",
    salary: "briefcase-outline",
    other: "tag-outline",
};

export function CategoryIcon({ category, className = "" }: { category: Category; className?: string }) {
    return (
        <span
            role="img"
            aria-label={CATEGORY_LABELS[category]}
            title={CATEGORY_LABELS[category]}
            className={`w-9 h-9 rounded-[6px] border border-border bg-bg flex items-center justify-center text-ink-2 shrink-0 ${className}`}
        >
            <AppIcon name={CATEGORY_ICONS[category] ?? "tag"} size={18} />
        </span>
    );
}
