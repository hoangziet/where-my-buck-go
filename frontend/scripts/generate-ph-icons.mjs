import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const phPath = path.join(root, "node_modules/@iconify-json/ph/icons.json");
const ph = JSON.parse(fs.readFileSync(phPath, "utf8"));

const ICON_NAMES = [
    "arrow-counter-clockwise",
    "arrow-down",
    "arrow-elbow-down-right",
    "arrow-left",
    "arrow-right",
    "arrow-up",
    "arrow-up-right",
    "arrows-clockwise",
    "arrows-down-up",
    "bookmark-simple",
    "bookmark-simple-fill",
    "briefcase",
    "bus",
    "calendar-blank",
    "calendar-blank-fill",
    "camera",
    "caret-down",
    "caret-left",
    "caret-right",
    "caret-up",
    "chat-circle",
    "chat-circle-fill",
    "chat-teardrop-text",
    "chat-teardrop-text-fill",
    "check",
    "clock-counter-clockwise",
    "database",
    "dots-three",
    "download-simple",
    "eye",
    "film-slate",
    "fire",
    "fork-knife",
    "gear-six",
    "gear-six-fill",
    "hand-coins",
    "house",
    "image",
    "images",
    "images-fill",
    "lightning",
    "list",
    "list-dashes",
    "list-dashes-fill",
    "lock-simple",
    "magnifying-glass",
    "minus",
    "paperclip",
    "pencil-simple",
    "plus",
    "receipt",
    "shield-check",
    "shopping-bag",
    "sidebar-simple",
    "sign-out",
    "sliders-horizontal",
    "sparkle",
    "squares-four",
    "squares-four-fill",
    "tag",
    "telegram-logo",
    "trash",
    "trend-down",
    "trend-up",
    "x",
];

const entries = [];
for (const name of ICON_NAMES) {
    const icon = ph.icons[name];
    if (!icon) {
        throw new Error(`Missing Phosphor icon in @iconify-json/ph: ${name}`);
    }
    entries.push(`    ${JSON.stringify(name)}: {\n        body: ${JSON.stringify(icon.body)},\n        width: ${icon.width ?? ph.width ?? 256},\n        height: ${icon.height ?? ph.height ?? 256},\n    }`);
}

const out = `// Generated from @iconify-json/ph (iconify.design Phosphor icon set).
// Run \`node scripts/generate-ph-icons.mjs\` to add icons from the single Phosphor family.

export const PH_ICONS = {
${entries.join(",\n")},
} as const;

export type PhosphorIconName = keyof typeof PH_ICONS;
`;

fs.writeFileSync(path.join(root, "src/components/ph-icons.ts"), out);
console.log(`Generated ${ICON_NAMES.length} offline Phosphor icons into src/components/ph-icons.ts`);
