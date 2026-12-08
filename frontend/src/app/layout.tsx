import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { Inter, IBM_Plex_Mono } from "next/font/google";
import { AuthProvider } from "@/lib/auth-context";
import { TopProgressBar } from "@/components/TopProgressBar";
import "./globals.css";

const inter = Inter({
    variable: "--font-inter",
    subsets: ["latin", "vietnamese"],
    weight: ["400", "500", "600"],
});

const plexMono = IBM_Plex_Mono({
    variable: "--font-plex-mono",
    subsets: ["latin", "vietnamese"],
    weight: ["400", "500"],
});

export const viewport: Viewport = {
    width: "device-width",
    initialScale: 1,
    maximumScale: 1,
    viewportFit: "cover",
    themeColor: "#0F766E",
};

export const metadata: Metadata = {
    title: "Where My Buck Go",
    description: "A personal finance ledger you update by chatting. Log money in and out, attach photos, and ask questions about your spending.",
    appleWebApp: {
        capable: true,
        statusBarStyle: "default",
        title: "Where My Buck Go",
    },
    // Declaring `icons` replaces Next's automatic app/icon.svg link, so list the tab icons explicitly.
    icons: {
        icon: [
            { url: "/icon.svg", type: "image/svg+xml" },
            { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
        ],
        shortcut: "/icon-192.png",
        apple: [
            {
                url: "/apple-touch-icon.png",
                sizes: "180x180",
                type: "image/png",
            },
        ],
    },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
    return (
        <html
            lang="en"
            className={`${inter.variable} ${plexMono.variable} h-full antialiased`}
        >
            <body className="min-h-full flex flex-col bg-bg text-ink font-sans text-[15px] leading-normal">
                <Suspense fallback={null}>
                    <TopProgressBar />
                </Suspense>
                <AuthProvider>{children}</AuthProvider>
            </body>
        </html>
    );
}
