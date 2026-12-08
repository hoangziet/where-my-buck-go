"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AppIcon } from "@/components/AppIcon";
import { useAuth } from "@/lib/auth-context";
import * as api from "@/lib/api";
import type { ChatSummary } from "@/lib/api";

interface ChatSidebarProps {
    activeChatId?: string;
    onSelectChat?: (id: string) => void;
    onNewChat?: () => void;
    isOpen: boolean;
    onToggle: () => void;
    refreshTrigger?: number;
}

export function ChatSidebar({
    activeChatId,
    onSelectChat,
    onNewChat,
    isOpen,
    onToggle,
    refreshTrigger = 0,
}: ChatSidebarProps) {
    const { username, logout } = useAuth();
    const [chats, setChats] = useState<ChatSummary[]>([]);
    const [loading, setLoading] = useState(false);
    const [menuOpenChatId, setMenuOpenChatId] = useState<string | null>(null);
    const [editingChatId, setEditingChatId] = useState<string | null>(null);
    const [editingTitle, setEditingTitle] = useState("");
    const [savingRename, setSavingRename] = useState(false);
    const [deletingChat, setDeletingChat] = useState<ChatSummary | null>(null);
    const [isDeleting, setIsDeleting] = useState(false);
    const menuRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        let mounted = true;
        api.listChats()
            .then((res) => {
                if (mounted) setChats(res.items);
            })
            .catch(() => {
                if (mounted) setChats([]);
            })
            .finally(() => {
                if (mounted) setLoading(false);
            });
        return () => {
            mounted = false;
        };
    }, [activeChatId, refreshTrigger]);

    useEffect(() => {
        function handleClickOutside(event: MouseEvent) {
            if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
                setMenuOpenChatId(null);
            }
        }
        if (menuOpenChatId) {
            document.addEventListener("mousedown", handleClickOutside);
            return () => document.removeEventListener("mousedown", handleClickOutside);
        }
    }, [menuOpenChatId]);

    function startRename(chat: ChatSummary, e: React.MouseEvent) {
        e.stopPropagation();
        setEditingChatId(chat.id);
        setEditingTitle(chat.title);
        setMenuOpenChatId(null);
    }

    async function handleSaveRename(id: string) {
        const trimmed = editingTitle.trim();
        if (!trimmed) {
            setEditingChatId(null);
            return;
        }
        setSavingRename(true);
        try {
            await api.renameChat(id, trimmed);
            setChats((prev) => prev.map((c) => (c.id === id ? { ...c, title: trimmed } : c)));
            setEditingChatId(null);
        } catch {
            // Keep edit state on failure
        } finally {
            setSavingRename(false);
        }
    }

    function startDelete(chat: ChatSummary, e: React.MouseEvent) {
        e.stopPropagation();
        setDeletingChat(chat);
        setMenuOpenChatId(null);
    }

    async function handleConfirmDelete() {
        if (!deletingChat) return;
        const targetId = deletingChat.id;
        setIsDeleting(true);
        try {
            await api.deleteChat(targetId);
            setChats((prev) => prev.filter((c) => c.id !== targetId));
            if (activeChatId === targetId) {
                onNewChat?.();
            }
            setDeletingChat(null);
        } catch {
            // Failed to delete
        } finally {
            setIsDeleting(false);
        }
    }

    return (
        <>
            {isOpen && (
                <div
                    className="fixed inset-0 z-40 bg-ink/35 backdrop-blur-xs lg:hidden"
                    onClick={onToggle}
                    aria-hidden="true"
                />
            )}

            <aside
                className={`fixed inset-y-0 left-0 z-50 flex flex-col bg-surface border-r border-border transition-all duration-200 ease-in-out lg:static lg:z-10 ${
                    isOpen ? "w-[260px] translate-x-0" : "-translate-x-full lg:w-0 lg:translate-x-0 lg:border-r-0 lg:overflow-hidden"
                }`}
                aria-label="Chat history"
            >
                <div className="w-[260px] flex-1 flex flex-col h-full min-h-0">
                    <div className="p-3 shrink-0">
                        <button
                            type="button"
                            onClick={onNewChat}
                            className="w-full h-10 px-3 flex items-center gap-2 rounded-[6px] border border-border-input bg-surface text-ink text-sm font-medium hover:bg-bg transition-colors cursor-pointer"
                        >
                            <AppIcon name="plus" size={16} />
                            <span>New conversation</span>
                        </button>
                    </div>

                    <div className="flex-1 overflow-y-auto px-2 py-1 space-y-0.5">
                        <div className="px-2.5 pt-1 pb-1.5 text-[10px] font-medium uppercase tracking-[0.06em] text-muted">
                            Recent
                        </div>

                        {loading && chats.length === 0 ? (
                            <div className="px-3 py-6 text-center text-xs text-muted">Loading…</div>
                        ) : chats.length === 0 ? (
                            <div className="px-3 py-6 text-center text-xs text-muted">No conversations yet</div>
                        ) : (
                            chats.map((chat) => {
                                const isActive = chat.id === activeChatId;
                                const isEditing = chat.id === editingChatId;
                                const isMenuOpen = chat.id === menuOpenChatId;

                                if (isEditing) {
                                    return (
                                        <div
                                            key={chat.id}
                                            className="w-full flex items-center gap-1.5 px-2 py-1.5 rounded-[6px] bg-surface border border-ink"
                                        >
                                            <input
                                                type="text"
                                                value={editingTitle}
                                                onChange={(e) => setEditingTitle(e.target.value)}
                                                onKeyDown={(e) => {
                                                    if (e.key === "Enter") handleSaveRename(chat.id);
                                                    if (e.key === "Escape") setEditingChatId(null);
                                                }}
                                                autoFocus
                                                disabled={savingRename}
                                                className="flex-1 min-w-0 bg-transparent text-xs text-ink outline-hidden border-0 px-1 py-0.5"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => handleSaveRename(chat.id)}
                                                disabled={savingRename}
                                                aria-label="Save title"
                                                className="w-6 h-6 flex items-center justify-center rounded-[4px] text-ink hover:bg-bg transition-colors border-0 bg-transparent cursor-pointer"
                                            >
                                                <AppIcon name="check" size={14} />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setEditingChatId(null)}
                                                disabled={savingRename}
                                                aria-label="Cancel rename"
                                                className="w-6 h-6 flex items-center justify-center rounded-[4px] text-muted hover:text-ink hover:bg-bg transition-colors border-0 bg-transparent cursor-pointer"
                                            >
                                                <AppIcon name="close" size={14} />
                                            </button>
                                        </div>
                                    );
                                }

                                return (
                                    <div
                                        key={chat.id}
                                        className={`relative w-full group flex items-center rounded-[6px] text-xs transition-colors ${
                                            isActive
                                                ? "bg-bg text-ink font-medium"
                                                : "bg-transparent text-muted hover:bg-bg hover:text-ink font-normal"
                                        }`}
                                    >
                                        <button
                                            type="button"
                                            onClick={() => onSelectChat?.(chat.id)}
                                            className="flex-1 flex items-center gap-2.5 px-2.5 py-2 text-left truncate border-0 bg-transparent cursor-pointer text-inherit font-inherit min-w-0"
                                        >
                                            <AppIcon
                                                name={isActive ? "chat" : "chat-outline"}
                                                size={14}
                                                className="shrink-0"
                                            />
                                            <span className="truncate flex-1">{chat.title}</span>
                                        </button>

                                        <div className="relative pr-1.5">
                                            <button
                                                type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    setMenuOpenChatId(isMenuOpen ? null : chat.id);
                                                }}
                                                aria-label="Conversation options"
                                                className={`w-7 h-7 flex items-center justify-center rounded-[6px] border-0 bg-transparent cursor-pointer transition-opacity ${
                                                    isMenuOpen
                                                        ? "opacity-100 text-ink bg-surface-wash"
                                                        : "opacity-0 group-hover:opacity-100 focus:opacity-100 text-muted hover:text-ink hover:bg-surface-wash"
                                                }`}
                                            >
                                                <AppIcon name="dots-horizontal" size={16} />
                                            </button>

                                            {isMenuOpen && (
                                                <div
                                                    ref={menuRef}
                                                    className="absolute right-0 top-8 z-50 min-w-[140px] bg-surface rounded-[10px] border border-border py-1 text-xs"
                                                >
                                                    <button
                                                        type="button"
                                                        onClick={(e) => startRename(chat, e)}
                                                        className="w-full flex items-center gap-2 px-3 py-2 text-ink hover:bg-bg text-left border-0 bg-transparent cursor-pointer transition-colors"
                                                    >
                                                        <AppIcon name="pencil-outline" size={14} className="text-muted" />
                                                        <span>Rename</span>
                                                    </button>
                                                    <div className="my-1 border-t border-border-row" />
                                                    <button
                                                        type="button"
                                                        onClick={(e) => startDelete(chat, e)}
                                                        className="w-full flex items-center gap-2 px-3 py-2 text-danger hover:bg-danger-bg text-left border-0 bg-transparent cursor-pointer transition-colors"
                                                    >
                                                        <AppIcon name="trash-can-outline" size={14} />
                                                        <span>Delete</span>
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                );
                            })
                        )}
                    </div>

                    <div className="p-2.5 border-t border-border flex items-center justify-between gap-2 shrink-0 bg-surface">
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                            <span className="w-7 h-7 rounded-[6px] border border-border bg-bg text-ink flex items-center justify-center font-medium text-xs shrink-0">
                                {(username ?? "?").slice(0, 2).toUpperCase()}
                            </span>
                            <span className="truncate text-xs font-medium text-ink">{username}</span>
                        </div>
                        <Link
                            href="/settings"
                            aria-label="Settings"
                            className="w-7 h-7 rounded-[6px] flex items-center justify-center text-muted hover:text-ink hover:bg-bg transition-colors"
                        >
                            <AppIcon name="cog-outline" size={15} />
                        </Link>
                        <button
                            type="button"
                            onClick={logout}
                            aria-label="Sign out"
                            className="w-7 h-7 rounded-[6px] flex items-center justify-center text-muted hover:text-ink hover:bg-bg transition-colors border-0 bg-transparent cursor-pointer"
                        >
                            <AppIcon name="logout" size={15} />
                        </button>
                    </div>
                </div>
            </aside>

            {deletingChat && (
                <div className="fixed inset-0 z-50 bg-ink/45 backdrop-blur-xs flex items-center justify-center p-4">
                    <div className="bg-surface border border-border rounded-[16px] max-w-sm w-full p-5 flex flex-col gap-4">
                        <div>
                            <h3 className="m-0 text-base font-medium text-ink">Delete conversation?</h3>
                            <p className="mt-1.5 mb-0 text-xs text-muted leading-relaxed">
                                This removes &ldquo;{deletingChat.title}&rdquo; and its messages. Confirmed entries in your ledger are unaffected.
                            </p>
                        </div>
                        <div className="flex items-center justify-end gap-2 pt-1">
                            <button
                                type="button"
                                onClick={() => setDeletingChat(null)}
                                disabled={isDeleting}
                                className="px-3.5 py-2 text-xs font-medium text-ink bg-surface hover:bg-bg rounded-[6px] border border-border-input transition-colors cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={handleConfirmDelete}
                                disabled={isDeleting}
                                className="px-3.5 py-2 text-xs font-medium text-white bg-danger hover:opacity-90 rounded-[6px] border-0 transition-opacity cursor-pointer disabled:opacity-50"
                            >
                                {isDeleting ? "Deleting…" : "Delete"}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}
