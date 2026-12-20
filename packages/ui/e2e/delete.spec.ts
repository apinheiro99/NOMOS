import { expect, test } from "./support.ts";

test("the version in force cannot be deleted and says why; another one is deleted after asking", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Workflow" }).click();
  await page.getByRole("button", { name: /^Publish / }).click();
  const remove = page.getByRole("button", { name: /^Delete v/ });
  await expect(remove).toBeEnabled();
  const name = (await remove.textContent())!.replace("Delete ", "");
  await remove.click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete version" }).click();
  await expect(page.getByRole("button", { name: `Delete ${name}` })).toHaveCount(0);
  await expect(page.getByText("It is in force")).toBeVisible();
  await expect(remove).toBeDisabled();
});

test("Config keeps a typed number of days and shows it saving itself, not working yet", async ({ page }) => {
  await page.goto("/#/config");
  const days = page.getByRole("textbox", { name: "Keep deleted items for (days)" });
  await days.fill("45");
  await expect(page.getByRole("status", { name: "Save status" })).toHaveText("Saving…");
  await expect(page.getByRole("status", { name: "Save status" })).toHaveText("Saved");
  await expect(days).toHaveValue("45");
});

test("an emptied library shows an empty page that can start again", async ({ page }) => {
  await page.goto("/#/templates");
  const library = page.getByRole("region", { name: "Library" });
  await expect(library.getByRole("button", { name: "+ Template", exact: true })).toBeVisible();
  const whole = page.getByRole("button", { name: "Delete template" });
  while (await whole.count()) {
    const name = await page.getByRole("heading", { level: 2 }).nth(1).textContent();
    await whole.click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete template" }).click();
    await expect(page.getByRole("heading", { level: 2, name: name!, exact: true })).toHaveCount(0);
  }
  await expect(page.getByText("The library is empty.")).toBeVisible();
  await library.getByRole("button", { name: "+ Card description" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "New template" })).toBeVisible();
});
