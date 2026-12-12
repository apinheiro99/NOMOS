import { expect, test } from "@playwright/test";

test("the UI opens, the menu navigates and the version is the one of this pipeline", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "System" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "System" })).toBeVisible();
  await expect(page.getByLabel("Server version")).toHaveText(process.env.NOMOS_EXPECTED_BUILD!);
});
