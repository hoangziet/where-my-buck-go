import type { CSSProperties } from "react";

/*
 * Background loop for the landing hero: paper receipts drift up the linen,
 * get scanned, and are marked as logged. Pure CSS, decorative only.
 */

type Receipt = {
    left: string;
    width: number;
    duration: number;
    delay: number;
    rotate: number;
    sway: number;
    lines: number[];
};

const receipts: Receipt[] = [
    { left: "52%", width: 104, duration: 19, delay: -2, rotate: -8, sway: 18, lines: [72, 56, 64] },
    { left: "55%", width: 92, duration: 23, delay: -13, rotate: 6, sway: -14, lines: [60, 70] },
    { left: "64%", width: 132, duration: 21, delay: -7, rotate: -4, sway: 22, lines: [68, 52, 74, 58] },
    { left: "75%", width: 104, duration: 25, delay: -18, rotate: 9, sway: -20, lines: [64, 58, 70] },
    { left: "86%", width: 124, duration: 20, delay: -11, rotate: -7, sway: 16, lines: [70, 62, 54] },
    { left: "93%", width: 98, duration: 24, delay: -4, rotate: 5, sway: -12, lines: [58, 72] },
    { left: "54%", width: 84, duration: 27, delay: -21, rotate: 11, sway: 10, lines: [66, 50] },
];

export function HeroReceiptStream() {
    return (
        <div className="receipt-stream" aria-hidden="true">
            {receipts.map((r, i) => (
                <div
                    key={i}
                    className="receipt-float"
                    style={
                        {
                            left: r.left,
                            width: r.width,
                            "--dur": `${r.duration}s`,
                            "--delay": `${r.delay}s`,
                            "--rot": `${r.rotate}deg`,
                            "--sway": `${r.sway}px`,
                        } as CSSProperties
                    }
                >
                    <div className="receipt-paper">
                        <span className="receipt-head" />
                        <span className="receipt-sub" />
                        {r.lines.map((w, j) => (
                            <span key={j} className="receipt-row">
                                <span style={{ width: `${w - 22}%` }} />
                                <span />
                            </span>
                        ))}
                        <span className="receipt-rule" />
                        <span className="receipt-total">
                            <span />
                            <span />
                        </span>
                        <span className="receipt-scan" />
                    </div>
                    <span className="receipt-check">
                        <svg viewBox="0 0 24 24" width="14" height="14">
                            <path d="M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" fill="currentColor" />
                        </svg>
                    </span>
                </div>
            ))}
        </div>
    );
}
