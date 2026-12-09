"use client";

import { Icon } from "@iconify/react";
import { ICONS, type IconName } from "./icons";

export type { IconName };

export function AppIcon({
    name,
    size = 18,
    className,
    "aria-hidden": ariaHidden = true,
}: {
    name: IconName;
    size?: number;
    className?: string;
    "aria-hidden"?: boolean;
}) {
    return (
        <Icon
            icon={ICONS[name]}
            width={size}
            height={size}
            className={className}
            aria-hidden={ariaHidden}
        />
    );
}
