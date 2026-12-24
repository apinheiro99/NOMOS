import { expect, expectAccessible, test } from "./support.ts";

const PAGES = ["Overview", "Projects", "Workflow", "Actors", "Notifications", "Audit", "Templates", "Connectors", "Config"];

test("the menu opens every screen, each one accessible and marked as demo", async ({ page }) => {
  test.setTimeout(90_000); // Nine full-page axe audits can exceed Playwright's 30s default under CI contention.
  await page.goto("/");
  for (const name of PAGES) {
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name }).click();
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
    await expect(page.getByRole("status", { name: "Loading" })).toHaveCount(0);
    await expect(page.getByText("Demo data")).toBeVisible();
    await expectAccessible(page);
  }
});

test("every screen has the same menu, one title, its entry marked and only the shared building blocks", async ({ page }) => {
  await page.goto("/");
  const menu = page.getByRole("navigation", { name: "Main" });
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  const entries = () => menu.getByRole("link").evaluateAll((links) => links.map((l) => `${l.textContent} ${l.getAttribute("href")!.split("/")[1]}`));
  const first = await entries();
  expect(first).toHaveLength(PAGES.length + 1);
  for (const name of PAGES) {
    await menu.getByRole("link", { name }).click();
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
    await expect(page.getByRole("status", { name: "Loading" })).toHaveCount(0);
    expect(await entries()).toEqual(first);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(menu.locator("[aria-current=page]")).toHaveText(name);
    // Buttons come from Button, ToolButton, the tabs and the name lists; anything else is a second copy.
    await expect(page.locator("main button:not(.button, .tool, .held-close, [role=tab], .names button, .react-flow button)")).toHaveCount(0);
  }
});

test("every entry of the menu has its own icon", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  const icons = await page.getByRole("navigation", { name: "Main" }).getByRole("link").evaluateAll((links) => links.map((l) => l.querySelector("svg")!.innerHTML));
  expect(new Set(icons).size).toBe(icons.length);
});

test("the menu shows the build of the server that is running", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByLabel("Server version")).toHaveText("v2026.12.000001");
});

test("the menu works with the keyboard alone", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  // The project selector comes first, then the menu.
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: /^Workflow/ })).toBeVisible();
});

test("the chosen project survives navigation and reload", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Project").selectOption({ label: "Empty project" });
  await page.getByRole("link", { name: "Audit" }).click();
  await page.reload();
  await expect(page.getByLabel("Project")).toHaveValue("empty");
});

test("loading, empty and error states are explicit", async ({ page }) => {
  await page.goto("/?scenario=slow");
  await expect(page.getByRole("status", { name: "Loading" })).toBeVisible();
  await page.goto("/?scenario=empty");
  await expect(page.getByRole("heading", { name: "No projects yet" })).toBeVisible();
  await page.goto("/?scenario=error");
  await expect(page.getByRole("alert")).toContainText("NOMOS is unavailable");
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  await expectAccessible(page);
});

for (const viewport of [{ width: 1440, height: 900 }, { width: 1024, height: 768 }]) {
  test(`overview looks right at ${viewport.width}`, { tag: "@visual" }, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Latest decisions" })).toBeVisible();
    await expect(page).toHaveScreenshot(`overview-${viewport.width}.png`);
  });
}
