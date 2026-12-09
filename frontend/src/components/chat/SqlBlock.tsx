"use client";

import { useMemo, useState } from "react";
import { format, type FormatOptionsWithLanguage } from "sql-formatter";

const FORMAT_OPTIONS: FormatOptionsWithLanguage = {
    language: "postgresql",
    keywordCase: "upper",
    tabWidth: 2,
    // psycopg placeholders such as %(owner_id_1)s and %s in SQL templates.
    paramTypes: { custom: [{ regex: String.raw`%\(\w+\)s|%s` }] },
};

const KEYWORDS = new Set([
    "SELECT", "FROM", "WHERE", "AND", "OR", "NOT", "IN", "IS", "NULL", "AS", "ON", "JOIN", "LEFT", "RIGHT",
    "INNER", "OUTER", "FULL", "CROSS", "GROUP", "BY", "ORDER", "HAVING", "LIMIT", "OFFSET", "ASC", "DESC",
    "DISTINCT", "UNION", "ALL", "CASE", "WHEN", "THEN", "ELSE", "END", "WITH", "INSERT", "INTO", "VALUES",
    "UPDATE", "SET", "DELETE", "RETURNING", "FOR", "LOCAL", "ROLE", "BETWEEN", "LIKE", "ILIKE", "EXISTS",
    "TRUE", "FALSE", "INTERVAL", "FILTER", "OVER", "PARTITION", "COALESCE", "CAST", "SHARE", "NOWAIT",
]);

// Comments, strings, placeholders, numbers, words, then any other single character.
const TOKEN = /(--[^\n]*)|('(?:[^']|'')*')|(%\(\w+\)s|%s|\$\d+)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_][\w$]*)|([\s\S])/g;

type Token = { text: string; className?: string };

function tokenize(sql: string): Token[] {
    const tokens: Token[] = [];
    for (const match of sql.matchAll(TOKEN)) {
        const [text, comment, string, param, number, word] = match;
        let className: string | undefined;
        if (comment) className = "text-[#8A8784] italic";
        else if (string) className = "text-[#E9C46A]";
        else if (param) className = "text-[#F4A261]";
        else if (number) className = "text-[#A8D5A2]";
        else if (word && KEYWORDS.has(word.toUpperCase())) className = "text-[#8AB4F8] font-medium";
        else if (word && match.index !== undefined && sql[match.index + word.length] === "(") className = "text-[#C3A6F5]";
        const last = tokens[tokens.length - 1];
        if (!className && last && !last.className) last.text += text;
        else tokens.push({ text, className });
    }
    return tokens;
}

export function formatSql(sql: string): string {
    try {
        return format(sql, FORMAT_OPTIONS);
    } catch {
        return sql.trim();
    }
}

export function SqlBlock({
    label,
    sql,
    muted = false,
    tall = false,
}: {
    label?: string;
    sql: string;
    muted?: boolean;
    tall?: boolean;
}) {
    const formatted = useMemo(() => formatSql(sql), [sql]);
    const tokens = useMemo(() => tokenize(formatted), [formatted]);
    const [copied, setCopied] = useState(false);

    async function copy() {
        try {
            await navigator.clipboard.writeText(formatted);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
        } catch {
            setCopied(false);
        }
    }

    return (
        <div>
            <div className="flex items-center justify-between gap-2">
                {label ? (
                    <span className="text-[10px] font-medium uppercase tracking-[0.06em] text-muted">{label}</span>
                ) : <span />}
                <button
                    type="button"
                    onClick={copy}
                    className="text-[10px] font-medium uppercase tracking-[0.06em] text-muted hover:text-ink bg-transparent border-0 p-0 cursor-pointer"
                >
                    {copied ? "Copied" : "Copy"}
                </button>
            </div>
            <pre
                className={`mt-1 mb-0 ${tall ? "max-h-[32rem]" : "max-h-64"} overflow-auto whitespace-pre rounded-[6px] bg-ink p-3 font-mono text-[11px] leading-relaxed ${muted ? "text-[#BDBAB6]" : "text-[#F4F2F0]"}`}
            >
                <code>
                    {tokens.map((token, index) =>
                        token.className ? <span key={index} className={token.className}>{token.text}</span> : token.text,
                    )}
                </code>
            </pre>
        </div>
    );
}
