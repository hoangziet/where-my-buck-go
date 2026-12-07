import { expect, test } from "@playwright/test";

const proposal = {
    id: "proposal-test-1",
    version: 1,
    state: "draft",
    operation: "create",
    targetId: null,
    baseVersion: null,
    resultDeleted: false,
    amount: "1000",
    currency: "VND",
    direction: "expense",
    description: "coffee",
    category: "food_drink",
    occurredDate: "2026-11-13",
    occurredTime: "07:00",
    period: null,
    timeSource: "message",
    canConfirm: true,
    confirmedTransactionId: null,
    evidenceIds: [],
    evidence: [],
};

const TINY_PNG = Uint8Array.from(
    atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/QioAAAAASUVORK5CYII="),
    (character) => character.charCodeAt(0),
);

async function openChat(page: import("@playwright/test").Page) {
    await page.route("**/api/auth/me", (route) =>
        route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ username: "owner" }),
        }),
    );
    await page.route("**/api/chats", (route) =>
        route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({ items: [] }),
        }),
    );
    await page.route("**/api/proposals", (route) =>
        route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({ items: [] }),
        }),
    );
    await page.route("**/api/reports/dashboard?period=**", (route) =>
        route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({
                start: "2026-11-01",
                end: "2026-11-30",
                totals: { income: "1000000", expense: "250000" },
                days: [],
                categories: {},
                balance: { income: "1000000", expense: "250000" },
            }),
        }),
    );
    await page.goto("/chat");
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
}

test("text intake shows a compact 1-tap draft, expands on Edit, and discard never confirms it", async ({ page }) => {
    let discardKey = "";
    let confirmRequests = 0;

    await openChat(page);
    await page.route("**/api/chat/messages", async (route) => {
        const request = route.request();
        expect(request.headers()["idempotency-key"]).toBeTruthy();
        expect(request.postDataJSON().text).toContain("coffee");
        await route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({
                kind: "intake",
                message: "Draft ready for review.",
                proposals: [proposal],
                errors: [],
            }),
        });
    });
    await page.route("**/api/proposals/proposal-test-1/discard", async (route) => {
        discardKey = route.request().headers()["idempotency-key"];
        await route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({ proposal: { ...proposal, state: "discarded", canConfirm: false } }),
        });
    });
    await page.route("**/api/proposals/proposal-test-1/confirm", async (route) => {
        confirmRequests += 1;
        await route.fulfill({ status: 500 });
    });

    await page.getByRole("textbox", { name: "Message" }).fill("I spent 1,000 VND on coffee this morning");
    await page.getByRole("button", { name: "Send" }).click();

    await expect(page.getByText("Money Out", { exact: true })).toBeVisible();
    await expect(page.getByText("−1.000 ₫")).toBeVisible();
    await expect(page.getByLabel("Amount (VND)")).toHaveCount(0);

    await page.getByRole("button", { name: "Edit" }).click();
    await expect(page.getByLabel("Amount (VND)")).toHaveValue("1.000");
    await expect(page.getByLabel("Flow", { exact: true })).toHaveValue("expense");

    await page.getByRole("button", { name: "Discard" }).click();
    await expect(page.getByText("Discarded")).toBeVisible();

    expect(discardKey).toBeTruthy();
    expect(confirmRequests).toBe(0);
});

test("confirm retry reuses its idempotency key after a temporary failure", async ({ page }) => {
    const confirmKeys: string[] = [];

    await openChat(page);
    await page.route("**/api/chat/messages", (route) =>
        route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({ kind: "intake", message: "Draft ready.", proposals: [proposal], errors: [] }),
        }),
    );
    await page.route("**/api/proposals/proposal-test-1/confirm", async (route) => {
        confirmKeys.push(route.request().headers()["idempotency-key"]);
        if (confirmKeys.length === 1) {
            await route.fulfill({
                status: 503,
                contentType: "application/json",
                body: JSON.stringify({ error: "Temporary server failure" }),
            });
            return;
        }
        await route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({
                proposal: { ...proposal, state: "confirmed", confirmedTransactionId: "transaction-test-1" },
                transaction: {
                    id: "transaction-test-1",
                    version: 1,
                    deleted: false,
                    amount: "1000",
                    currency: "VND",
                    direction: "expense",
                    description: "coffee",
                    category: "food_drink",
                    occurredDate: "2026-11-13",
                    occurredTime: "07:00",
                    period: null,
                    timeSource: "message",
                },
            }),
        });
    });

    await page.getByRole("textbox", { name: "Message" }).fill("I spent 1,000 VND on coffee");
    await page.getByRole("button", { name: "Send" }).click();
    await page.getByRole("button", { name: "Confirm" }).click();
    await expect(page.getByText("Could not confirm entry. Try again.", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Retry" }).click();
    await expect(page.getByText("Confirmed", { exact: true })).toBeVisible();

    expect(confirmKeys).toHaveLength(2);
    expect(confirmKeys[0]).toBeTruthy();
    expect(confirmKeys[1]).toBe(confirmKeys[0]);
});

test("pasted image stays in composer until sent with its caption", async ({ page }) => {
    let imageRequestBody = "";
    let imageRequestKey = "";

    await openChat(page);
    await page.route("**/api/chat/image-intake", async (route) => {
        imageRequestBody = route.request().postData() ?? "";
        imageRequestKey = route.request().headers()["idempotency-key"];
        await route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({ kind: "image_intake", imageKind: "moment", message: "Moment draft ready.", proposal }),
        });
    });

    await page.getByRole("textbox", { name: "Message" }).evaluate((element) => {
        const transfer = new DataTransfer();
        const image = Uint8Array.from(
            atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/QioAAAAASUVORK5CYII="),
            (character) => character.charCodeAt(0),
        );
        transfer.items.add(new File([image], "cinema.png", { type: "image/png" }));
        element.dispatchEvent(
            new ClipboardEvent("paste", {
                bubbles: true,
                cancelable: true,
                clipboardData: transfer,
            }),
        );
    });

    await expect(page.getByRole("img", { name: "Attached photo" })).toBeVisible();
    await page.getByRole("textbox", { name: "Message" }).fill("Nay đi xem phim 200k");
    await expect(page.getByRole("img", { name: "Attached photo" })).toBeVisible();
    expect(imageRequestBody).toBe("");

    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByText("Moment draft ready.")).toBeVisible();
    expect(imageRequestBody).toContain("Nay đi xem phim 200k");
    expect(imageRequestBody).toContain("cinema.png");
    expect(imageRequestKey).toBeTruthy();
});

test("chat message timeout displays error with safe retry guidance and resends with same idempotency key", async ({ page }) => {
    const requestKeys: string[] = [];

    await openChat(page);
    await page.route("**/api/chat/messages", async (route) => {
        requestKeys.push(route.request().headers()["idempotency-key"]);
        if (requestKeys.length === 1) {
            await route.fulfill({
                status: 503,
                contentType: "application/json",
                body: JSON.stringify({ error: "Gemini is unreachable after retrying temporary failures" }),
            });
            return;
        }
        await route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({
                kind: "intake",
                message: "Draft ready for review.",
                proposals: [proposal],
                errors: [],
            }),
        });
    });

    const messageBox = page.getByRole("textbox", { name: "Message" });
    await messageBox.fill("Mua banh mi 25000");
    await page.getByRole("button", { name: "Send" }).click();

    await expect(page.getByText(/Gemini is unreachable after retrying temporary failures/)).toBeVisible();
    await expect(page.getByText(/Your message is back in the composer — send again to retry safely\./)).toBeVisible();
    await expect(messageBox).toHaveValue("Mua banh mi 25000");

    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByRole("button", { name: "Confirm" })).toHaveCount(1);

    expect(requestKeys).toHaveLength(2);
    expect(requestKeys[0]).toBeTruthy();
    expect(requestKeys[1]).toBe(requestKeys[0]);
});

test("image intake timeout displays error with safe retry guidance and resends with same idempotency key", async ({ page }) => {
    const requestKeys: string[] = [];

    await openChat(page);
    await page.route("**/api/chat/image-intake", async (route) => {
        requestKeys.push(route.request().headers()["idempotency-key"]);
        if (requestKeys.length === 1) {
            await route.fulfill({
                status: 503,
                contentType: "application/json",
                body: JSON.stringify({ error: "Gemini is unreachable after retrying temporary failures" }),
            });
            return;
        }
        await route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({
                kind: "image_intake",
                imageKind: "receipt",
                message: "Receipt preview ready.",
                proposal,
            }),
        });
    });

    const messageBox = page.getByRole("textbox", { name: "Message" });
    await messageBox.evaluate((element) => {
        const transfer = new DataTransfer();
        const image = Uint8Array.from(
            atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/QioAAAAASUVORK5CYII="),
            (character) => character.charCodeAt(0),
        );
        transfer.items.add(new File([image], "receipt.png", { type: "image/png" }));
        element.dispatchEvent(
            new ClipboardEvent("paste", {
                bubbles: true,
                cancelable: true,
                clipboardData: transfer,
            }),
        );
    });

    await expect(page.getByRole("img", { name: "Attached photo" })).toBeVisible();
    await messageBox.fill("Receipt caption");
    await page.getByRole("button", { name: "Send" }).click();

    await expect(page.getByText(/Gemini is unreachable after retrying temporary failures/)).toBeVisible();
    await expect(page.getByText(/The photo is back in the composer — send again to retry safely\./)).toBeVisible();
    await expect(page.locator("form").getByRole("img", { name: "Attached photo" })).toBeVisible();
    await expect(messageBox).toHaveValue("Receipt caption");

    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByText("Receipt preview ready.")).toBeVisible();

    expect(requestKeys).toHaveLength(2);
    expect(requestKeys[0]).toBeTruthy();
    expect(requestKeys[1]).toBe(requestKeys[0]);
});

test("chat sidebar lists previous chats and toggles collapse", async ({ page }) => {
    await page.route("**/api/auth/me", (route) =>
        route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ username: "owner" }),
        }),
    );
    await page.route("**/api/chats", (route) =>
        route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({
                items: [
                    { id: "chat-123", title: "Cà phê sáng nay", createdAt: "2026-11-16T08:00:00Z" },
                    { id: "chat-456", title: "Tiền phòng trọ", createdAt: "2026-11-15T10:00:00Z" },
                ],
            }),
        }),
    );
    await page.route("**/api/proposals", (route) =>
        route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({ items: [] }),
        }),
    );
    await page.route("**/api/reports/dashboard?period=**", (route) =>
        route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({
                start: "2026-11-01",
                end: "2026-11-30",
                totals: { income: "0", expense: "0" },
                days: [],
                categories: {},
                balance: { income: "0", expense: "0" },
            }),
        }),
    );

    await page.goto("/chat");
    const sidebar = page.getByRole("complementary", { name: "Chat history" });
    await expect(sidebar).toBeVisible();
    await expect(sidebar.getByText("Cà phê sáng nay")).toBeVisible();
    await expect(sidebar.getByText("Tiền phòng trọ")).toBeVisible();

    await expect(sidebar.getByText("Where My Buck Go")).toHaveCount(0);
    await expect(sidebar.getByRole("button", { name: "Collapse sidebar" })).toHaveCount(0);

    await page.getByRole("button", { name: "Collapse sidebar" }).click();
    await expect(sidebar).toHaveClass(/lg:w-0/);

    await page.getByRole("button", { name: "Open sidebar" }).click();
    await expect(sidebar).not.toHaveClass(/lg:w-0/);

    await sidebar.getByRole("button", { name: "New conversation" }).click();
    await expect(page).toHaveURL(/\/chat$/);
});

test("draft fields auto-expand when required fields are missing and save before confirming", async ({ page }) => {
    const draft = { ...proposal, amount: "42000", description: "ăn hủ tiếu", occurredDate: null, canConfirm: false };
    let amendBody: Record<string, unknown> | null = null;
    let confirmedVersion: unknown = null;

    await openChat(page);
    await page.route("**/api/chat/messages", (route) =>
        route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({ kind: "intake", message: "Draft ready.", proposals: [draft], errors: [] }),
        }),
    );
    await page.route("**/api/proposals/proposal-test-1", async (route) => {
        amendBody = route.request().postDataJSON();
        await route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({
                ...draft,
                version: 2,
                amount: "45000",
                category: "shopping",
                occurredDate: "2026-11-12",
                occurredTime: "19:00",
                period: null,
                timeSource: "explicit",
                canConfirm: true,
            }),
        });
    });
    await page.route("**/api/proposals/proposal-test-1/confirm", async (route) => {
        confirmedVersion = route.request().postDataJSON().expectedVersion;
        await route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({
                proposal: { ...draft, version: 3, state: "confirmed" },
                transaction: {
                    id: "t1",
                    version: 1,
                    deleted: false,
                    amount: "45000",
                    currency: "VND",
                    direction: "expense",
                    description: "ăn hủ tiếu",
                    category: "shopping",
                    occurredDate: "2026-11-12",
                    occurredTime: "19:00",
                    period: null,
                    timeSource: "explicit",
                },
            }),
        });
    });

    await page.getByRole("textbox", { name: "Message" }).fill("ăn hủ tiếu 42k");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByText("Select a date to confirm.")).toBeVisible();
    await page.getByLabel("Amount (VND)").fill("45.000");
    await page.getByLabel("Category").selectOption("shopping");
    await page.getByLabel("Date", { exact: true }).fill("2026-11-12");
    await page.getByLabel("Time").fill("19:00");
    await page.getByRole("button", { name: "Save & confirm" }).click();
    await expect(page.getByText("Confirmed", { exact: true })).toBeVisible();

    expect(amendBody).toMatchObject({
        expectedVersion: 1,
        amount: "45000",
        category: "shopping",
        occurredDate: "2026-11-12",
        occurredTime: "19:00",
        period: null,
        description: "ăn hủ tiếu",
        direction: "expense",
    });
    expect(confirmedVersion).toBe(2);
});

test("a follow-up message sends pending drafts and replaces the revised card", async ({ page }) => {
    const draft = { ...proposal, description: "ăn hủ tiếu", occurredDate: null, canConfirm: false };
    const bodies: Record<string, unknown>[] = [];

    await openChat(page);
    await page.route("**/api/chat/messages", async (route) => {
        const body = route.request().postDataJSON();
        bodies.push(body);
        const response =
            bodies.length === 1
                ? { kind: "intake", message: "Đã tạo bản nháp.", proposals: [draft], errors: [] }
                : {
                      kind: "intake",
                      message: "Đã cập nhật bản nháp.",
                      revisedProposalIds: [draft.id],
                      errors: [],
                      proposals: [{ ...draft, version: 2, occurredDate: "2026-11-12", occurredTime: "19:00", canConfirm: true }],
                  };
        await route.fulfill({ contentType: "application/json", body: JSON.stringify(response) });
    });

    const composer = page.getByRole("textbox", { name: "Message" });
    await composer.fill("ăn hủ tiếu 42k");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByText("Đã tạo bản nháp.")).toBeVisible();
    await composer.fill("tối qua 7h");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByText("Đã cập nhật bản nháp.")).toBeVisible();

    expect(bodies[0].pendingProposalIds).toBeUndefined();
    expect(bodies[1].pendingProposalIds).toEqual([draft.id]);
    const history = bodies[1].history as { role: string; text: string }[];
    expect(history[1].text).toContain(`[Draft ${draft.id}] ăn hủ tiếu`);
    await expect(page.locator("article")).toHaveCount(1);
    await expect(page.getByText("2026-11-12 · 19:00")).toBeVisible();
    await page.getByRole("button", { name: "Edit" }).click();
    await expect(page.getByLabel("Date", { exact: true })).toHaveValue("2026-11-12");
});

test("starter questions show only on a new, empty chat and send when picked", async ({ page }) => {
    const sent: string[] = [];
    await openChat(page);
    await page.route("**/api/chat/messages", async (route) => {
        sent.push(route.request().postDataJSON().text);
        await route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({
                kind: "qa",
                queryMode: "summary",
                suggestDetails: true,
                message: "This month: +1.000.000 ₫ In, −250.000 ₫ Out (Net +750.000 ₫).",
                start: "2026-11-01",
                end: "2026-11-30",
            }),
        });
    });

    const starters = page.getByRole("navigation", { name: "Quick prompts" });
    await expect(starters.getByRole("button")).toHaveCount(4);
    await starters.getByRole("button", { name: /How is my cashflow this month\?/ }).click();

    await expect(page.getByText("This month: +1.000.000 ₫ In, −250.000 ₫ Out (Net +750.000 ₫).")).toBeVisible();
    expect(sent).toEqual(["How is my cashflow this month?"]);
    await expect(starters).toHaveCount(0);
});

test("markdown bold in replies renders as strong text, not asterisks", async ({ page }) => {
    await openChat(page);
    await page.route("**/api/chat/messages", (route) =>
        route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({
                kind: "qa",
                start: "2026-11-16",
                end: "2026-11-22",
                message: "Tuần này bạn đã chi **450.000 ₫**.\n\n| Mô tả | Số tiền |\n|---|---|\n| **Phở** | **-45.000 ₫** |",
            }),
        }),
    );
    await page.getByRole("textbox", { name: "Message" }).fill("Tuần này tôi chi bao nhiêu?");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.locator("strong", { hasText: "450.000 ₫" })).toBeVisible();
    await expect(page.locator("td strong", { hasText: "Phở" })).toBeVisible();
    await expect(page.getByRole("cell", { name: "-45.000 ₫" })).toBeVisible();
    await expect(page.getByText(/\*\*/)).toHaveCount(0);
});

test("summary-first Q&A offers Show details chip and detail response opens inline moment flashback", async ({ page }) => {
    const sentMessages: string[] = [];
    await openChat(page);
    await page.route("**/api/evidence/ev-cinema-1", (route) =>
        route.fulfill({
            status: 200,
            contentType: "image/png",
            body: Buffer.from(TINY_PNG),
        }),
    );
    await page.route("**/api/chat/messages", async (route) => {
        const text = route.request().postDataJSON().text as string;
        sentMessages.push(text);
        if (sentMessages.length === 1) {
            await route.fulfill({
                contentType: "application/json",
                body: JSON.stringify({
                    kind: "qa",
                    queryMode: "summary",
                    suggestDetails: true,
                    message: "You spent **200.000 ₫** on entertainment this week. Would you like to see the details?",
                    start: "2026-11-16",
                    end: "2026-11-22",
                }),
            });
            return;
        }
        await route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({
                kind: "qa",
                queryMode: "detail",
                suggestDetails: false,
                message: "Here is your entertainment entry from this week:",
                referencedTransactions: [
                    {
                        id: "tx-cinema-1",
                        version: 1,
                        deleted: false,
                        amount: "200000",
                        currency: "VND",
                        direction: "expense",
                        description: "Cinema with friends",
                        category: "entertainment",
                        occurredDate: "2026-11-18",
                        occurredTime: "20:15",
                        period: null,
                        timeSource: "message",
                        evidenceIds: ["ev-cinema-1"],
                        evidence: [
                            {
                                id: "ev-cinema-1",
                                kind: "image",
                                mimeType: "image/png",
                                imageKind: "moment",
                            },
                        ],
                    },
                ],
            }),
        });
    });

    await page.getByRole("textbox", { name: "Message" }).fill("How much did I spend on entertainment this week?");
    await page.getByRole("button", { name: "Send" }).click();

    const showDetailsBtn = page.getByRole("button", { name: "Show details" });
    await expect(showDetailsBtn).toBeVisible();
    await showDetailsBtn.click();

    expect(sentMessages).toEqual(["How much did I spend on entertainment this week?", "Show details"]);
    const momentCard = page.getByRole("button", { name: /Moment.*Cinema with friends/i });
    await expect(momentCard).toBeVisible();
    await momentCard.click();

    const lightbox = page.getByRole("dialog", { name: "Moment: Cinema with friends" });
    await expect(lightbox).toBeVisible();
    await expect(lightbox).toContainText("−200.000 ₫");
    await page.keyboard.press("Escape");
    await expect(lightbox).toHaveCount(0);
});
