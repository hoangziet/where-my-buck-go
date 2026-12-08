"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AppIcon } from "@/components/AppIcon";
import { ChatSidebar } from "@/components/ChatSidebar";
import * as api from "@/lib/api";
import type { ChatHistoryItem, DashboardSummary, ProposalDto, StoredMessage, TraceEntry, TransactionDto } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { useSalaryAutoLock } from "@/lib/use-salary-auto-lock";
import { formatVND, formatVNDSigned } from "@/lib/format";
import { FormattedMessage } from "@/components/chat/FormattedMessage";
import {
    AiMessage,
    CandidateCard,
    ReferencedTransactionsGrid,
    RefreshRangeDataButton,
    UserBubble,
} from "@/components/chat/MessageParts";
import { ProposalCard } from "@/components/chat/ProposalCard";
import { StarterQuestions } from "@/components/chat/StarterQuestions";
import { TracePanel } from "@/components/chat/TracePanel";
import {
    MAX_PENDING_DRAFTS,
    draftSummary,
    isEditableDraft,
    messageProposals,
    removeProposals,
    replaceProposal,
    type AssistantMessage,
    type ConfirmState,
    type Message,
} from "@/components/chat/messages";
import { EvidenceModal } from "@/components/transactions/EvidenceModal";
import { SalaryPinDialog } from "@/components/transactions/SalaryPinDialog";
import {
    FlashbackLightbox,
    extractImageAttachment,
    type FlashbackItem,
} from "@/components/transactions/FlashbackLightbox";

type ChatRetry =
    | {
          kind: "text";
          text: string;
          history: ChatHistoryItem[];
          pendingProposalIds: string[];
          chatId?: string;
          idempotencyKey: string;
      }
    | { kind: "image"; file: File; caption: string; chatId?: string; idempotencyKey: string };

const MAX_IMAGE_BYTES = 4_000_000;

export default function ChatPage() {
    return (
        <Suspense fallback={null}>
            <ChatPageRoute />
        </Suspense>
    );
}

function ChatPageRoute() {
    const urlChatId = useSearchParams().get("id") ?? undefined;
    return <ChatPageInner urlChatId={urlChatId} />;
}

function ChatPageInner({ urlChatId }: { urlChatId?: string }) {
    const router = useRouter();
    const { salaryUnlocked, salaryPinSet } = useAuth();
    useSalaryAutoLock();
    const [salaryRetry, setSalaryRetry] = useState<{ index: number; text: string } | null>(null);

    const [messages, setMessages] = useState<Message[]>([]);
    const [history, setHistory] = useState<ChatHistoryItem[]>([]);
    const [chatId, setChatId] = useState<string | undefined>(urlChatId);
    const [sidebarOpen, setSidebarOpen] = useState(
        () => typeof window === "undefined" || window.matchMedia("(min-width: 1024px)").matches,
    );
    const [refreshSidebarTrigger, setRefreshSidebarTrigger] = useState(0);
    const [input, setInput] = useState("");
    const [sending, setSending] = useState(false);
    const [confirmState, setConfirmState] = useState<ConfirmState>({});
    const [pendingDrafts, setPendingDrafts] = useState<ProposalDto[]>([]);
    const [draftLoadError, setDraftLoadError] = useState(false);
    const [monthSummary, setMonthSummary] = useState<DashboardSummary | null>(null);
    const [pinnedIds, setPinnedIds] = useState<Set<number>>(new Set());
    const [selectingIds, setSelectingIds] = useState<Set<string>>(new Set());
    const [pendingImage, setPendingImage] = useState<File | null>(null);
    const [pendingImageUrl, setPendingImageUrl] = useState<string | null>(null);
    const [lightboxState, setLightboxState] = useState<{ items: FlashbackItem[]; index: number } | null>(null);
    const [viewingNoteTx, setViewingNoteTx] = useState<TransactionDto | null>(null);

    const fileInput = useRef<HTMLInputElement>(null);
    const cameraInput = useRef<HTMLInputElement>(null);
    const ownedChatId = useRef<string | undefined | null>(null);
    // Bumped whenever the visible conversation changes, so a reply that was in flight
    // never lands in a conversation it was not sent from.
    const viewGeneration = useRef(0);
    const retryRequest = useRef<ChatRetry | null>(null);
    const proposalIdempotencyKeys = useRef(new Map<string, string>());
    const imagePreviewUrls = useRef(new Set<string>());

    const refreshCashflowStrip = useCallback(async () => {
        try {
            const report = await api.dashboardSummary("month");
            setMonthSummary(report);
        } catch {
            // Non-blocking cockpit strip
        }
    }, []);

    const refreshPendingDrafts = useCallback(async () => {
        try {
            const result = await api.listOpenProposals();
            setPendingDrafts(result.items);
            setDraftLoadError(false);
        } catch {
            setDraftLoadError(true);
        }
    }, []);

    useEffect(() => {
        let active = true;
        Promise.all([api.listOpenProposals(), api.dashboardSummary("month").catch(() => null)])
            .then(([drafts, report]) => {
                if (!active) return;
                setPendingDrafts(drafts.items);
                setDraftLoadError(false);
                if (report) setMonthSummary(report);
            })
            .catch(() => {
                if (active) setDraftLoadError(true);
            });
        return () => {
            active = false;
        };
    }, [salaryUnlocked]);

    useEffect(() => () => {
        for (const url of imagePreviewUrls.current) URL.revokeObjectURL(url);
        imagePreviewUrls.current.clear();
    }, []);

    function proposalActionKey(action: "confirm" | "discard", proposalId: string): string {
        const key = `${action}:${proposalId}`;
        const existing = proposalIdempotencyKeys.current.get(key);
        if (existing) return existing;
        const created = crypto.randomUUID();
        proposalIdempotencyKeys.current.set(key, created);
        return created;
    }

    const showConversation = useCallback((id: string, items: StoredMessage[]) => {
        setChatId(id);
        setMessages(
            items.map((m) =>
                m.role === "user"
                    ? { role: "user", text: m.text, imageEvidenceId: m.evidenceId ?? undefined }
                    : {
                          role: "assistant",
                          kind: "stored",
                          text: m.text,
                          referencedTransactions: m.referencedTransactions,
                          debugTrace: m.debugTrace ?? undefined,
                      },
            ),
        );
        setHistory(items.slice(-8).map((m) => ({ role: m.role, text: m.text })));
    }, []);

    const showLoadError = useCallback((error: unknown) => {
        setMessages([
            {
                role: "assistant",
                kind: "error",
                text: error instanceof Error ? error.message : "Could not load this conversation.",
            },
        ]);
    }, []);

    const loadConversation = useCallback((id: string, isCurrent: () => boolean) => {
        api.getChatMessages(id)
            .then((res) => {
                if (isCurrent()) showConversation(id, res.items);
            })
            .catch((error: unknown) => {
                if (isCurrent()) showLoadError(error);
            });
    }, [showConversation, showLoadError]);

    useEffect(() => {
        if (urlChatId === ownedChatId.current) return;
        ownedChatId.current = urlChatId;
        viewGeneration.current += 1;
        if (!urlChatId) {
            queueMicrotask(() => {
                setMessages([]);
                setHistory([]);
                setChatId(undefined);
            });
            return;
        }
        let active = true;
        api.getChatMessages(urlChatId)
            .then((res) => {
                if (active) showConversation(urlChatId, res.items);
            })
            .catch((error: unknown) => {
                if (active) showLoadError(error);
            });
        return () => {
            active = false;
        };
    }, [urlChatId, showConversation, showLoadError]);

    /** True when the view still shows the conversation a request was sent from. */
    function stillViewing(generation: number, replyChatId: string | undefined): boolean {
        if (generation === viewGeneration.current) return true;
        // The user navigated away. Their message and the reply are saved on the server,
        // so if they came back to that conversation, reload it from there.
        const viewing = ownedChatId.current;
        if (replyChatId && viewing === replyChatId) {
            const reloadGeneration = viewGeneration.current;
            loadConversation(replyChatId, () => reloadGeneration === viewGeneration.current);
        }
        setRefreshSidebarTrigger((prev) => prev + 1);
        void refreshPendingDrafts();
        return false;
    }

    function pushHistory(userText: string, assistantText: string) {
        setHistory((prev) =>
            [...prev, { role: "user" as const, text: userText }, { role: "assistant" as const, text: assistantText }].slice(-8),
        );
    }

    function startNewChat() {
        router.push("/chat");
    }

    function openMessageLightbox(list: TransactionDto[], clicked: TransactionDto) {
        const flashbackItems: FlashbackItem[] = [];
        let startIdx = 0;
        for (const tx of list) {
            const img = extractImageAttachment(tx);
            if (!img) continue;
            if (tx.id === clicked.id) startIdx = flashbackItems.length;
            flashbackItems.push({ transaction: tx, evidenceId: img.id, imageKind: img.imageKind });
        }
        if (flashbackItems.length > 0) {
            setLightboxState({ items: flashbackItems, index: startIdx });
        }
    }

    function stageImage(file: File) {
        if (!["image/png", "image/jpeg"].includes(file.type)) {
            setMessages((prev) => [...prev, { role: "assistant", kind: "error", text: "Only PNG and JPEG photos are supported." }]);
            return;
        }
        if (file.size > MAX_IMAGE_BYTES) {
            setMessages((prev) => [...prev, { role: "assistant", kind: "error", text: "Photo exceeds 4 MB. Please choose a smaller image." }]);
            return;
        }
        if (pendingImageUrl) {
            URL.revokeObjectURL(pendingImageUrl);
            imagePreviewUrls.current.delete(pendingImageUrl);
        }
        const previewUrl = URL.createObjectURL(file);
        imagePreviewUrls.current.add(previewUrl);
        setPendingImage(file);
        setPendingImageUrl(previewUrl);
    }

    function removePendingImage() {
        if (pendingImageUrl) {
            URL.revokeObjectURL(pendingImageUrl);
            imagePreviewUrls.current.delete(pendingImageUrl);
        }
        setPendingImage(null);
        setPendingImageUrl(null);
    }

    async function handleSend(suggestion?: string) {
        const text = (suggestion ?? input).trim();
        if ((!text && !pendingImage) || sending) return;
        if (pendingImage) {
            await sendImage(pendingImage, text);
            return;
        }
        const pendingProposalIds = [...messages.flatMap(messageProposals).reverse(), ...pendingDrafts]
            .filter((p) => isEditableDraft(p) && (!confirmState[p.id] || confirmState[p.id] === "error"))
            .map((p) => p.id)
            .filter((id, index, ids) => ids.indexOf(id) === index)
            .slice(0, MAX_PENDING_DRAFTS);
        const previousRetry = retryRequest.current;
        const request =
            previousRetry?.kind === "text" &&
            previousRetry.text === text &&
            previousRetry.chatId === chatId &&
            JSON.stringify(previousRetry.history) === JSON.stringify(history) &&
            JSON.stringify(previousRetry.pendingProposalIds) === JSON.stringify(pendingProposalIds)
                ? previousRetry
                : { kind: "text" as const, text, history, pendingProposalIds, chatId, idempotencyKey: crypto.randomUUID() };
        const isRetry = request === previousRetry;
        if (!isRetry) setMessages((prev) => [...prev, { role: "user", text }]);
        setInput("");
        setSending(true);
        const generation = viewGeneration.current;
        try {
            const res = await api.sendChatMessage(
                text,
                request.history,
                request.chatId,
                request.idempotencyKey,
                request.pendingProposalIds,
            );
            if (!stillViewing(generation, res.chatId ?? request.chatId)) {
                retryRequest.current = null;
                return;
            }
            if (res.chatId && res.chatId !== chatId) {
                setChatId(res.chatId);
                ownedChatId.current = res.chatId;
                setRefreshSidebarTrigger((prev) => prev + 1);
                router.replace(`/chat?id=${res.chatId}`);
            }
            let assistant: AssistantMessage;
            let historyText = res.message;
            if (res.kind === "qa") {
                assistant = {
                    role: "assistant",
                    kind: "qa",
                    text: res.message,
                    queryMode: res.queryMode,
                    suggestDetails: res.suggestDetails,
                    referencedTransactions: res.referencedTransactions,
                    start: res.start,
                    end: res.end,
                };
            } else if (res.kind === "intake") {
                assistant = {
                    role: "assistant",
                    kind: "intake",
                    text: res.message,
                    proposals: res.proposals,
                    errors: res.salaryLocked ? res.errors.filter((e) => e.error !== "Salary entries are locked") : res.errors,
                    salaryLockedText: res.salaryLocked ? text : undefined,
                };
                historyText = [res.message, ...res.proposals.map(draftSummary)].join("\n").slice(0, 2000);
            } else if (res.kind === "change") {
                assistant = { role: "assistant", kind: "change", text: res.message, proposal: res.proposal };
            } else {
                assistant = {
                    role: "assistant",
                    kind: "needs_selection",
                    text: res.message,
                    candidates: res.candidates ?? [],
                    operation: res.operation,
                };
            }
            assistant = { ...assistant, debugTrace: res.debugTrace };
            const revised = new Set(res.kind === "intake" ? res.revisedProposalIds ?? [] : []);
            setMessages((prev) => [...(revised.size ? removeProposals(prev, revised) : prev), assistant]);
            void refreshPendingDrafts();
            pushHistory(text, historyText);
            retryRequest.current = null;
        } catch (err) {
            if (generation !== viewGeneration.current) return;
            retryRequest.current = request;
            setInput(text);
            const text2 = err instanceof Error ? err.message : "Something went wrong";
            const debugTrace =
                err instanceof api.ApiError && Array.isArray(err.payload?.debugTrace)
                    ? (err.payload.debugTrace as TraceEntry[])
                    : undefined;
            setMessages((prev) => [
                ...prev,
                {
                    role: "assistant",
                    kind: "error",
                    text: `${text2} Your message is back in the box. Send it again to retry.`,
                    debugTrace,
                },
            ]);
        } finally {
            setSending(false);
        }
    }

    async function handlePin(index: number, title: string, start: string, end: string) {
        if (pinnedIds.has(index)) return;
        setPinnedIds((prev) => new Set(prev).add(index));
        try {
            await api.createPin(title.slice(0, 80), start, end);
        } catch {
            setPinnedIds((prev) => {
                const next = new Set(prev);
                next.delete(index);
                return next;
            });
        }
    }

    async function sendImage(file: File, caption: string) {
        const previewUrl = pendingImageUrl ?? URL.createObjectURL(file);
        imagePreviewUrls.current.add(previewUrl);
        const previousRetry = retryRequest.current;
        const request =
            previousRetry?.kind === "image" &&
            previousRetry.file === file &&
            previousRetry.caption === caption &&
            previousRetry.chatId === chatId
                ? previousRetry
                : { kind: "image" as const, file, caption, chatId, idempotencyKey: crypto.randomUUID() };
        const isRetry = request === previousRetry;
        setInput("");
        setPendingImage(null);
        setPendingImageUrl(null);
        if (!isRetry) setMessages((prev) => [...prev, { role: "user", text: caption, imagePreviewUrl: previewUrl }]);
        setSending(true);
        const generation = viewGeneration.current;
        try {
            const res = await api.imageIntake(file, caption || undefined, request.idempotencyKey, chatId);
            if (!stillViewing(generation, res.chatId ?? request.chatId)) {
                retryRequest.current = null;
                return;
            }
            if (res.chatId && res.chatId !== chatId) {
                setChatId(res.chatId);
                ownedChatId.current = res.chatId;
                setRefreshSidebarTrigger((prev) => prev + 1);
                router.replace(`/chat?id=${res.chatId}`);
            }
            setMessages((prev) => [
                ...prev,
                {
                    role: "assistant",
                    kind: "image_intake",
                    text: res.message,
                    imageKind: res.imageKind,
                    proposal: res.proposal,
                    debugTrace: res.debugTrace,
                },
            ]);
            void refreshPendingDrafts();
            pushHistory(caption || (res.imageKind === "moment" ? "Moment photo" : "Receipt photo"), res.message);
            retryRequest.current = null;
        } catch (err) {
            if (generation !== viewGeneration.current) return;
            retryRequest.current = request;
            setInput(caption);
            setPendingImage(file);
            setPendingImageUrl(previewUrl);
            const text = err instanceof Error ? err.message : "Could not process that photo";
            const debugTrace =
                err instanceof api.ApiError && Array.isArray(err.payload?.debugTrace)
                    ? (err.payload.debugTrace as TraceEntry[])
                    : undefined;
            setMessages((prev) => [
                ...prev,
                {
                    role: "assistant",
                    kind: "error",
                    text: `${text} The photo is back in the box. Send it again to retry.`,
                    debugTrace,
                },
            ]);
        } finally {
            setSending(false);
        }
    }

    function handlePasteImage(event: React.ClipboardEvent<HTMLTextAreaElement>) {
        const image = Array.from(event.clipboardData.items).find((item) => item.kind === "file" && item.type.startsWith("image/"));
        const file = image?.getAsFile();
        if (!file) return;
        event.preventDefault();
        stageImage(new File([file], file.name || "pasted-photo.png", { type: file.type }));
    }

    async function handleConfirm(original: ProposalDto, edits: api.DraftFields | null) {
        const existing = confirmState[original.id];
        if (existing && existing !== "error") return;
        setConfirmState((prev) => ({ ...prev, [original.id]: "pending" }));
        let proposal = original;
        try {
            if (edits) {
                proposal = await api.amendProposal(
                    original.id,
                    original.version,
                    edits,
                    `Edited draft "${edits.description}" before confirming`,
                );
                setMessages((prev) => replaceProposal(prev, proposal));
                setPendingDrafts((prev) => prev.map((item) => (item.id === proposal.id ? proposal : item)));
                proposalIdempotencyKeys.current.delete(`confirm:${original.id}`);
            }
            const { transaction } = await api.confirmProposal(
                proposal.id,
                proposal.version,
                proposalActionKey("confirm", proposal.id),
            );
            setConfirmState((prev) => ({ ...prev, [proposal.id]: { transactionId: transaction.id } }));
            setPendingDrafts((prev) => prev.filter((item) => item.id !== proposal.id));
            proposalIdempotencyKeys.current.delete(`confirm:${proposal.id}`);
            void refreshCashflowStrip();
        } catch {
            setConfirmState((prev) => ({ ...prev, [proposal.id]: "error" }));
        }
    }

    async function handleDiscard(proposal: ProposalDto) {
        const current = confirmState[proposal.id];
        if (current && current !== "discard_error") return;
        setConfirmState((prev) => ({ ...prev, [proposal.id]: "discarding" }));
        try {
            await api.discardProposal(proposal.id, proposal.version, proposalActionKey("discard", proposal.id));
            setConfirmState((prev) => ({ ...prev, [proposal.id]: "discarded" }));
            setPendingDrafts((prev) => prev.filter((item) => item.id !== proposal.id));
            proposalIdempotencyKeys.current.delete(`discard:${proposal.id}`);
        } catch {
            setConfirmState((prev) => ({ ...prev, [proposal.id]: "discard_error" }));
        }
    }

    async function handleSelectCandidate(candidate: TransactionDto, operation: "edit" | "delete" | "undo") {
        if (selectingIds.has(candidate.id)) return;
        setSelectingIds((prev) => new Set(prev).add(candidate.id));
        try {
            const proposal = await api.proposeChange(
                operation,
                candidate.id,
                candidate.version,
                `Selected "${candidate.description}" to ${operation} from Ask`,
            );
            setMessages((prev) => [
                ...prev,
                { role: "assistant", kind: "change", text: `Confirm below to ${operation} this entry.`, proposal },
            ]);
        } catch (err) {
            const text = err instanceof Error ? err.message : "Could not prepare that change";
            setMessages((prev) => [...prev, { role: "assistant", kind: "error", text }]);
        } finally {
            setSelectingIds((prev) => {
                const next = new Set(prev);
                next.delete(candidate.id);
                return next;
            });
        }
    }

    const displayedProposalIds = new Set(messages.flatMap(messageProposals).map((proposal) => proposal.id));
    const visiblePendingDrafts = pendingDrafts
        .filter((proposal) => !displayedProposalIds.has(proposal.id))
        .slice(0, 20);

    const monthIn = Number(monthSummary?.totals.income ?? 0);
    const monthOut = Number(monthSummary?.totals.expense ?? 0);
    const monthNet = monthIn - monthOut;

    return (
        <div className="flex h-[calc(100dvh-114px-env(safe-area-inset-top)-env(safe-area-inset-bottom))] lg:h-[calc(100dvh-65px-env(safe-area-inset-top))] min-h-0 flex-1 overflow-hidden">
            <ChatSidebar
                activeChatId={chatId}
                isOpen={sidebarOpen}
                onToggle={() => setSidebarOpen((prev) => !prev)}
                onSelectChat={(id) => router.push(`/chat?id=${id}`)}
                onNewChat={startNewChat}
                refreshTrigger={refreshSidebarTrigger}
            />

            <main className="flex min-w-0 min-h-0 flex-1 flex-col overflow-hidden">
                <header className="flex shrink-0 items-center justify-between gap-2 px-3.5 py-2.5 border-b border-border bg-surface">
                    <div className="flex items-center gap-2 min-w-0">
                        <button
                            type="button"
                            aria-label={sidebarOpen ? "Collapse sidebar" : "Open sidebar"}
                            onClick={() => setSidebarOpen((prev) => !prev)}
                            className="w-8 h-8 flex items-center justify-center text-muted hover:text-ink rounded-[6px] transition-colors duration-150 hover:bg-bg border-0 bg-transparent cursor-pointer shrink-0"
                        >
                            <AppIcon name="dock-left" size={18} />
                        </button>

                        {monthSummary && (
                            <Link
                                href="/dashboard"
                                aria-label="This month cashflow summary"
                                className="flex items-center gap-2.5 sm:gap-4 rounded-[6px] border border-border bg-bg px-3 py-1.5 no-underline text-xs transition-colors hover:bg-surface-wash overflow-x-auto"
                            >
                                <span className="hidden sm:inline text-[10px] font-medium uppercase tracking-[0.06em] text-muted shrink-0">
                                    This month
                                </span>
                                <span className="font-mono text-inflow font-medium tabular-nums shrink-0">
                                    In {formatVNDSigned(monthIn, "income")}
                                </span>
                                <span className="text-border">|</span>
                                <span className="font-mono text-ink font-medium tabular-nums shrink-0">
                                    Out {formatVNDSigned(monthOut, "expense")}
                                </span>
                                <span className="hidden md:inline text-border">|</span>
                                <span className={`hidden md:inline font-mono font-medium tabular-nums shrink-0 ${monthNet >= 0 ? "text-inflow" : "text-danger"}`}>
                                    Net {formatVND(monthNet)}
                                </span>
                            </Link>
                        )}
                    </div>

                    <button
                        type="button"
                        aria-label="New conversation"
                        onClick={startNewChat}
                        className="w-8 h-8 border-0 bg-transparent text-muted hover:text-ink rounded-[6px] cursor-pointer transition-colors duration-150 hover:bg-bg flex items-center justify-center shrink-0"
                    >
                        <AppIcon name="plus" size={18} />
                    </button>
                </header>

                <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-8 pt-5 lg:px-8">
                    <div role="log" aria-live="polite" className="w-full max-w-[820px] mx-auto flex flex-col gap-6">
                        {(pendingDrafts.length > 0 || draftLoadError) && (
                            <section aria-label="Pending review" className="flex flex-col gap-3 rounded-[16px] border border-border bg-surface p-4">
                                <div className="flex items-center justify-between gap-3">
                                    <div>
                                        <h2 className="m-0 text-sm font-medium text-ink">Pending review</h2>
                                        <p className="m-0 mt-0.5 text-xs text-muted">Confirm in one tap to record to your ledger.</p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => void refreshPendingDrafts()}
                                        aria-label="Refresh pending entries"
                                        className="w-8 h-8 shrink-0 border-0 bg-transparent text-muted hover:text-ink rounded-[6px] cursor-pointer flex items-center justify-center hover:bg-bg"
                                    >
                                        <AppIcon name="refresh" size={16} />
                                    </button>
                                </div>
                                {draftLoadError && (
                                    <p role="alert" className="m-0 text-xs text-danger">
                                        Could not load pending entries. Tap refresh to try again.
                                    </p>
                                )}
                                {visiblePendingDrafts.map((proposal) => (
                                    <ProposalCard
                                        key={`${proposal.id}:${proposal.version}`}
                                        proposal={proposal}
                                        state={confirmState[proposal.id]}
                                        onConfirm={(edits) => handleConfirm(proposal, edits)}
                                        onDiscard={() => handleDiscard(proposal)}
                                    />
                                ))}
                                {pendingDrafts.length > 20 && (
                                    <p className="m-0 text-xs text-muted">Showing the latest 20 pending entries.</p>
                                )}
                            </section>
                        )}

                        {messages.length === 0 && (
                            <div className="flex flex-col gap-1.5 pt-2">
                                <h1 className="m-0 text-2xl font-normal tracking-tight text-ink">
                                    Log money in or out, snap a moment, or ask anything.
                                </h1>
                                <p className="m-0 text-sm text-muted">
                                    Missing dates and times automatically use the moment you send your message.
                                </p>
                            </div>
                        )}
                        {messages.length === 0 && !chatId && !sending && <StarterQuestions onAsk={handleSend} />}

                        {messages.map((m, i) =>
                            m.role === "user" ? (
                                <UserBubble key={i} imagePreviewUrl={m.imagePreviewUrl} imageEvidenceId={m.imageEvidenceId}>
                                    {m.text}
                                </UserBubble>
                            ) : (
                                <AiMessage key={i}>
                                    {m.kind === "qa" && (
                                        <>
                                            <FormattedMessage text={m.text} />
                                            {m.referencedTransactions && m.referencedTransactions.length > 0 && (
                                                <ReferencedTransactionsGrid
                                                    transactions={m.referencedTransactions}
                                                    onOpenPhoto={(tx) => openMessageLightbox(m.referencedTransactions!, tx)}
                                                    onOpenNote={(tx) => setViewingNoteTx(tx)}
                                                />
                                            )}
                                            <div className="flex flex-wrap items-center gap-2 self-start">
                                                {m.suggestDetails && (
                                                    <button
                                                        type="button"
                                                        disabled={sending}
                                                        onClick={() => void handleSend("Show details")}
                                                        className="inline-flex items-center gap-1.5 rounded-[6px] bg-signal px-3 py-1.5 text-xs font-medium text-on-signal border-0 cursor-pointer transition-colors hover:bg-signal-hover disabled:opacity-50"
                                                    >
                                                        <span>Show details</span>
                                                        <AppIcon name="arrow-right" size={13} />
                                                    </button>
                                                )}
                                                {m.start && m.end && (
                                                    <>
                                                        <button
                                                            type="button"
                                                            onClick={() => handlePin(i, m.text, m.start!, m.end!)}
                                                            disabled={pinnedIds.has(i)}
                                                            className={`flex items-center gap-1.5 border rounded-[6px] px-3 min-h-8 text-xs font-medium cursor-pointer transition-colors duration-150 ${
                                                                pinnedIds.has(i)
                                                                    ? "bg-bg text-ink border-border"
                                                                    : "bg-surface text-ink border-border-input hover:bg-bg"
                                                            }`}
                                                        >
                                                            <AppIcon name={pinnedIds.has(i) ? "bookmark" : "bookmark-outline"} size={13} />
                                                            {pinnedIds.has(i) ? "Pinned to Overview" : "Pin to Overview"}
                                                        </button>
                                                        <RefreshRangeDataButton start={m.start} end={m.end} />
                                                    </>
                                                )}
                                            </div>
                                        </>
                                    )}
                                    {m.kind === "error" && <p role="alert" className="m-0 text-sm text-danger">{m.text}</p>}
                                    {m.kind === "stored" && (
                                        <>
                                            <FormattedMessage text={m.text} />
                                            {m.referencedTransactions && m.referencedTransactions.length > 0 && (
                                                <ReferencedTransactionsGrid
                                                    transactions={m.referencedTransactions}
                                                    onOpenPhoto={(tx) => openMessageLightbox(m.referencedTransactions!, tx)}
                                                    onOpenNote={(tx) => setViewingNoteTx(tx)}
                                                />
                                            )}
                                        </>
                                    )}
                                    {m.kind === "needs_selection" && (
                                        <>
                                            <FormattedMessage text={m.text} />
                                            {m.candidates.map((c) => (
                                                <CandidateCard
                                                    key={c.id}
                                                    candidate={c}
                                                    disabled={selectingIds.has(c.id)}
                                                    onSelect={() => handleSelectCandidate(c, m.operation ?? "delete")}
                                                />
                                            ))}
                                        </>
                                    )}
                                    {m.kind === "change" && (
                                        <>
                                            <FormattedMessage text={m.text} />
                                            <ProposalCard
                                                key={`${m.proposal.id}:${m.proposal.version}`}
                                                proposal={m.proposal}
                                                state={confirmState[m.proposal.id]}
                                                onConfirm={(edits) => handleConfirm(m.proposal, edits)}
                                                onDiscard={() => handleDiscard(m.proposal)}
                                            />
                                        </>
                                    )}
                                    {m.kind === "intake" && (
                                        <>
                                            <FormattedMessage text={m.text} />
                                            {m.proposals.map((p) => (
                                                <ProposalCard
                                                    key={`${p.id}:${p.version}`}
                                                    proposal={p}
                                                    state={confirmState[p.id]}
                                                    onConfirm={(edits) => handleConfirm(p, edits)}
                                                    onDiscard={() => handleDiscard(p)}
                                                />
                                            ))}
                                            {m.errors.map((e) => (
                                                <p key={e.index} role="alert" className="m-0 text-xs text-danger">
                                                    Entry {e.index + 1}: {e.error}
                                                </p>
                                            ))}
                                            {m.salaryLockedText && (
                                                <button
                                                    type="button"
                                                    disabled={sending}
                                                    onClick={() => setSalaryRetry({ index: i, text: m.salaryLockedText! })}
                                                    className="self-start inline-flex items-center gap-1.5 rounded-[6px] bg-signal text-on-signal border-0 px-3.5 min-h-9 text-sm font-medium cursor-pointer transition-colors hover:bg-signal-hover disabled:opacity-60"
                                                >
                                                    <AppIcon name="lock-outline" size={16} />
                                                    <span>{salaryPinSet ? "Enter salary PIN" : "Create a salary PIN"}</span>
                                                </button>
                                            )}
                                        </>
                                    )}
                                    {m.kind === "image_intake" && (
                                        <>
                                            <p className="m-0 text-sm">{m.text}</p>
                                            <ProposalCard
                                                key={`${m.proposal.id}:${m.proposal.version}`}
                                                proposal={m.proposal}
                                                state={confirmState[m.proposal.id]}
                                                onConfirm={(edits) => handleConfirm(m.proposal, edits)}
                                                onDiscard={() => handleDiscard(m.proposal)}
                                            />
                                        </>
                                    )}
                                    {m.debugTrace && m.debugTrace.length > 0 && <TracePanel entries={m.debugTrace} />}
                                </AiMessage>
                            ),
                        )}
                        {sending && <p className="m-0 text-xs text-muted">Working…</p>}
                    </div>
                </div>

                <div className="shrink-0 px-4 pb-3 pt-2 lg:px-8 bg-bg border-t border-border/60">
                    <div className="w-full max-w-[820px] mx-auto flex flex-col gap-1.5">
                        <form
                            onSubmit={(e) => {
                                e.preventDefault();
                                void handleSend();
                            }}
                            className="bg-surface border border-border-input rounded-[16px] p-3 flex flex-col gap-2 transition-colors duration-150 has-[textarea:focus]:border-ink"
                        >
                            {pendingImageUrl && (
                                <div className="relative w-fit">
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                        src={pendingImageUrl}
                                        alt="Attached photo"
                                        className="h-18 w-18 rounded-[10px] object-cover border border-border"
                                    />
                                    <button
                                        type="button"
                                        aria-label="Remove attached photo"
                                        onClick={removePendingImage}
                                        className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-ink text-white border-0 flex items-center justify-center cursor-pointer text-xs leading-none"
                                    >
                                        <AppIcon name="close" size={12} />
                                    </button>
                                </div>
                            )}
                            <label htmlFor="chat-input" className="sr-only">
                                Message
                            </label>
                            <textarea
                                id="chat-input"
                                rows={2}
                                placeholder={
                                    pendingImage
                                        ? "Add a note like “Cinema with friends 200k” (optional)…"
                                        : "Log money in or out, attach a moment or receipt, or ask a question…"
                                }
                                value={input}
                                onChange={(e) => setInput(e.target.value)}
                                onPaste={handlePasteImage}
                                onKeyDown={(e) => {
                                    if (e.key === "Enter" && !e.shiftKey) {
                                        e.preventDefault();
                                        void handleSend();
                                    }
                                }}
                                className="text-[16px] sm:text-sm border-0 outline-none resize-none bg-transparent text-ink px-0.5 py-0.5"
                            />
                            <div className="flex items-center justify-between gap-2">
                                <div className="flex gap-1">
                                    <input
                                        ref={fileInput}
                                        type="file"
                                        accept="image/png,image/jpeg"
                                        className="hidden"
                                        onChange={(e) => {
                                            const file = e.target.files?.[0];
                                            if (file) stageImage(file);
                                            e.target.value = "";
                                        }}
                                    />
                                    <input
                                        ref={cameraInput}
                                        type="file"
                                        accept="image/png,image/jpeg"
                                        capture="environment"
                                        className="hidden"
                                        onChange={(e) => {
                                            const file = e.target.files?.[0];
                                            if (file) stageImage(file);
                                            e.target.value = "";
                                        }}
                                    />
                                    <button
                                        type="button"
                                        aria-label="Attach photo"
                                        onClick={() => fileInput.current?.click()}
                                        className="w-9 h-9 rounded-[6px] border-0 bg-transparent text-muted flex items-center justify-center cursor-pointer transition-colors duration-150 hover:bg-bg hover:text-ink"
                                    >
                                        <AppIcon name="paperclip" size={19} />
                                    </button>
                                    <button
                                        type="button"
                                        aria-label="Take a photo"
                                        onClick={() => cameraInput.current?.click()}
                                        className="w-9 h-9 rounded-[6px] border-0 bg-transparent text-muted flex items-center justify-center cursor-pointer transition-colors duration-150 hover:bg-bg hover:text-ink"
                                    >
                                        <AppIcon name="camera-outline" size={19} />
                                    </button>
                                </div>
                                <button
                                    type="submit"
                                    aria-label="Send"
                                    disabled={sending || (!input.trim() && !pendingImage)}
                                    className="w-9 h-9 rounded-[6px] border-0 bg-signal text-on-signal flex items-center justify-center cursor-pointer transition-colors duration-150 hover:bg-signal-hover disabled:opacity-40"
                                >
                                    <AppIcon name="arrow-up" size={18} />
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            </main>

            {lightboxState && (
                <FlashbackLightbox
                    items={lightboxState.items}
                    activeIndex={lightboxState.index}
                    onChangeIndex={(index) => setLightboxState((prev) => (prev ? { ...prev, index } : null))}
                    onClose={() => setLightboxState(null)}
                />
            )}

            {salaryRetry && (
                <SalaryPinDialog
                    mode={salaryPinSet ? "unlock" : "create"}
                    onClose={() => setSalaryRetry(null)}
                    onDone={() => {
                        const { index, text } = salaryRetry;
                        setSalaryRetry(null);
                        // Retire the "locked" reply, then send the same entry again now that salary is open.
                        setMessages((prev) =>
                            prev.map((m, j) =>
                                j === index && m.role === "assistant" && m.kind === "intake"
                                    ? { ...m, salaryLockedText: undefined, text: "Salary unlocked. Sending it again…" }
                                    : m,
                            ),
                        );
                        void handleSend(text);
                    }}
                />
            )}
            {viewingNoteTx && (
                <EvidenceModal transaction={viewingNoteTx} onClose={() => setViewingNoteTx(null)} />
            )}
        </div>
    );
}
