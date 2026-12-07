"use client";

import { Icon } from "@iconify/react";
import { PH_ICONS, type PhosphorIconName } from "./ph-icons";

export type { PhosphorIconName };

export function AppIcon({
    name,
    size = 18,
    className,
    "aria-hidden": ariaHidden = true,
}: {
    name: PhosphorIconName;
    size?: number;
    className?: string;
    "aria-hidden"?: boolean;
}) {
    return (
        <Icon
            icon={PH_ICONS[name]}
            width={size}
            height={size}
            className={className}
            aria-hidden={ariaHidden}
        />
    );
}
