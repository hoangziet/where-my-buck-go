import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

const original = {
    id: "transaction-test-1",
    version: 1,
    deleted: false,
    amount: "17500",
    currency: "VND",
    direction: "expense",
    description: "Coffee",
    category: "food_drink",
    occurredDate: "2026-11-12",
    occurredTime: "08:30",
    period: null,
    timeSource: "explicit",
};

const TINY_PNG = Uint8Array.from(
    atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/QioAAAAASUVORK5CYII="),
    (character) => character.charCodeAt(0),
);

function proposal(operation: "edit" | "delete" | "undo", overrides: Record<string, unknown> = {}) {
    return {
        id: `proposal-${operation}`,
        version: 1,
        state: "draft",
        operation,
        targetId: original.id,
        baseVersion: original.version,
        resultDeleted: operation === "delete",
        amount: original.amount,
        currency: original.currency,
        direction: original.direction,
        description: original.description,
        category: original.category,
        occurredDate: original.occurredDate,
        occurredTime: original.occurredTime,
        period: original.period,
        timeSource: original.timeSource,
        canConfirm: true,
        confirmedTransactionId: null,
        evidenceIds: [],
        ...overrides,
    };
}

async function openTransactions(
    page: import("@playwright/test").Page,
    transactions: Record<string, unknown>[] = [original],
) {
    await page.route("**/api/auth/me", (route) =>
        route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({ username: "owner" }),
        }),
    );
    await page.route("**/api/transactions", (route) =>
        route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({ items: transactions }),
        }),
    );
    await page.route("**/api/proposals", (route) =>
        route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({ items: [] }),
        }),
    );
    await page.goto("/transactions");
    await expect(page.getByRole("heading", { name: "Activity" })).toBeVisible();
    await expect(page.getByRole("row", { name: /Coffee/ })).toBeVisible();
}

test("loads older activity without duplicating entries", async ({ page }) => {
    await page.route("**/api/auth/me", (route) =>
        route.fulfill({ contentType: "application/json", body: JSON.stringify({ username: "owner" }) }),
    );
    await page.route("**/api/proposals", (route) =>
        route.fulfill({ contentType: "application/json", body: JSON.stringify({ items: [] }) }),
    );
    await page.route("**/api/transactions*", (route) => {
        const older = new URL(route.request().url()).searchParams.get("cursor") === "older-page";
        return route.fulfill({
            contentType: "application/json",
            body: JSON.stringify(older
                ? { items: [original, { ...original, id: "older-entry", description: "Older coffee" }] }
                : { items: [original], nextCursor: "older-page" }),
        });
    });
    await page.goto("/transactions");
    await expect(page.getByRole("button", { name: "Load older entries" })).toBeVisible();
    await page.getByRole("button", { name: "Load older entries" }).click();
    await expect(page.getByRole("row", { name: /Older coffee/ })).toBeVisible();
    await expect(page.getByRole("row", { name: /coffee/i })).toHaveCount(2);
    await expect(page.getByRole("button", { name: "Load older entries" })).toHaveCount(0);
});

test("mutations read the secure production CSRF cookie", async ({ page }) => {
    await page.addInitScript(() => {
        Object.defineProperty(document, "cookie", {
            configurable: true,
            get: () => "__Host-wmbg_csrf=production-csrf-token",
        });
    });

    await openTransactions(page);
    let csrfHeader = "";
    await page.route("**/api/proposals/changes", async (route) => {
        csrfHeader = (await route.request().allHeaders())["x-csrf-token"] ?? "";
        await route.fulfill({
            contentType: "application/json",
            body: JSON.stringify(proposal("edit")),
        });
    });

    await page.getByRole("button", { name: "Edit entry" }).click();
    await page.getByRole("button", { name: "Review changes" }).click();
    await expect(page.getByRole("dialog", { name: "Confirm changes" })).toBeVisible();
    expect(csrfHeader).toBe("production-csrf-token");
});

test("type and category filters scope the CSV export and formula-like text stays inert", async ({ page }) => {
    const formulaText = { ...original, id: "transaction-formula", description: "=SUM(1,1)" };
    const income = {
        ...original,
        id: "transaction-income",
        direction: "income",
        amount: "5000000",
        description: "Salary",
        category: "income",
    };

    await openTransactions(page, [original, formulaText, income]);
    await page.getByRole("tab", { name: "Money Out" }).click();
    await page.getByRole("group", { name: "Category" }).getByRole("button", { name: "Food & Drink" }).click();
    await expect(page.locator("section[aria-label='Filtered cashflow summary']")).toContainText("Net (2)");

    const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("button", { name: "Export CSV" }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^transactions-\d{4}-\d{2}-\d{2}\.csv$/);
    const path = await download.path();
    if (!path) throw new Error("CSV download did not produce a file");
    const csv = await readFile(path, "utf8");

    expect(csv).toContain("Coffee");
    expect(csv).toContain('"\t=SUM(1,1)"');
    expect(csv).not.toContain("Salary");
});

test("edit creates a preview and waits for explicit confirmation", async ({ page }) => {
    let confirmRequests = 0;
    let changeBody: Record<string, unknown> | undefined;

    await openTransactions(page);
    await page.route("**/api/proposals/changes", async (route) => {
        changeBody = route.request().postDataJSON();
        await route.fulfill({
            contentType: "application/json",
            body: JSON.stringify(proposal("edit", { amount: "20000", description: "Coffee and pastry" })),
        });
    });
    await page.route("**/api/proposals/proposal-edit/confirm", async (route) => {
        confirmRequests += 1;
        await route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({
                proposal: proposal("edit", { state: "confirmed", amount: "20000", description: "Coffee and pastry" }),
                transaction: { ...original, version: 2, amount: "20000", description: "Coffee and pastry" },
            }),
        });
    });

    await page.getByRole("button", { name: "Edit entry" }).click();
    await page.getByLabel("Description").fill("Coffee and pastry");
    await page.getByLabel("Amount (VND)").fill("20000");
    await page.getByRole("button", { name: "Review changes" }).click();

    await expect(page.getByRole("dialog", { name: "Confirm changes" })).toBeVisible();
    await expect(page.getByText("Coffee and pastry", { exact: true })).toBeVisible();
    expect(changeBody?.operation).toBe("edit");
    expect(confirmRequests).toBe(0);

    await page.getByRole("button", { name: "Confirm edit" }).click();
    await expect(page.getByRole("row", { name: /Coffee and pastry/ })).toBeVisible();
    expect(confirmRequests).toBe(1);
});

test("a stale version conflict on confirm refreshes the list instead of applying blindly", async ({ page }) => {
    let transactionsRequests = 0;

    await openTransactions(page);
    await page.route("**/api/transactions", async (route) => {
        transactionsRequests += 1;
        await route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({
                items: [{ ...original, amount: "99000", description: "Coffee (edited on another device)" }],
            }),
        });
    });
    await page.route("**/api/proposals/changes", async (route) => {
        await route.fulfill({
            contentType: "application/json",
            body: JSON.stringify(proposal("edit", { amount: "20000", description: "Coffee and pastry" })),
        });
    });
    await page.route("**/api/proposals/proposal-edit/confirm", async (route) => {
        await route.fulfill({
            status: 409,
            contentType: "application/json",
            body: JSON.stringify({ error: "Version conflict" }),
        });
    });

    await page.getByRole("button", { name: "Edit entry" }).click();
    await page.getByLabel("Description").fill("Coffee and pastry");
    await page.getByLabel("Amount (VND)").fill("20000");
    await page.getByRole("button", { name: "Review changes" }).click();
    await expect(page.getByRole("dialog", { name: "Confirm changes" })).toBeVisible();

    await page.getByRole("button", { name: "Confirm edit" }).click();

    await expect(
        page.getByText("This entry changed somewhere else, so the list was reloaded. Please try again."),
    ).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("row", { name: /Coffee \(edited on another device\)/ })).toBeVisible();
    expect(transactionsRequests).toBe(1);
});

test("delete and undo each require their own explicit confirmation", async ({ page }) => {
    let confirmRequests = 0;
    const confirmOperation: string[] = [];

    await openTransactions(page);
    await page.route("**/api/proposals/changes", async (route) => {
        const body = route.request().postDataJSON();
        const operation = body.operation as "delete" | "undo";
        await route.fulfill({
            contentType: "application/json",
            body: JSON.stringify(proposal(operation)),
        });
    });
    await page.route("**/api/proposals/proposal-delete/confirm", async (route) => {
        confirmRequests += 1;
        confirmOperation.push("delete");
        await route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({
                proposal: proposal("delete", { state: "confirmed" }),
                transaction: { ...original, version: 2, deleted: true },
            }),
        });
    });
    await page.route("**/api/proposals/proposal-undo/confirm", async (route) => {
        confirmRequests += 1;
        confirmOperation.push("undo");
        await route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({
                proposal: proposal("undo", { state: "confirmed", resultDeleted: false }),
                transaction: { ...original, version: 3, deleted: false },
            }),
        });
    });
    await page.route(`**/api/transactions/${original.id}`, async (route) => {
        await route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({ ...original, version: 3, deleted: false }),
        });
    });

    await page.getByRole("button", { name: "Delete entry" }).click();
    const deleteDialog = page.getByRole("dialog", { name: "Delete entry?" });
    await expect(deleteDialog).toBeVisible();
    expect(confirmRequests).toBe(0);
    await deleteDialog.getByRole("button", { name: "Delete entry" }).click();
    await expect(page.getByText("Deleted “Coffee”")).toBeVisible();
    await expect(page.getByRole("row", { name: /Coffee/ })).toHaveCount(0);
    expect(confirmRequests).toBe(1);

    await page.getByRole("button", { name: "Undo" }).click();
    const restoreDialog = page.getByRole("dialog", { name: "Restore entry?" });
    await expect(restoreDialog).toBeVisible();
    expect(confirmRequests).toBe(1);
    await restoreDialog.getByRole("button", { name: "Restore entry" }).click();
    await expect(page.getByRole("row", { name: /Coffee/ })).toBeVisible();
    expect(confirmRequests).toBe(2);
    expect(confirmOperation).toEqual(["delete", "undo"]);
});

test("columns sort like a spreadsheet and range filters narrow the list", async ({ page }) => {
    const rows = [
        original,
        {
            ...original,
            id: "t-2",
            description: "Salary",
            direction: "income",
            category: "income",
            amount: "9000000",
            occurredDate: "2026-11-10",
        },
        { ...original, id: "t-3", description: "Bánh mì", amount: "25000", occurredDate: "2026-11-14" },
    ];
    await openTransactions(page, rows);
    const descriptions = () => page.locator("table tbody tr td:nth-child(2)").allTextContents();

    expect(await descriptions()).toEqual(["Bánh mì", "Coffee", "Salary"]);
    await page.getByRole("button", { name: "Amount" }).click();
    expect(await descriptions()).toEqual(["Salary", "Coffee", "Bánh mì"]);
    await expect(page.getByRole("columnheader", { name: "Amount" })).toHaveAttribute("aria-sort", "descending");
    await page.getByRole("button", { name: "Amount" }).click();
    expect(await descriptions()).toEqual(["Bánh mì", "Coffee", "Salary"]);
    await page.getByRole("button", { name: "Description" }).click();
    expect(await descriptions()).toEqual(["Bánh mì", "Coffee", "Salary"]);
    await page.getByRole("button", { name: "Description" }).click();
    expect(await descriptions()).toEqual(["Salary", "Coffee", "Bánh mì"]);

    await page.getByLabel("From date").first().fill("2026-11-11");
    expect(await descriptions()).toEqual(["Coffee", "Bánh mì"]);
    await page.getByLabel("Minimum amount").first().fill("20000");
    expect(await descriptions()).toEqual(["Bánh mì"]);
    const summaryStrip = page.locator("section[aria-label='Filtered cashflow summary']");
    await expect(summaryStrip).toContainText("Net (1)");
    await expect(summaryStrip).toContainText("−25.000 ₫");
    await page.getByRole("button", { name: "Reset" }).first().click();
    expect(await descriptions()).toHaveLength(3);
});

test("add entry opens a manual form that saves and confirms without AI", async ({ page }) => {
    let created: Record<string, unknown> | null = null;
    let confirmed: Record<string, unknown> | null = null;
    await openTransactions(page);
    await page.route("**/api/proposals", async (route) => {
        if (route.request().method() !== "POST") return route.fallback();
        created = route.request().postDataJSON();
        await route.fulfill({
            status: 201,
            contentType: "application/json",
            body: JSON.stringify({
                ...proposal("edit"),
                id: "proposal-new",
                operation: "create",
                targetId: null,
                baseVersion: null,
            }),
        });
    });
    await page.route("**/api/proposals/proposal-new/confirm", async (route) => {
        confirmed = route.request().postDataJSON();
        await route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({
                proposal: { ...proposal("edit"), id: "proposal-new", state: "confirmed" },
                transaction: {
                    ...original,
                    id: "t-new",
                    description: "Phở bò",
                    amount: "55000",
                    occurredDate: "2026-11-15",
                    occurredTime: "12:15",
                },
            }),
        });
    });

    await page.getByRole("button", { name: "Add entry" }).first().click();
    const form = page.getByRole("heading", { name: "Add entry" }).locator("..");
    await form.getByLabel("Description").fill("Phở bò");
    await form.getByLabel("Amount (VND)").fill("55000");
    await form.getByLabel("Date").fill("2026-11-15");
    await form.getByLabel("Time").fill("12:15");
    await form.getByRole("button", { name: "Save entry" }).click();

    await expect(page.getByRole("row", { name: /Phở bò/ })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Add entry" })).toHaveCount(0);
    expect(created).toMatchObject({
        expectedVersion: 0,
        amount: "55000",
        currency: "VND",
        direction: "expense",
        description: "Phở bò",
        category: "food_drink",
        occurredDate: "2026-11-15",
        occurredTime: "12:15",
        period: null,
    });
    expect(confirmed).toEqual({ expectedVersion: 1 });
});

test("moments view filters moment photos vs receipts and navigates flashback lightbox", async ({ page }) => {
    const momentTx = {
        ...original,
        id: "tx-moment-1",
        description: "Cinema night with friends",
        category: "entertainment",
        amount: "200000",
        occurredDate: "2026-11-18",
        occurredTime: "20:00",
        evidenceIds: ["ev-moment-1"],
        evidence: [{ id: "ev-moment-1", kind: "image", mimeType: "image/png", imageKind: "moment" }],
    };
    const receiptTx = {
        ...original,
        id: "tx-receipt-1",
        description: "Convenience store slip",
        category: "shopping",
        amount: "45000",
        occurredDate: "2026-11-17",
        occurredTime: "14:00",
        evidenceIds: ["ev-receipt-1"],
        evidence: [{ id: "ev-receipt-1", kind: "image", mimeType: "image/png", imageKind: "receipt" }],
    };

    await page.route("**/api/evidence/**", (route) =>
        route.fulfill({
            status: 200,
            contentType: "image/png",
            body: Buffer.from(TINY_PNG),
        }),
    );

    await openTransactions(page, [original, momentTx, receiptTx]);
    await page.getByRole("group", { name: "Activity view mode" }).getByRole("button", { name: "Moments" }).click();

    const momentsSection = page.locator("section[aria-label='Moments timeline']");
    await expect(momentsSection).toBeVisible();
    await expect(momentsSection.getByText("Cinema night with friends")).toBeVisible();
    await expect(momentsSection.getByText("Convenience store slip")).toHaveCount(0);

    await momentsSection.getByLabel("Include receipts").check();
    await expect(momentsSection.getByText("Convenience store slip")).toBeVisible();

    await momentsSection.locator("article").first().locator("button").first().click();
    const firstLightbox = page.getByRole("dialog", { name: "Moment: Cinema night with friends" });
    await expect(firstLightbox).toBeVisible();
    await expect(firstLightbox).toContainText("1 / 2");

    await page.keyboard.press("ArrowRight");
    const secondLightbox = page.getByRole("dialog", { name: "Moment: Convenience store slip" });
    await expect(secondLightbox).toBeVisible();
    await expect(secondLightbox).toContainText("2 / 2");

    await page.keyboard.press("Escape");
    await expect(secondLightbox).toHaveCount(0);
});
