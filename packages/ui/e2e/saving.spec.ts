import type { Page } from "@playwright/test";
import { expect, expectAccessible, test } from "./support.ts";

const pill = (page: Page) => page.locator("header").getByRole("status", { name: "Save status" });
/** Seen while it saves, then gone, and no card in the corner. */
async function savesInTheHeader(page: Page) {
  await expect(pill(page)).toHaveText("Saving…");
  await expect(pill(page)).toHaveText("");
  await expect(page.locator(".toast p")).toHaveCount(0);
}

test("a rename saves by itself, shows the pill and publishes no version", async ({ page }) => {
  await page.goto("/#/templates");
  await expect(pill(page)).toHaveText("");
  const name = page.getByRole("textbox", { name: "Name" });
  const latest = await page.getByRole("button", { name: / latest$/ }).textContent();
  await name.fill("Delivery Blueprint");
  await name.press("Enter");
  await savesInTheHeader(page);
  await expect(page.getByRole("button", { name: "Delivery Blueprint", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: / latest$/ })).toHaveText(latest!);
  await expect(page.getByRole("button", { name: /^Publish \d/ })).toBeDisabled();
  await expectAccessible(page);
});

test("a refused rename puts the old name back and keeps the text being written", async ({ page }) => {
  await page.goto("/#/templates");
  const name = page.getByRole("textbox", { name: "Name" });
  const body = page.getByRole("region", { name: "Implementation Blueprint" });
  await body.locator(".live").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" Unsaved words.");
  await name.fill("Execution Handoff");
  await name.press("Enter");
  await expect(page.locator(".toast p")).toContainText("Another template is called");
  await expect(name).toHaveValue("Implementation Blueprint");
  await expect(body).toContainText("Unsaved words.");
});

test("Assign to offers every published template, like Require", async ({ page }) => {
  await page.goto("/#/workflow/gpt-only");
  await page.locator(".react-flow").first().getByLabel("Transition Validation to In Progress", { exact: true }).focus();
  await page.keyboard.press("Enter");
  const inspector = page.getByRole("region", { name: "Inspector" });
  await inspector.getByLabel("Assign to").selectOption("assign-recipient");
  const template = inspector.getByRole("combobox", { name: "Template" });
  await template.selectOption({ label: "Story Readiness" });
  await expect(inspector.getByRole("combobox", { name: "Version" }).locator("option:checked")).toHaveText("1.0.0 (newest)");
  await savesInTheHeader(page);
});

for (const [what, address, act] of [
  ["a card description", "/#/templates", (page: Page) => page.getByRole("combobox", { name: "Tasks" }).selectOption({ label: "None" })],
  ["the days deleted items are kept", "/#/config", (page: Page) => page.getByRole("textbox", { name: "Keep deleted items for (days)" }).fill("7")],
] as const) {
  test(`saving ${what} shows the pill`, async ({ page }) => {
    await page.goto(address);
    await act(page);
    await savesInTheHeader(page);
  });
}
