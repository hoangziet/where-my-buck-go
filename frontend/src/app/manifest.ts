import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
    return {
        name: "Where My Buck Go",
        short_name: "WMBG",
        description: "Personal cashflow and moments — log money in and out by chatting, snapping photos, and asking clear questions.",
        start_url: "/",
        display: "standalone",
        background_color: "#F4F2F0",
        theme_color: "#0C0A08",
        icons: [
            {
                src: "/icon-192.png",
                sizes: "192x192",
                type: "image/png",
            },
            {
                src: "/icon-512.png",
                sizes: "512x512",
                type: "image/png",
            },
            {
                src: "/apple-touch-icon.png",
                sizes: "180x180",
                type: "image/png",
            },
        ],
    };
}
