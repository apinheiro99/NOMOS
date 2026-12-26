import type { Page } from "@playwright/test";
import { expect, expectAccessible, test } from "./support.ts";

const library = (page: Page) => page.getByRole("region", { name: "Templates" });
const editor = (page: Page) => page.getByRole("textbox", { name: "Text" });
/** Every block starts closed (André): open the text to work on it. */
const openText = async (page: Page) => {
  const box = page.locator("details.text-box");
  if ((await box.getAttribute("open")) === null) await box.locator("summary").click();
};
/** The editor draws only the lines in view: go to the end before reading it. */
const toEnd = async (page: Page) => {
  await editor(page).click();
  await page.keyboard.press("Control+End");
};
const version = (page: Page, number: string) => page.getByRole("button", { name: new RegExp(`^${number.replaceAll(".", "\\.")}( latest)?$`) });
const pick = (page: Page, name: string) => library(page).getByRole("button", { name }).click();

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Templates" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Implementation Blueprint" })).toBeVisible();
  await openText(page);
});

test("the library lists both kinds and opens a template", async ({ page }) => {
  await expect(library(page).getByRole("heading", { name: "For moves" })).toBeVisible();
  await expect(library(page).getByRole("heading", { name: "For cards" })).toBeVisible();
  await pick(page, "Task Description");
  await expect(page.getByRole("heading", { level: 2, name: "Task Description" })).toBeVisible();
  await expect(editor(page)).toContainText("Purpose");
  await expectAccessible(page);
});

test("the editor shows Markdown marks only on the line of the cursor", async ({ page }) => {
  await pick(page, "Task Description");
  const line = editor(page).locator(".cm-line").first();
  await expect(line).toHaveText("Execution Type");
  await line.click();
  await expect(line).toHaveText("**Execution Type**");
});

test("publishing suggests the number, keeps the old version, compares and lets the person type one", async ({ page }) => {
  await pick(page, "Task Description");
  await expect(page.getByRole("button", { name: /^Publish \d/ })).toBeDisabled();
  await editor(page).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" More words.");
  await expect(page.getByRole("button", { name: "Publish 1.1.1" })).toBeEnabled();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.type("**Risks**");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Say them.");
  await expect(page.getByRole("button", { name: "Publish 1.2.0" })).toBeEnabled();
  await page.getByRole("combobox", { name: "Kind of change" }).selectOption({ label: "Breaks old texts" });
  await page.getByRole("button", { name: "Publish 2.0.0" }).click();
  await expect(version(page, "2.0.0")).toHaveAttribute("aria-current", "true");
  await toEnd(page);
  await expect(editor(page)).toContainText("Risks");
  await version(page, "1.1.0").click();
  await toEnd(page);
  await expect(editor(page)).toContainText("Execution Notes");
  await expect(editor(page)).not.toContainText("Risks");
  await version(page, "2.0.0").click();
  await page.getByRole("combobox", { name: "Compare with" }).selectOption("1.1.0");
  await expect(page.locator(".diff .new").filter({ hasText: "**Risks**" })).toBeVisible();
  await page.getByRole("combobox", { name: "Compare with" }).selectOption("");
  await page.getByRole("combobox", { name: "Kind of change" }).selectOption("typed");
  await page.getByRole("textbox", { name: "Version number" }).fill("1.5.0");
  await expect(page.getByText("Use a number above 2.0.0")).toBeVisible();
});

test("changes can be discarded", async ({ page }) => {
  await pick(page, "Task Description");
  await editor(page).click();
  await page.keyboard.type("zzz");
  await page.getByRole("button", { name: "Discard changes" }).click();
  await expect(editor(page)).not.toContainText("zzz");
});

test("three newest versions as buttons, the others in a list, and plain tips", async ({ page }) => {
  await pick(page, "Implementation Blueprint");
  await expect(page.getByRole("combobox", { name: "Older versions" }).locator("option")).toHaveCount(4);
  await expect(page.locator(".strip button")).toHaveCount(3);
  await library(page).getByRole("button", { name: "Implementation Blueprint" }).hover();
  await expect(page.getByRole("tooltip")).toContainText("Used by 20");
  await expect(page.getByRole("list", { name: "Users" }).getByRole("listitem")).toHaveCount(20);
  await expect(version(page, "1.4.2")).toHaveAttribute("title", "Used by 18");
});

test("a template nobody uses says so, also by keyboard focus", async ({ page }) => {
  await page.getByRole("button", { name: "Add template" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "New template" })).toBeVisible();
  const row = library(page).getByRole("button", { name: "New template", exact: true });
  await row.focus();
  await expect(page.getByRole("tooltip")).toContainText("Not used");
  await expect(page.getByRole("list", { name: "Users" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("tooltip")).toHaveCount(0);
});

test("a very long template name stays inside the library and the version strip", async ({ page }) => {
  await pick(page, "Implementation Blueprint");
  await page.getByRole("textbox", { name: "Name" }).fill("N".repeat(60));
  const strip = await page.locator(".strip").boundingBox();
  const head = await page.locator(".library-head").boundingBox();
  expect(strip!.x + strip!.width).toBeLessThanOrEqual(head!.x + head!.width + 1);
  await expect(page.locator(".strip button")).toHaveCount(3);
});

test("a new template and a copy are born at 1.0.0, and the round setting stays", async ({ page }) => {
  await page.getByRole("button", { name: "Add template" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "New template" })).toBeVisible();
  await expect(version(page, "1.0.0")).toBeVisible();
  await page.getByLabel("Starts a round of work").click();
  await expect(page.getByLabel("Starts a round of work")).toBeChecked();
  await page.getByRole("button", { name: "Add template" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "New template 2" })).toBeVisible();
  await library(page).getByRole("button", { name: "New template", exact: true }).click();
  await expect(page.getByLabel("Starts a round of work")).toBeChecked();
  await page.getByRole("button", { name: "Copy as new template" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "New template copy" })).toBeVisible();
});

test("each type of item chooses its card description; Epics and Issues are not working yet", async ({ page }) => {
  const stories = page.getByRole("combobox", { name: "Stories" });
  await expect(stories).toHaveValue("story-description");
  await stories.selectOption({ label: "None" });
  await expect(stories).toHaveValue("");
  for (const name of ["Epics", "Issues"]) await expect(page.getByRole("combobox", { name })).toHaveValue("");
});

test("a published template can be required in the workflow, and a newer one replaces it", async ({ page }) => {
  await pick(page, "Implementation Blueprint");
  await page.getByRole("button", { name: "Copy as new template" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Implementation Blueprint copy" })).toBeVisible();
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Workflow" }).click();
  await page.getByRole("region", { name: "Workflow canvas" }).or(page.locator(".react-flow")).first().getByLabel("Transition To Do to In Progress", { exact: true }).focus();
  await page.keyboard.press("Enter");
  const inspector = page.getByRole("region", { name: "Inspector" });
  // The rule may be there already: the field is the same.
  if ((await inspector.getByRole("combobox", { name: "Template" }).count()) === 0) {
    const require = page.getByRole("region", { name: "Palette" }).locator("details", { has: page.locator("summary", { hasText: "Require" }) });
    await require.locator("summary").click();
    await require.getByRole("button", { name: "Template", exact: true }).click();
  }
  const choice = inspector.getByRole("combobox", { name: "Template" });
  await choice.selectOption({ label: "Implementation Blueprint copy" });
  await expect(choice.locator("option:checked")).toHaveText("Implementation Blueprint copy");
  await expect(inspector.getByRole("combobox", { name: "Version" })).toHaveValue("1.0.0");
});

test("a template whose name differs only in letter case replaces the one in the workflow", async ({ page }) => {
  await pick(page, "Implementation Blueprint");
  await page.getByRole("textbox", { name: "Name" }).fill("BLUEPRINT");
  await page.getByRole("textbox", { name: "Name" }).press("Enter");
  await expect(page.getByRole("heading", { level: 2, name: "BLUEPRINT" })).toBeVisible();
  const published = (await page.getByRole("button", { name: / latest$/ }).textContent())!.replace("latest", "").trim();
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Workflow" }).click();
  await page.locator(".react-flow").first().getByLabel("Transition To Do to In Progress", { exact: true }).focus();
  await page.keyboard.press("Enter");
  const inspector = page.getByRole("region", { name: "Inspector" });
  if ((await inspector.getByRole("combobox", { name: "Template" }).count()) === 0) {
    const require = page.getByRole("region", { name: "Palette" }).locator("details", { has: page.locator("summary", { hasText: "Require" }) });
    await require.locator("summary").click();
    await require.getByRole("button", { name: "Template", exact: true }).click();
  }
  const choice = inspector.getByRole("combobox", { name: "Template" });
  await choice.selectOption({ label: "BLUEPRINT" });
  await expect(choice.locator("option:checked")).toHaveText("BLUEPRINT");
  await expect(inspector.getByRole("combobox", { name: "Version" })).toHaveValue(published);
});

test("a copied description template can be chosen for a type of item", async ({ page }) => {
  await page.goto("/#/templates");
  const library = page.getByRole("region", { name: "Templates" });
  await library.getByRole("button", { name: /^Task description/ }).click();
  await page.getByRole("button", { name: "Copy as new template" }).click();
  await page.getByRole("combobox", { name: "Tasks" }).selectOption({ label: "Task description copy 1.0.0" });
  const chosen = page.getByRole("combobox", { name: "Tasks" }).locator("option:checked");
  await expect(chosen).toHaveText("Task description copy 1.0.0");
  // In the app, not by reload: the example data lives in the page.
  const menu = page.getByRole("navigation", { name: "Main" });
  await menu.getByRole("link", { name: "Projects" }).click();
  await menu.getByRole("link", { name: "Templates" }).click();
  await expect(chosen).toHaveText("Task description copy 1.0.0");
});

const ask = (page: Page) => page.getByRole("dialog", { name: "Discard unpublished changes?" });
const write = async (page: Page) => {
  await editor(page).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" Unsaved words.");
};

test("leaving a draft asks first, and Keep editing or Escape keeps every word", async ({ page }) => {
  await pick(page, "Task Description");
  await write(page);
  const menu = page.getByRole("navigation", { name: "Main" });
  const leaving = [
    () => pick(page, "Implementation Blueprint"),
    () => version(page, "1.0.0").click(),
    () => page.getByRole("button", { name: "Add template" }).click(),
    () => page.getByRole("button", { name: "Copy as new template" }).click(),
    () => menu.getByRole("link", { name: "Workflow" }).click(),
    () => page.evaluate(() => history.back()),
  ];
  for (const [i, leave] of leaving.entries()) {
    await leave();
    await expect(ask(page).getByRole("button", { name: "Keep editing" })).toBeFocused();
    if (i % 2) await page.keyboard.press("Escape");
    else await ask(page).getByRole("button", { name: "Keep editing" }).click();
    await expect(ask(page)).toBeHidden();
    await expect(page).toHaveURL(/#\/templates/);
    await expect(page.getByRole("heading", { level: 2, name: "Task Description" })).toBeVisible();
    await toEnd(page);
    await expect(editor(page)).toContainText("Unsaved words.");
  }
  await pick(page, "Implementation Blueprint");
  await expectAccessible(page);
});

test("Discard changes goes where the person was going", async ({ page }) => {
  await pick(page, "Task Description");
  await write(page);
  await pick(page, "Implementation Blueprint");
  await ask(page).getByRole("button", { name: "Discard changes" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Implementation Blueprint" })).toBeVisible();
  await write(page);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Workflow" }).click();
  await ask(page).getByRole("button", { name: "Discard changes" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Workflow" })).toBeVisible();
});

test("closing or reloading the page warns only with a draft", async ({ page }) => {
  const warns = () => page.evaluate(() => !dispatchEvent(new Event("beforeunload", { cancelable: true })));
  await pick(page, "Task Description");
  expect(await warns()).toBe(false);
  await write(page);
  expect(await warns()).toBe(true);
  await page.getByRole("button", { name: "Discard changes" }).click();
  expect(await warns()).toBe(false);
});

test("nothing is asked when the draft equals what is published", async ({ page }) => {
  await pick(page, "Task Description");
  const name = page.getByRole("textbox", { name: "Name" });
  const original = await name.inputValue();
  await name.fill("Other");
  await name.fill(original);
  await pick(page, "Implementation Blueprint");
  await expect(page.getByRole("heading", { level: 2, name: "Implementation Blueprint" })).toBeVisible();
});

test("a version and a whole template are deleted after asking, and a description in use asks for a replacement", async ({ page }) => {
  await pick(page, "Task Description");
  const versions = page.getByRole("button", { name: "Delete version", exact: true });
  await versions.click();
  const one = page.getByRole("dialog", { name: /^Delete Task description 1\./i });
  await expect(one.getByRole("button", { name: "Cancel" })).toBeFocused();
  await one.getByRole("button", { name: "Delete version" }).click();
  await expect(one).toBeHidden();
  await page.getByRole("button", { name: "Delete template" }).click();
  const whole = page.getByRole("dialog", { name: "Delete Task Description?" });
  await expect(whole.getByRole("list", { name: "Used by" })).toContainText("Card description of Tasks");
  await expect(whole.getByRole("button", { name: "Delete template" })).toBeDisabled();
  await whole.getByRole("combobox", { name: "Replace with" }).selectOption({ label: "Story description 1.0.0" });
  await expectAccessible(page);
  await whole.getByRole("button", { name: "Delete template" }).click();
  await expect(library(page).getByRole("button", { name: /^Task Description/ })).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Tasks" })).toHaveValue("story-description");
});

test("a used template lists many users, and moves them to the replacement", async ({ page }) => {
  await expect(library(page).getByRole("button", { name: /^Implementation Blueprint/ })).toBeVisible();
  await page.getByRole("button", { name: "Delete version", exact: true }).click();
  const version = page.getByRole("dialog");
  await expect(version.getByRole("listitem")).toHaveCount(18);
  await version.getByRole("button", { name: "Cancel" }).click();
  await pick(page, "Execution Handoff");
  await page.getByRole("button", { name: "Delete template" }).click();
  const whole = page.getByRole("dialog");
  await whole.getByRole("combobox", { name: "Replace with" }).selectOption({ label: "Workflow Request 1.1.0" });
  await whole.getByRole("button", { name: "Delete template" }).click();
  await library(page).getByRole("button", { name: /^Workflow Request/ }).hover();
  await expect(page.getByRole("tooltip")).toContainText("Used by 2");
});

test("19-20/12: each group of the library is in alphabetical order, a new template included", async ({ page }) => {
  await page.goto("/#/templates");
  const list = page.getByRole("region", { name: "Templates", exact: true });
  await list.getByRole("button", { name: "Add template" }).click();
  await expect(list.locator("ul.names").nth(0).getByRole("button")).toHaveText(["Blocker Report", "Correction Blueprint", "Execution Handoff", "Human Decision Request", "Human Decision Resolution", "Implementation Blueprint", "New template", "Request Resume", "Story Readiness", "Validation Approval", "Workflow Request"]);
  await expect(list.locator("ul.names").nth(1).getByRole("button")).toHaveText(["Story description", "Task description"]);
});

test("#165: comparing marks lines that changed places and each lost copy, where they were", async ({ page }) => {
  await page.getByRole("button", { name: "Add template" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "New template" })).toBeVisible();
  const publish = async (lines: string[]) => {
    await editor(page).click();
    await page.keyboard.press("Control+a");
    // Deleted first: typing over a selection makes Chromium write inline styles, which the content policy refuses and reports.
    await page.keyboard.press("Delete");
    await page.keyboard.type(lines.join("\n"));
    await page.getByRole("button", { name: /^Publish \d/ }).click();
    await expect(page.getByRole("button", { name: /^Publish \d/ })).toBeDisabled();
  };
  await publish(["**Steps**", "alpha", "beta", "same", "same"]);
  await publish(["**Steps**", "beta", "alpha", "same"]);
  await page.getByRole("combobox", { name: "Compare with" }).selectOption("1.1.0");
  await expect(page.locator(".diff > div")).toHaveText(["**Steps**", "− alpha", "beta", "− same", "+ alpha", "same"]);
  await expect(page.locator(".diff .gone")).toHaveText(["− alpha", "− same"]);
  await expect(page.locator(".diff .new")).toHaveText(["+ alpha"]);
  await page.getByRole("button", { name: "Stop comparing" }).click();
  await expect(page.locator(".diff")).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Compare with" })).toHaveValue("");
  await expect(page.getByRole("textbox", { name: "Text" })).toBeVisible();

  await page.getByRole("combobox", { name: "Compare with" }).selectOption("1.1.0");
  await expect(page.locator(".diff")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.locator(".diff")).toHaveCount(0);
});

/** Opens one of the editor's collapsible sections by its title. */
const section = (page: Page, title: string) => page.locator("summary", { hasText: title }).click();

test("#222: Agent Instructions, Template Text and Template Settings are independent, in this order", async ({ page }) => {
  await page.reload();
  await expect(page.locator("details.box > summary")).toHaveText(["Agent Instructions", "Template Text", "Template Settings"]);
  await expect(page.locator("details.box[open] > summary")).toHaveCount(0);
  await section(page, "Agent Instructions");
  const box = (await page.locator("details.box[open]").boundingBox())!;
  const notes = (await page.getByRole("textbox", { name: "Agent Instructions" }).boundingBox())!;
  // The typing box takes the section: only the title and the note are left out of it.
  expect(notes.height).toBeGreaterThan(box.height - 90);
  await expectAccessible(page);
});

const settings = async (page: Page) => {
  await section(page, "Agent Instructions");
  await section(page, "Template Settings");
  return {
    rule: (name: string) => page.getByRole("combobox", { name, exact: true }),
    notes: page.getByRole("textbox", { name: "Agent Instructions" }),
  };
};

test("#200: the settings show the version, its rules and its instructions", async ({ page }) => {
  const { rule, notes } = await settings(page);
  await expect(page.locator(".settings dd")).toHaveText(["implementation-blueprint", "For moves", "1.4.2"]);
  await expect(page.locator(".settings .rule")).toHaveCount(18);
  await expect(rule("Risks / traps")).toHaveValue("required_allow_none");
  await expect(notes).toHaveValue(/Mandatory GPT preflight checklist/);
  await expect(page.getByText("No insertable fields for this template.")).toBeVisible();
  await expectAccessible(page);
});

test("#200: an older version is read only", async ({ page }) => {
  await version(page, "1.4.1").click();
  const { rule, notes } = await settings(page);
  await expect(rule("Objective")).toBeDisabled();
  await expect(notes).toHaveAttribute("readonly", "");
  await expect(page.getByRole("textbox", { name: "Name" })).toHaveAttribute("readonly", "");
  await expect(editor(page)).toHaveAttribute("aria-readonly", "true");
  await expect(page.getByRole("button", { name: /^Publish/ })).toHaveCount(0);
  await expect(page.getByText("Read only. Open version 1.4.2 to change this template.")).toBeVisible();
});

test("#200: a rule or an instruction alone can be published, discarded and kept by a copy", async ({ page }) => {
  const { rule, notes } = await settings(page);
  const publish = page.getByRole("button", { name: /^Publish \d/ });
  await expect(publish).toBeDisabled();
  await rule("Risks / traps").selectOption({ label: "Required" });
  await expect(publish).toHaveText("Publish 1.4.3");
  await page.getByRole("button", { name: "Discard changes" }).click();
  await expect(rule("Risks / traps")).toHaveValue("required_allow_none");
  await expect(publish).toBeDisabled();

  await notes.fill("AUTHOR_ONLY_200");
  await pick(page, "Task Description");
  await page.getByRole("button", { name: "Keep editing" }).click();
  await expect(notes).toHaveValue("AUTHOR_ONLY_200");
  await rule("Risks / traps").selectOption({ label: "Required" });
  await publish.click();
  await expect(version(page, "1.4.3")).toBeVisible();
  await expect(rule("Risks / traps")).toHaveValue("required");
  await expect(notes).toHaveValue("AUTHOR_ONLY_200");
  await expect(editor(page)).not.toContainText("AUTHOR_ONLY_200");

  await version(page, "1.4.2").click();
  await expect(rule("Risks / traps")).toHaveValue("required_allow_none");
  await expect(notes).toHaveValue(/Mandatory GPT preflight checklist/);
  await page.getByRole("button", { name: "Copy as new template" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Implementation Blueprint copy" })).toBeVisible();
  await expect(notes).toHaveValue(/Mandatory GPT preflight checklist/);
  await expect(rule("Risks / traps")).toHaveValue("required_allow_none");
});

test("#200: the rules follow the headings of the text", async ({ page }) => {
  await pick(page, "Task Description");
  const { rule } = await settings(page);
  await expect(rule("Execution Type")).toBeDisabled();
  await toEnd(page);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.type("**Risks**");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Say them.");
  await expect(rule("Risks")).toHaveValue("required_allow_none");

  const write = async (text: string) => {
    await editor(page).click();
    await page.keyboard.press("Control+a");
    await page.keyboard.press("Delete");
    for (const [i, line] of text.split("\n").entries()) {
      if (i > 0) await page.keyboard.press("Enter");
      await page.keyboard.type(line);
    }
  };
  const names = page.locator(".settings .rule > span");
  await write("**Goal**\na\n\n**Proof**\nb");
  await rule("Goal").selectOption({ label: "Optional" });
  // A heading inside a fence is text.
  await write("**Goal**\na\n\n**Proof**\nb\n\n```\n**Fake**\n```");
  await expect(names).toHaveText(["Goal", "Proof"]);
  await rule("Goal").selectOption({ label: "Optional" });
  // Moving the lines of a heading keeps its choice: it never left the text.
  await editor(page).click();
  await page.keyboard.press("Control+Home");
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Shift+End");
  for (let i = 0; i < 3; i++) await page.keyboard.press("Alt+ArrowDown");
  await expect(names).toHaveText(["Proof", "Goal"]);
  await expect(rule("Goal")).toHaveValue("optional");
  // A heading that leaves the text loses its choice.
  await write("**Proof**\nb");
  await write("**Proof**\nb\n\n**Goal**\na");
  await expect(rule("Goal")).toHaveValue("required_allow_none");
  await write("**Aim**\na");
  await expect(names).toHaveText(["Aim"]);
  await expect(rule("Aim")).toHaveValue("required_allow_none");
});

test("#200: a published choice does not come back with a heading that was removed", async ({ page }) => {
  await pick(page, "Task Description");
  const { rule } = await settings(page);
  const publish = page.getByRole("button", { name: /^Publish \d/ });
  const write = async (...lines: string[]) => {
    await editor(page).click();
    await page.keyboard.press("Control+a");
    await page.keyboard.press("Delete");
    for (const [i, line] of lines.entries()) {
      if (i > 0) await page.keyboard.press("Enter");
      await page.keyboard.type(line);
    }
  };
  await write("**Execution Type**", "Say it.", "", "**constructor**", "a");
  await expect(rule("constructor")).toHaveValue("required_allow_none");
  await rule("constructor").selectOption({ label: "Optional" });
  await publish.click();
  await expect(rule("constructor")).toHaveValue("optional");
  await expect(publish).toBeDisabled();
  await write("**Execution Type**", "Say it.");
  await write("**Execution Type**", "Say it.", "", "**constructor**", "a");
  await expect(rule("constructor")).toHaveValue("required_allow_none");
  await expect(rule("Execution Type")).toHaveValue("required");
  await pick(page, "Implementation Blueprint");
  await page.getByRole("button", { name: "Keep editing" }).click();
  await publish.click();
  await expect(publish).toBeDisabled();
  await expect(rule("constructor")).toHaveValue("required_allow_none");
});

const changes = (page: Page) => page.getByRole("region", { name: "Changes in settings" });
const compareWith = (page: Page, number: string) => page.getByRole("combobox", { name: "Compare with" }).selectOption(number);

test("#200: comparing shows a rule and instructions that changed while the text did not", async ({ page }) => {
  const { rule, notes } = await settings(page);
  const publish = page.getByRole("button", { name: /^Publish \d/ });
  await compareWith(page, "1.4.1");
  await page.getByRole("button", { name: "Stop comparing" }).click();
  await rule("Risks / traps").selectOption({ label: "Required" });
  await publish.click();
  await expect(version(page, "1.4.3")).toHaveAttribute("aria-current", "true");

  await compareWith(page, "1.4.2");
  await expect(changes(page).getByRole("listitem")).toHaveText(["Risks / traps: Required, None allowed → Required"]);
  await expect(page.locator(".diff .new, .diff .gone")).toHaveCount(0);
  await expectAccessible(page);

  await notes.fill("ONLY_THE_AUTHOR");
  await publish.click();
  await expect(version(page, "1.4.4")).toHaveAttribute("aria-current", "true");
  await compareWith(page, "1.4.3");
  await expect(changes(page).getByRole("listitem")).toHaveCount(0);
  await expect(changes(page).locator(".new")).toHaveText(["+ ONLY_THE_AUTHOR"]);
  await expect(changes(page).locator(".gone").first()).toBeVisible();

  // An older version is compared the same way, and stays read only.
  await version(page, "1.4.2").click();
  await compareWith(page, "1.4.3");
  await expect(changes(page).getByRole("listitem")).toHaveText(["Risks / traps: Required → Required, None allowed"]);
  await expect(rule("Risks / traps")).toBeDisabled();
});

test("#200: comparing tells added and removed headings, and no instructions from unknown ones", async ({ page }) => {
  await page.getByRole("button", { name: "Add template" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "New template" })).toBeVisible();
  const { rule, notes } = await settings(page);
  const publish = page.getByRole("button", { name: /^Publish \d/ });
  await editor(page).click();
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Delete");
  await page.keyboard.type("**constructor**\na");
  await rule("constructor").selectOption({ label: "Optional" });
  await publish.click();
  await expect(publish).toBeDisabled();
  await compareWith(page, "1.0.0");
  await expect(changes(page).getByRole("listitem")).toHaveText(["constructor: added, Optional", "First heading: removed, was Required, None allowed"]);
  await page.getByRole("button", { name: "Stop comparing" }).click();

  // Not known and none are two different things.
  await notes.fill("x");
  await notes.fill("");
  await expect(publish).toBeDisabled();
  // The button is also disabled while it saves: the new version on screen is what says the save is over.
  const saved = (number: string) => expect(version(page, number)).toHaveAttribute("aria-current", "true");
  await notes.fill("Say it");
  await publish.click();
  await saved("1.1.1");
  await notes.fill("");
  await publish.click();
  await saved("1.1.2");
  await compareWith(page, "1.1.0");
  await expect(changes(page)).toContainText("Agent Instructions: not available → none");
  await compareWith(page, "1.1.1");
  await expect(changes(page).locator(".gone")).toHaveText(["− Say it"]);
  await expect(changes(page).locator(".new")).toHaveCount(0);
  await page.getByRole("button", { name: "Stop comparing" }).click();
  await expect(changes(page)).toHaveCount(0);
});

test("#200: comparing equal settings says so", async ({ page }) => {
  await toEnd(page);
  await page.keyboard.type(" More words.");
  await page.getByRole("button", { name: /^Publish \d/ }).click();
  await expect(version(page, "1.4.3")).toHaveAttribute("aria-current", "true");
  await compareWith(page, "1.4.2");
  await expect(changes(page)).toContainText("Field rules and Agent Instructions are the same.");
  await expect(changes(page).getByRole("listitem")).toHaveCount(0);
});
