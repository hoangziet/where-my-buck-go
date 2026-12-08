import { expect, test, type Page } from "@playwright/test";

const SALARY_TX = {
    id: "tx-salary",
    version: 1,
    amount: "50000000",
    currency: "VND",
    direction: "income",
    category: "salary",
    description: "December payroll",
    occurredDate: "2026-12-01",
    occurredTime: "09:00",
    evidenceIds: [],
};
const COFFEE_TX = {
    ...SALARY_TX,
    id: "tx-coffee",
    amount: "45000",
    direction: "expense",
    category: "food_drink",
    description: "Morning coffee",
};

async function mockSalaryApi(page: Page, options: { pendingDrafts?: unknown[] } = {}) {
    const state = { pinSet: false, pin: "", unlockedUntil: null as string | null };
    const status = () => ({ salaryPinSet: state.pinSet, salaryUnlockedUntil: state.unlockedUntil });
    const unlock = () => {
        state.unlockedUntil = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    };

    await page.route("**/api/auth/me", (route) =>
        route.fulfill({ contentType: "application/json", body: JSON.stringify({ username: "owner", ...status() }) }),
    );
    await page.route("**/api/settings/telegram", (route) =>
        route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({ connected: false, botUsername: null, paired: false }),
        }),
    );
    await page.route("**/api/salary/pin", async (route) => {
        const body = JSON.parse(route.request().postData() || "{}");
        state.pinSet = true;
        state.pin = body.pin;
        state.unlockedUntil = null;
        await route.fulfill({ contentType: "application/json", body: JSON.stringify(status()) });
    });
    await page.route("**/api/salary/unlock", async (route) => {
        const body = JSON.parse(route.request().postData() || "{}");
        if (body.pin !== state.pin) {
            await route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "Wrong PIN" }) });
            return;
        }
        unlock();
        await route.fulfill({ contentType: "application/json", body: JSON.stringify(status()) });
    });
    await page.route("**/api/salary/lock", async (route) => {
        state.unlockedUntil = null;
        await route.fulfill({ contentType: "application/json", body: JSON.stringify(status()) });
    });
    await page.route("**/api/transactions", (route) =>
        route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({ items: state.unlockedUntil ? [SALARY_TX, COFFEE_TX] : [COFFEE_TX] }),
        }),
    );
    await page.route("**/api/proposals", (route) =>
        route.fulfill({ contentType: "application/json", body: JSON.stringify({ items: options.pendingDrafts ?? [] }) }),
    );
    return state;
}

test("settings no longer has a salary toggle", async ({ page }) => {
    await mockSalaryApi(page);
    await page.goto("/settings");
    await expect(page.getByRole("heading", { name: "Telegram bot" })).toBeVisible();
    await expect(page.getByText("Salary privacy")).toHaveCount(0);
    await expect(page.getByRole("switch", { name: "Enable salary mode" })).toHaveCount(0);
});

test("salary chip asks for a PIN before showing salary entries", async ({ page }) => {
    const state = await mockSalaryApi(page);
    await page.goto("/transactions");

    await expect(page.getByRole("tab", { name: "Money Out" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Pending" })).toHaveCount(0);
    await expect(page.getByText("Morning coffee").first()).toBeVisible();
    await expect(page.getByText("December payroll")).toHaveCount(0);

    // First use: the locked chip offers to create a PIN, then unlocks and filters to Salary.
    await page.getByRole("group", { name: "Category" }).getByRole("button", { name: "Salary" }).click();
    const dialog = page.getByRole("dialog", { name: "Create a salary PIN" });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel("New PIN", { exact: true }).fill("24a6810");
    await expect(dialog.getByLabel("New PIN", { exact: true })).toHaveValue("246810");
    await dialog.getByLabel("Repeat new PIN").fill("246810");
    await dialog.getByRole("button", { name: "Save PIN and unlock" }).click();
    await expect(dialog).toHaveCount(0);
    expect(state.pin).toBe("246810");

    await expect(page.getByText("December payroll").first()).toBeVisible();
    await expect(page.getByText("Morning coffee")).toHaveCount(0);
    await expect(page.getByText(/Salary is visible/)).toBeVisible();

    // Locking hides salary again and the filter falls back to all categories.
    await page.getByRole("button", { name: "Lock now" }).click();
    await expect(page.getByText(/Salary is visible/)).toHaveCount(0);
    await expect(page.getByText("December payroll")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "All categories" })).toHaveAttribute("aria-pressed", "true");

    // A wrong PIN keeps it locked; the right one opens it.
    await page.getByRole("group", { name: "Category" }).getByRole("button", { name: "Salary" }).click();
    const unlockDialog = page.getByRole("dialog", { name: "Unlock salary" });
    await unlockDialog.getByLabel("PIN", { exact: true }).fill("000000");
    await unlockDialog.getByRole("button", { name: "Unlock" }).click();
    await expect(unlockDialog.getByRole("alert")).toHaveText("Wrong PIN");
    await unlockDialog.getByLabel("PIN", { exact: true }).fill("246810");
    await unlockDialog.getByRole("button", { name: "Unlock" }).click();
    await expect(page.getByText("December payroll").first()).toBeVisible();
});

test("pending entries show as a badge at the top", async ({ page }) => {
    await mockSalaryApi(page, {
        pendingDrafts: [{
            id: "draft-1",
            version: 1,
            state: "draft",
            amount: "55000",
            currency: "VND",
            direction: "expense",
            category: "food_drink",
            description: "Pho bo",
            occurredDate: "2026-12-08",
            occurredTime: "12:00",
            evidenceIds: [],
        }],
    });
    await page.goto("/transactions");
    const badge = page.getByRole("button", { name: "1 waiting for confirmation" });
    await expect(badge).toBeVisible();
    await badge.click();
    await expect(page.getByRole("region", { name: "Pending entries" })).toBeVisible();
    await page.getByRole("button", { name: "Back to activity" }).click();
    await expect(page.getByText("Morning coffee").first()).toBeVisible();
});

async function createPinAndUnlock(page: Page) {
    await page.getByRole("group", { name: "Category" }).getByRole("button", { name: "Salary" }).click();
    const dialog = page.getByRole("dialog", { name: "Create a salary PIN" });
    await dialog.getByLabel("New PIN", { exact: true }).fill("246810");
    await dialog.getByLabel("Repeat new PIN").fill("246810");
    await dialog.getByRole("button", { name: "Save PIN and unlock" }).click();
    await expect(page.getByText("December payroll").first()).toBeVisible();
}

test("salary locks again when leaving Activity", async ({ page }) => {
    const state = await mockSalaryApi(page);
    await page.route("**/api/reports/**", (route) => route.fulfill({ status: 404, body: "{}" }));
    await page.goto("/transactions");
    await createPinAndUnlock(page);

    const lockRequest = page.waitForResponse((res) => res.url().includes("/api/salary/lock"));
    await page.getByRole("link", { name: "Overview" }).first().click();
    await lockRequest;
    expect(state.unlockedUntil).toBeNull();
});

test("salary locks again when the browser tab is hidden", async ({ page }) => {
    const state = await mockSalaryApi(page);
    await page.goto("/transactions");
    await createPinAndUnlock(page);

    const lockRequest = page.waitForResponse((res) => res.url().includes("/api/salary/lock"));
    await page.evaluate(() => {
        Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
        document.dispatchEvent(new Event("visibilitychange"));
    });
    await lockRequest;
    await expect(page.getByText("December payroll")).toHaveCount(0);
    expect(state.unlockedUntil).toBeNull();
});

test("logging salary in chat asks for the PIN, then sends the entry again", async ({ page }) => {
    const state = await mockSalaryApi(page);
    await page.route("**/api/chats", (route) =>
        route.fulfill({ contentType: "application/json", body: JSON.stringify({ items: [] }) }),
    );
    await page.route("**/api/reports/**", (route) => route.fulfill({ status: 404, body: "{}" }));
    const sent: string[] = [];
    await page.route("**/api/chat/messages", async (route) => {
        sent.push(route.request().postDataJSON().text);
        const body = state.unlockedUntil
            ? {
                  kind: "intake",
                  message: "Draft ready for review.",
                  errors: [],
                  proposals: [{
                      id: "draft-salary", version: 1, state: "draft", operation: "create", canConfirm: true,
                      amount: "10000000", currency: "VND", direction: "income", category: "salary",
                      description: "Salary", occurredDate: "2026-12-08", occurredTime: "09:00", evidenceIds: [],
                  }],
              }
            : {
                  kind: "intake",
                  message: "Salary entries are locked. Enter your salary PIN to log this one.",
                  proposals: [],
                  errors: [{ index: 0, error: "Salary entries are locked" }],
                  salaryLocked: true,
              };
        await route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
    });

    await page.goto("/chat");
    await page.getByRole("textbox", { name: "Message" }).fill("nhận lương 10tr");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByText("Enter your salary PIN to log this one.")).toBeVisible();
    await expect(page.getByText("Entry 1: Salary entries are locked")).toHaveCount(0);

    await page.getByRole("button", { name: "Create a salary PIN" }).click();
    const dialog = page.getByRole("dialog", { name: "Create a salary PIN" });
    await dialog.getByLabel("New PIN", { exact: true }).fill("246810");
    await dialog.getByLabel("Repeat new PIN").fill("246810");
    await dialog.getByRole("button", { name: "Save PIN and unlock" }).click();

    await expect(page.getByText("Draft ready for review.")).toBeVisible();
    expect(sent).toEqual(["nhận lương 10tr", "nhận lương 10tr"]);
    await expect(page.getByRole("button", { name: "Create a salary PIN" })).toHaveCount(0);

    const lockResponse = page.waitForResponse((res) => res.url().includes("/api/salary/lock"));
    await page.getByRole("link", { name: "Activity" }).first().click();
    await lockResponse;
    expect(state.unlockedUntil).toBeNull();
});
