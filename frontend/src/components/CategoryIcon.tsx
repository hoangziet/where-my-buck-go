import { AppIcon } from "@/components/AppIcon";
import type { PhosphorIconName } from "@/components/ph-icons";
import { CATEGORY_LABELS, type Category } from "@/lib/api";

const CATEGORY_ICONS: Record<Category, PhosphorIconName> = {
    food_drink: "fork-knife",
    transport: "bus",
    bills: "lightning",
    shopping: "shopping-bag",
    entertainment: "film-slate",
    housing: "house",
    income: "hand-coins",
    salary: "briefcase",
    other: "tag",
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
