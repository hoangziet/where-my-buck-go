import { expect, test } from "@playwright/test";

test("owner can sign in, land on Ask, verify navigation, and sign out", async ({ page }) => {
    let authenticated = false;

    await page.route("**/api/auth/me", (route) =>
        route.fulfill({
            status: authenticated ? 200 : 401,
            contentType: "application/json",
            body: JSON.stringify(authenticated ? { username: "owner" } : { error: "Authentication required" }),
        }),
    );
    await page.route("**/api/auth/login", async (route) => {
        authenticated = true;
        await route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({ username: "owner", csrfToken: "e2e-csrf-token" }),
        });
    });
    await page.route("**/api/auth/logout", async (route) => {
        authenticated = false;
        await route.fulfill({ contentType: "application/json", body: JSON.stringify({ ok: true }) });
    });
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
                totals: { income: "500000", expense: "200000" },
                previousTotals: { income: "0", expense: "0" },
                dailyBurn: "20000",
                daysElapsed: 10,
                days: [],
                categories: {},
                balance: { income: "500000", expense: "200000" },
                recentMoments: [],
            }),
        }),
    );
    await page.route("**/api/transactions", (route) =>
        route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({ items: [] }),
        }),
    );
    await page.route("**/api/chat/pins", (route) =>
        route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({ items: [] }),
        }),
    );

    await page.goto("/login");
    await page.getByLabel("Username").fill("owner");
    await page.getByLabel("Password").fill("test-only-password");
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page).toHaveURL(/\/chat$/);
    await expect(page.getByRole("heading", { name: "Log money in or out, snap a moment, or ask anything." })).toBeVisible();
    const cashflowStrip = page.getByRole("link", { name: "This month cashflow summary" });
    await expect(cashflowStrip).toContainText("In +500.000 ₫");
    await expect(cashflowStrip).toContainText("Out −200.000 ₫");
    await expect(cashflowStrip).toContainText("Net +300.000 ₫");

    const appNavigation = page.locator("header nav[aria-label='App']");
    await expect(appNavigation).toBeVisible();
    await expect(appNavigation.getByRole("link", { name: "Ask" })).toBeVisible();
    await expect(appNavigation.getByRole("link", { name: "Overview" })).toBeVisible();
    await expect(appNavigation.getByRole("link", { name: "Activity" })).toBeVisible();

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(appNavigation).toBeHidden();
    const mobileNavigation = page.getByRole("navigation", { name: "Mobile app" });
    await expect(mobileNavigation).toBeVisible();
    await expect(mobileNavigation.getByRole("link", { name: "Ask" })).toBeVisible();
    await expect(mobileNavigation.getByRole("link", { name: "Overview" })).toBeVisible();
    await expect(mobileNavigation.getByRole("link", { name: "Activity" })).toBeVisible();
    await expect(mobileNavigation.getByRole("link", { name: "Settings" })).toBeVisible();
    await expect(page.locator("nav.fixed")).toHaveCount(1);

    await page.setViewportSize({ width: 1280, height: 720 });
    await expect(appNavigation).toBeVisible();

    await page.locator("header").first().getByRole("button", { name: "Sign out" }).click();
    await expect(page.getByLabel("Username")).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);
});

test("a 401 from a mid-session API call redirects to login with an explanation", async ({ page }) => {
    await page.route("**/api/auth/me", (route) =>
        route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ username: "owner" }),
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
    await page.route("**/api/transactions", (route) =>
        route.fulfill({
            status: 401,
            contentType: "application/json",
            body: JSON.stringify({ error: "Authentication required" }),
        }),
    );
    await page.route("**/api/chat/pins", (route) =>
        route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({ items: [] }),
        }),
    );

    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login\?expired=1$/);
    await expect(page.getByText("Your session expired. Please sign in again.")).toBeVisible();
});

test("login page shows Google sign-in option and displays errors from query params", async ({ page }) => {
    await page.route("**/api/auth/me", (route) =>
        route.fulfill({
            status: 401,
            contentType: "application/json",
            body: JSON.stringify({ error: "Authentication required" }),
        }),
    );

    await page.goto("/login?error=Google%20sign-in%20was%20cancelled%20or%20failed");
    const googleBtn = page.getByRole("link", { name: "Continue with Google" });
    await expect(googleBtn).toBeVisible();
    await expect(googleBtn).toHaveAttribute("href", "/api/auth/google");
    await expect(page.locator("p[role='alert']")).toHaveText("Google sign-in was cancelled or failed");
});

test("a transient network failure on launch retries instead of signing the owner out", async ({ page }) => {
    let sessionChecks = 0;
    await page.route("**/api/auth/me", (route) => {
        sessionChecks += 1;
        if (sessionChecks === 1) return route.abort("internetdisconnected");
        return route.fulfill({ contentType: "application/json", body: JSON.stringify({ username: "owner" }) });
    });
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
    await page.route("**/api/transactions", (route) =>
        route.fulfill({ contentType: "application/json", body: JSON.stringify({ items: [] }) }),
    );
    await page.route("**/api/chat/pins", (route) =>
        route.fulfill({ contentType: "application/json", body: JSON.stringify({ items: [] }) }),
    );

    await page.goto("/dashboard");
    await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
    await expect(page).toHaveURL(/\/dashboard$/);
    expect(sessionChecks).toBe(2);
});

test("dashboard does not show the removed useless fact widget", async ({ page }) => {
    await page.unrouteAll();
    await page.route("**/api/auth/me", (route) =>
        route.fulfill({ contentType: "application/json", body: JSON.stringify({ username: "owner" }) }),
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
    await page.route("**/api/transactions", (route) =>
        route.fulfill({ contentType: "application/json", body: JSON.stringify({ items: [] }) }),
    );
    await page.route("**/api/chat/pins", (route) =>
        route.fulfill({ contentType: "application/json", body: JSON.stringify({ items: [] }) }),
    );

    await page.goto("/dashboard");
    await expect(page.getByRole("region", { name: "Useless fact" })).toHaveCount(0);
    await expect(page.getByText("Starfish have no brains.")).toHaveCount(0);
});

test("the brand link opens the landing page, which plays the product demo video", async ({ page }) => {
    await page.route("**/api/auth/me", (route) =>
        route.fulfill({ contentType: "application/json", body: JSON.stringify({ username: "owner" }) }),
    );
    await page.route("**/api/transactions", (route) =>
        route.fulfill({ contentType: "application/json", body: JSON.stringify({ items: [] }) }),
    );
    await page.route("**/api/proposals", (route) =>
        route.fulfill({ contentType: "application/json", body: JSON.stringify({ items: [] }) }),
    );
    await page.goto("/transactions");
    await page.getByRole("banner").getByRole("link", { name: "Where My Buck Go" }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("link", { name: "Open app" })).toHaveCount(3);
    await expect(page.getByRole("link", { name: "Sign in" })).toHaveCount(0);
    const video = page.locator("video");
    await expect(video).toHaveAttribute("poster", "/demo-poster.jpg");
    await expect(video.locator("source")).toHaveAttribute("src", "/demo.mp4");
    const response = await page.request.get("/demo.mp4");
    expect(response.ok()).toBe(true);
    expect(response.headers()["content-type"]).toContain("video/mp4");
});

test("landing page displays cashflow Q&A preview and opens guarded SQL dialog", async ({ page }) => {
    await page.goto("/");
    const preview = page.locator("#answers");
    await expect(preview).toBeVisible();
    await expect(preview.getByText("“How much did I spend this week?”")).toBeVisible();
    await expect(preview.getByText("345.000 ₫")).toBeVisible();

    const viewSqlButton = preview.getByRole("button", { name: /Inspect generated SQL/i });
    await expect(viewSqlButton).toBeVisible();
    await viewSqlButton.click();

    const dialog = page.locator("dialog.report-query-dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("heading", { name: "Guarded SQL & steps" })).toBeVisible();
    await expect(dialog.getByText("Route question to guarded SQL engine")).toBeVisible();
    await expect(dialog.locator("code").first()).toContainText("SELECT category");

    await dialog.getByRole("button", { name: "Close query details" }).click();
    await expect(dialog).not.toBeVisible();
});
