import { expect, expectAccessible, test } from "./support.ts";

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

test("mock: with days set, a deleted template waits in Config and Restore brings it back", async ({ page }) => {
  await page.goto("/#/config");
  const days = page.getByRole("textbox", { name: "Keep deleted items for (days)" });
  await expect(days).toHaveValue("0");
  await expect(page.getByText("Nothing deleted is being kept.")).toBeVisible();
  await days.fill("45");
  await expect(page.getByRole("status", { name: "Save status" })).toHaveText("Saving…");
  await expect(page.getByRole("status", { name: "Save status" })).toHaveText("Saved");
  const menu = page.getByRole("navigation", { name: "Main" });
  await menu.getByRole("link", { name: "Templates" }).click();
  await page.getByRole("region", { name: "Library" }).getByRole("button", { name: /^Task description/ }).click();
  await page.getByRole("button", { name: "Delete template" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete template" }).click();
  await menu.getByRole("link", { name: "Config" }).click();
  const list = page.getByRole("list", { name: "Deleted items" });
  await expect(list).toContainText("45 days left");
  await expectAccessible(page);
  await list.getByRole("button", { name: "Restore" }).click();
  await expect(page.getByText("Nothing deleted is being kept.")).toBeVisible();
  await menu.getByRole("link", { name: "Templates" }).click();
  await expect(page.getByRole("combobox", { name: "Tasks" })).toHaveValue("task-description");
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
