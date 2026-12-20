import { expect, expectAccessible, test } from "./support.ts";

test("the version in force cannot be deleted and says why; another one is deleted after asking", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Workflow" }).click();
  await page.getByRole("button", { name: /^Publish / }).click();
  const remove = page.getByRole("button", { name: /^Delete v/ });
  await expect(remove).toBeEnabled();
  const name = (await remove.getAttribute("aria-label"))!.replace("Delete ", "");
  await remove.click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete version" }).click();
  await expect(page.getByRole("button", { name: `Delete ${name}` })).toHaveCount(0);
  await expect(remove).toHaveAttribute("title", /It is in force/);
  await expect(remove).toBeDisabled();
});

test("mock: with days set, a deleted template waits in Config and Restore brings it back", async ({ page }) => {
  await page.goto("/#/config");
  const days = page.getByRole("textbox", { name: "Keep deleted items for (days)" });
  await expect(days).toHaveValue("0");
  await expect(page.getByText("with 0 days")).toBeVisible();
  await days.fill("45");
  await expect(page.getByRole("status", { name: "Save status" })).toHaveText("Saving…");
  await expect(page.getByRole("status", { name: "Save status" })).toHaveText("Saved");
  const menu = page.getByRole("navigation", { name: "Main" });
  await menu.getByRole("link", { name: "Templates" }).click();
  await page.getByRole("region", { name: "Library" }).getByRole("button", { name: /^Task description/ }).click();
  await page.getByRole("button", { name: "Delete template" }).click();
  await page.getByRole("dialog").getByRole("combobox", { name: "Replace with" }).selectOption({ label: "Story description 1.0.0" });
  await page.getByRole("dialog").getByRole("button", { name: "Delete template" }).click();
  await menu.getByRole("link", { name: "Workflow" }).click();
  await page.getByRole("button", { name: /^Publish / }).click();
  await page.getByRole("button", { name: /^Delete v/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete version" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await menu.getByRole("link", { name: "Config" }).click();
  const list = page.getByRole("list", { name: "Deleted items" });
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await expect(list).toContainText("Workflow version");
  await expect(list).toContainText("45 days left");
  await expectAccessible(page);
  await list.getByRole("listitem").filter({ hasText: "Workflow version" }).getByRole("button", { name: "Restore" }).click();
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await list.getByRole("button", { name: "Restore" }).click();
  await expect(page.getByText("Nothing deleted is being kept.")).toBeVisible();
  await menu.getByRole("link", { name: "Templates" }).click();
  await expect(page.getByRole("combobox", { name: "Tasks" })).toHaveValue("story-description");
});

test("an emptied library shows an empty page that can start again", async ({ page }) => {
  test.slow(); // one deletion at a time through every template
  // Example data with no projects: nothing is used once the card types are None.
  await page.goto("/?scenario=empty#/templates");
  for (const type of ["Stories", "Tasks"]) await page.getByRole("combobox", { name: type }).selectOption({ label: "None" });
  const library = page.getByRole("region", { name: "Library" });
  await expect(library.getByRole("button", { name: "+ Template", exact: true })).toBeVisible();
  const whole = library.getByRole("button", { name: "Delete template" });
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
