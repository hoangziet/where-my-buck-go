import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Every app icon comes from one set: Material Design Icons (https://icon-sets.iconify.design/mdi/).
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const mdi = JSON.parse(fs.readFileSync(path.join(root, "node_modules/@iconify-json/mdi/icons.json"), "utf8"));

const ICON_NAMES = [
    "arrow-down",
    "arrow-left",
    "arrow-right",
    "arrow-right-bottom",
    "arrow-top-right",
    "arrow-up",
    "bookmark",
    "bookmark-outline",
    "briefcase-outline",
    "bus",
    "calendar-blank",
    "calendar-blank-outline",
    "camera-outline",
    "chat",
    "chat-outline",
    "check",
    "chevron-down",
    "chevron-left",
    "chevron-right",
    "chevron-up",
    "clock-outline",
    "close",
    "cog",
    "cog-outline",
    "creation-outline",
    "database-outline",
    "dock-left",
    "dots-horizontal",
    "download",
    "eye-outline",
    "fire",
    "flash-outline",
    "format-list-bulleted",
    "format-list-bulleted-square",
    "hand-coin-outline",
    "history",
    "home-outline",
    "image-multiple",
    "image-multiple-outline",
    "image-outline",
    "lock-open-variant-outline",
    "lock-outline",
    "logout",
    "magnify",
    "menu",
    "message-text",
    "message-text-outline",
    "minus",
    "movie-open-outline",
    "paperclip",
    "pencil-outline",
    "plus",
    "receipt-text-outline",
    "refresh",
    "shield-check-outline",
    "shopping-outline",
    "silverware-fork-knife",
    "swap-vertical",
    "tag-outline",
    "telegram",
    "trash-can-outline",
    "trending-down",
    "trending-up",
    "tune-variant",
    "undo",
    "view-grid",
    "view-grid-outline",
];

const entries = [];
for (const name of ICON_NAMES) {
    const icon = mdi.icons[name];
    if (!icon) {
        throw new Error(`Missing Material Design icon in @iconify-json/mdi: ${name}`);
    }
    entries.push(`    ${JSON.stringify(name)}: {\n        body: ${JSON.stringify(icon.body)},\n        width: ${icon.width ?? mdi.width ?? 24},\n        height: ${icon.height ?? mdi.height ?? 24},\n    }`);
}

const out = `// Generated from @iconify-json/mdi (Material Design Icons, https://icon-sets.iconify.design/mdi/).
// Add a name to ICON_NAMES in scripts/generate-icons.mjs and run \`node scripts/generate-icons.mjs\`.

export const ICONS = {
${entries.join(",\n")},
} as const;

export type IconName = keyof typeof ICONS;
`;

fs.writeFileSync(path.join(root, "src/components/icons.ts"), out);
console.log(`Generated ${ICON_NAMES.length} offline Material Design icons into src/components/icons.ts`);
