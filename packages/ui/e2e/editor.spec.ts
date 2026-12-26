import type { Page } from "@playwright/test";
import { expect, expectAccessible, test } from "./support.ts";

const canvas = (page: Page) => page.getByRole("group", { name: "Workflow canvas" });
const inspector = (page: Page) => page.getByRole("region", { name: "Inspector" });
const palette = (page: Page) => page.getByRole("region", { name: "Palette" });
const state = (page: Page, name: string) => canvas(page).getByLabel(`State ${name}`, { exact: true });
const transition = (page: Page, from: string, to: string) => canvas(page).getByLabel(`Transition ${from} to ${to}`, { exact: true });
/** A rule of the palette: its group starts closed. */
async function rule(page: Page, group: "Require" | "Effects", name: string) {
  const details = palette(page).locator("details", { has: page.locator("summary", { hasText: group }) });
  if ((await details.getAttribute("open")) === null) await details.locator("summary").click();
  return details.getByRole("button", { name, exact: true });
}
/** Leaves the page and comes back inside the app: the example API keeps its data only while the page lives. */
async function revisit(page: Page) {
  const nav = page.getByRole("navigation", { name: "Main" });
  await nav.getByRole("link", { name: "Overview" }).click();
  await nav.getByRole("link", { name: "Workflow" }).click();
}
const saved = (page: Page) => expect(page.getByRole("status", { name: "Save status" })).toHaveText("");
const result = (page: Page) => page.getByRole("status", { name: "Simulation result" });

async function openEmpty(page: Page, query = "") {
  await page.goto(`/${query}#/workflow/empty`);
  await expect(page.getByText("Choose the initial State.")).toBeVisible();
}

async function dropOnCanvas(page: Page, x: number, y: number) {
  await palette(page).getByText("State", { exact: true }).dragTo(canvas(page), { targetPosition: { x, y } });
}

test("journey with the mouse: draw, guard, simulate ALLOW and DENY, undo everything", async ({ page }) => {
  await openEmpty(page);
  const names = ["To Do", "In Progress", "Done"];
  for (const [i, name] of names.entries()) {
    // The canvas centres the first State on itself: it is dropped there, so nothing shifts under the next drops.
    const [x, y] = [[230, 230], [430, 90], [390, 400]][i];
    await dropOnCanvas(page, x, y);
    await inspector(page).getByLabel("Name").fill(name);
    await inspector(page).getByLabel("Name").press("Enter");
    await expect(state(page, name)).toBeVisible();
  }
  await inspector(page).getByLabel("Final: work ends here").check();

  const connect = async (from: string, to: string) => {
    await state(page, from).locator(".source").dragTo(state(page, to).locator(".target"));
    await expect(transition(page, from, to)).toBeAttached();
  };
  await connect("To Do", "In Progress");
  await connect("In Progress", "Done");

  await page.getByRole("tab", { name: /Problems/ }).click();
  await expect(page.getByText("No problems.")).toBeVisible();

  // Drop the pill on the Transition itself: halfway between the two States.
  const [a, b] = [await state(page, "To Do").boundingBox(), await state(page, "In Progress").boundingBox()];
  const area = await canvas(page).boundingBox();
  const middle = { x: (a!.x + a!.width / 2 + b!.x + b!.width / 2) / 2 - area!.x, y: (a!.y + a!.height / 2 + b!.y + b!.height / 2) / 2 - area!.y };
  await (await rule(page, "Effects", "Set Blocked")).dragTo(canvas(page), { targetPosition: middle });
  await expect(inspector(page).getByRole("button", { name: "Remove Set Blocked" })).toBeVisible();
  await inspector(page).getByRole("combobox", { name: /^Blocked/ }).selectOption("true");

  // The way back comes last: its line runs close to the one the pill is dropped on.
  await connect("Done", "In Progress");

  await page.getByRole("button", { name: "Simulate" }).click();
  await page.getByRole("button", { name: "Run simulation" }).click();
  await expect(result(page)).toContainText("DENY");
  await expect(result(page)).toContainText("has no assignee");
  // Only the assignee moves it: the one who asks has to be the owner.
  await page.getByRole("combobox", { name: "Asked by" }).selectOption({ label: "GPT" });
  await page.getByRole("combobox", { name: "Owner", exact: true }).selectOption({ label: "GPT" });
  await page.getByRole("button", { name: "Run simulation" }).click();
  await expect(result(page)).toContainText("ALLOW");
  await expectAccessible(page);

  const undo = page.getByRole("button", { name: "Undo" });
  while (await undo.isEnabled()) await undo.click();
  await expect(canvas(page).getByLabel(/^State /)).toHaveCount(0);
  await saved(page);
});

test("journey with the keyboard alone", async ({ page }) => {
  await openEmpty(page);
  const press = async (name: string | RegExp) => {
    await page.getByRole("button", { name }).first().focus();
    await page.keyboard.press("Enter");
  };
  for (const name of ["To Do", "In Progress", "Done"]) {
    await palette(page).getByRole("button", { name: "State", exact: true }).press("Enter");
    await inspector(page).getByLabel("Name").focus();
    await page.keyboard.press("Control+A");
    await page.keyboard.type(name);
    await page.keyboard.press("Enter");
  }
  await inspector(page).getByLabel("Final: work ends here").focus();
  await page.keyboard.press("Space");
  await press("+ Transition"); // Done → To Do, the first choice
  await expect(transition(page, "Done", "To Do")).toBeAttached();

  // A list opens with the arrow, moves with the arrow and takes the choice with Enter.
  const choose = async () => { for (const key of ["ArrowDown", "ArrowDown", "Enter"]) await page.keyboard.press(key); };
  const select = async (name: string) => {
    await state(page, name).focus();
    await page.keyboard.press("Enter");
    await expect(inspector(page).getByLabel("Name")).toHaveValue(name);
  };
  await select("In Progress");
  await inspector(page).getByLabel("Connect to").focus();
  await choose();
  await press("+ Transition");
  await expect(transition(page, "In Progress", "Done")).toBeAttached();
  await select("To Do");
  await press("+ Transition");
  await (await rule(page, "Effects", "Set Blocked")).press("Enter");
  await inspector(page).getByRole("combobox", { name: /^Blocked/ }).focus();
  await choose();

  const before = await state(page, "To Do").boundingBox();
  await select("To Do");
  await state(page, "To Do").focus();
  await page.keyboard.press("ArrowDown");
  await expect.poll(async () => (await state(page, "To Do").boundingBox())!.y).toBeGreaterThan(before!.y);

  await press("Simulate");
  await press("Run simulation");
  await expect(result(page)).toContainText("DENY");
  await page.getByRole("combobox", { name: "Owner", exact: true }).focus();
  await choose();
  await press("Run simulation");
  await expect(result(page)).toContainText("ALLOW");

  await page.getByRole("button", { name: "Run simulation" }).focus();
  for (let i = 0; i < 15; i++) await page.keyboard.press("Control+z");
  await expect(canvas(page).getByLabel(/^State /)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();
});

test("one drag is one undo step, and the position is saved", async ({ page }) => {
  await page.goto("/#/workflow/gpt-only");
  const node = state(page, "Done");
  const start = (await node.boundingBox())!;
  await page.mouse.move(start.x + 80, start.y + 30);
  await page.mouse.down();
  await page.mouse.move(start.x + 60, start.y + 90, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await node.boundingBox())!.y).toBeGreaterThan(start.y + 20);
  await saved(page);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(async () => Math.round((await node.boundingBox())!.y)).toBe(Math.round(start.y));
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();
});

test("deleting a State shows what goes with it and can be undone", async ({ page }) => {
  await page.goto("/#/workflow/gpt-only");
  await state(page, "Validation").click();
  await state(page, "Validation").press("Delete");
  const dialog = page.getByRole("dialog", { name: "Delete Validation?" });
  await expect(dialog.getByRole("listitem")).toHaveText(["In Progress → Validation", "Validation → Done", "Validation → In Progress"]);
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "Delete State" }).click();
  await expect(state(page, "Validation")).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(state(page, "Validation")).toBeVisible();
  await expect(transition(page, "Validation", "Done")).toBeAttached();
});

test("a problem leads to the item that causes it", async ({ page }) => {
  await page.goto("/#/workflow/gpt-only");
  await transition(page, "To Do", "In Progress").focus();
  await page.keyboard.press("Enter");
  await (await rule(page, "Effects", "Set Blocked")).click();
  await page.getByRole("button", { name: "Simulate" }).click();
  await page.getByRole("tab", { name: "Problems (1)" }).click();
  await canvas(page).getByLabel("State Done", { exact: true }).click();
  await page.getByRole("button", { name: "Fill in Set Blocked on To Do → In Progress." }).click();
  await inspector(page).getByRole("combobox", { name: "Blocked" }).selectOption("false");
  await expect(page.getByText("No problems.")).toBeVisible();
});

test("a transition asks for an artifact chosen from the ones of the workflow", async ({ page }) => {
  await page.goto("/#/workflow/gpt-only");
  await transition(page, "To Do", "In Progress").focus();
  await page.keyboard.press("Enter");
  await (await rule(page, "Require", "Template")).click();
  await expect(inspector(page).getByText("Choose a template", { exact: true })).toBeVisible();
  await inspector(page).getByRole("combobox", { name: "Template" }).selectOption({ label: "Blueprint" });
  await expect(inspector(page).getByText("Choose a template", { exact: true })).toHaveCount(0);
});

test("each transition keeps the template and the version chosen for it", async ({ page }) => {
  await page.goto("/#/workflow/gpt-only");
  const template = inspector(page).getByRole("combobox", { name: "Template" });
  const version = inspector(page).getByRole("combobox", { name: "Version" });
  const open = async (from: string, to: string) => {
    await transition(page, from, to).focus();
    await page.keyboard.press("Enter");
  };
  const ask = async (from: string, to: string) => {
    await open(from, to);
    await (await rule(page, "Require", "Template")).click();
    await expect(version).toBeDisabled();
    await template.selectOption({ label: "Implementation Blueprint" });
    // The newest comes chosen.
    await expect(version.locator("option:checked")).toHaveText("1.4.2 (newest)");
  };
  await ask("To Do", "In Progress");
  await version.selectOption("1.4.0");
  await ask("Validation", "In Progress");
  await version.selectOption("1.3.0");
  await open("To Do", "In Progress");
  await expect(version).toHaveValue("1.4.0");
  await open("Validation", "In Progress");
  await expect(version).toHaveValue("1.3.0");
  await expectAccessible(page);
});

test("a transition can set the blocked state with a chosen value", async ({ page }) => {
  await page.goto("/#/workflow/gpt-only");
  await transition(page, "To Do", "In Progress").focus();
  await page.keyboard.press("Enter");
  await (await rule(page, "Effects", "Set Blocked")).click();
  await expect(inspector(page).getByText("Choose a value")).toBeVisible();
  await inspector(page).getByRole("combobox", { name: "Blocked" }).selectOption("false");
  await expect(inspector(page).getByText("Choose a value")).toHaveCount(0);
});

test("a conflict keeps the work and turns it into a new draft", async ({ page }) => {
  await openEmpty(page, "?scenario=conflict");
  await palette(page).getByRole("button", { name: "State", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Someone else changed this draft");
  await expectAccessible(page);
  await page.getByRole("button", { name: "Keep mine as a new draft" }).click();
  await saved(page);
  await expect(state(page, "State 1")).toBeVisible();
});

test("publishing numbers the version, and the next change starts a draft that can be published above it", async ({ page }) => {
  await openEmpty(page);
  await palette(page).getByRole("button", { name: "State", exact: true }).click();
  await saved(page);
  await page.getByRole("button", { name: "Publish 1.0.0" }).click();
  await expect(page.getByText("Empty project v1.0.0", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^1\.0\.0/ })).toContainText("latest");
  await expect(page.getByRole("button", { name: "Publish 1.0.1" })).toBeEnabled();
  await palette(page).getByRole("button", { name: "State", exact: true }).click();
  await saved(page);
  await page.getByRole("button", { name: "Publish 1.1.0" }).click();
  await expect(page.getByText("Empty project v1.1.0", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "1.0.0", exact: true }).click();
  await expect(canvas(page).getByLabel(/^State /)).toHaveCount(1);
});

test("the number can be typed by hand, never lower than the latest", async ({ page }) => {
  await page.goto("/#/workflow/gpt-only");
  await page.getByRole("combobox", { name: "Kind of change" }).selectOption("typed");
  await page.getByRole("textbox", { name: "Version number" }).fill("1.1.0");
  await expect(page.getByText("Use a number above 1.1.0")).toBeVisible();
  await expect(page.getByRole("button", { name: "Publish 1.1.0" })).toBeDisabled();
  await page.getByRole("textbox", { name: "Version number" }).fill("3.0.0");
  await page.getByRole("button", { name: "Publish 3.0.0" }).click();
  await expect(page.getByText("GPT-only delivery v3.0.0", { exact: true })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Older versions" })).toHaveCount(0);
});

test("the version in force is chosen after seeing the plan, and only three versions are buttons", async ({ page }) => {
  await openEmpty(page);
  await palette(page).getByRole("button", { name: "State", exact: true }).click();
  await inspector(page).getByLabel("Final: work ends here").check();
  await saved(page);
  await page.getByRole("button", { name: "Publish 1.0.0" }).click();
  const inForce = page.getByRole("combobox", { name: "In force" });
  await expect(inForce).toHaveValue("");
  await inForce.selectOption({ label: "v1.0.0" });
  const dialog = page.getByRole("dialog", { name: "Put Empty project v1.0.0 in force" });
  await expect(dialog).toContainText('Create status "State 1"');
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "Put in force" }).click();
  await expect(inForce).toHaveValue("1");
  for (const next of ["1.0.1", "1.0.2", "1.0.3"]) await page.getByRole("button", { name: `Publish ${next}` }).click();
  await expect(page.getByRole("combobox", { name: "Older versions" }).locator("option")).toHaveCount(2);
  await expect(page.getByRole("button", { name: /^1\.0\.0/ })).toHaveCount(0);
});

test("compare says what changed in each flow", async ({ page }) => {
  await page.goto("/#/workflow/gpt-only");
  await page.getByRole("tab", { name: "Compare" }).click();
  await page.getByRole("combobox", { name: "Compare with" }).selectOption({ label: "v1.0.0" });
  await expect(page.getByRole("heading", { name: "What changed up to v1.1.0" })).toBeVisible();
  await expect(page.getByText("+ Validation → In Progress", { exact: true })).toBeVisible();
  await expect(page.getByText("No change.")).toHaveCount(3);
  await expectAccessible(page);
});

test("a workflow is cloned from a version of another project", async ({ page }) => {
  await openEmpty(page);
  await page.getByRole("combobox", { name: "Clone from another project" }).selectOption({ label: "GPT-only delivery v1.1.0" });
  await expect(page.getByText("Empty project v1.0.0", { exact: true })).toBeVisible();
  await expect(state(page, "Validation")).toBeVisible();
});

test("Tasks and Stories have their own canvas", async ({ page }) => {
  const story = (name: string) => canvas(page).getByLabel(`Story State ${name}`, { exact: true });
  await page.goto("/#/projects");
  await page.getByRole("button", { name: "+ Project" }).click();
  await page.getByRole("dialog").getByLabel("Name").fill("Shop");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(state(page, "To Do")).toBeVisible();
  await expect(story("Ready")).toHaveCount(0);
  await page.getByRole("tab", { name: "Stories" }).click();
  await expect(story("Ready")).toBeVisible();
  await expect(state(page, "To Do")).toHaveCount(0);
  await palette(page).getByRole("button", { name: "State", exact: true }).click();
  await expect(story("State 1")).toBeVisible();
  await page.getByRole("tab", { name: "Tasks" }).click();
  await expect(story("State 1")).toHaveCount(0);
});

test("Epics and Issues are only shown: rules can be tried and are never saved", async ({ page }) => {
  await page.goto("/#/workflow/gpt-only");
  await page.getByRole("tab", { name: "Epics" }).click();
  await expect(state(page, "Proposed")).toBeVisible();
  await expect(page.getByText("no rule runs")).toBeVisible();
  await palette(page).getByRole("button", { name: "All Stories closed" }).click();
  await transition(page, "Proposed", "Active").focus();
  await page.keyboard.press("Enter");
  await expect(inspector(page)).toContainText("All Stories closed");
  await expectAccessible(page);
  await page.getByRole("tab", { name: "Issues" }).click();
  await expect(state(page, "Needs Info")).toBeVisible();
  await page.getByRole("tab", { name: "Epics" }).click();
  await transition(page, "Proposed", "Active").focus();
  await page.keyboard.press("Enter");
  await expect(inspector(page)).not.toContainText("All Stories closed");
  await saved(page);
});

test("a conflict can also be resolved by taking the other version", async ({ page }) => {
  await openEmpty(page, "?scenario=conflict");
  await palette(page).getByRole("button", { name: "State", exact: true }).click();
  await page.getByRole("button", { name: "Discard mine and reload" }).click();
  await expect(state(page, "State 1")).toHaveCount(0);
  await palette(page).getByRole("button", { name: "State", exact: true }).click();
  await saved(page);
});

test("the draft survives leaving the editor", async ({ page }) => {
  await openEmpty(page);
  await palette(page).getByRole("button", { name: "State", exact: true }).click();
  await page.getByRole("link", { name: "Overview" }).click();
  await expect(page.getByRole("heading", { name: "Latest decisions" })).toBeVisible();
  await page.getByRole("link", { name: "Workflow", exact: true }).click();
  await expect(state(page, "State 1")).toBeVisible();
});

for (const viewport of [{ width: 1440, height: 900 }, { width: 1024, height: 768 }]) {
  test(`editor looks right at ${viewport.width}`, { tag: "@visual" }, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("/#/workflow/gpt-only");
    await transition(page, "Validation", "In Progress").focus();
    await page.keyboard.press("Enter");
    await expect(inspector(page).getByRole("heading", { name: "Transition" })).toBeVisible();
    await page.mouse.move(0, 0);
    await expect(page).toHaveScreenshot(`editor-${viewport.width}.png`);
  });
}

test("simulation looks right", { tag: "@visual" }, async ({ page }) => {
  await page.goto("/#/workflow/gpt-only");
  await page.getByRole("button", { name: "Simulate" }).click();
  // Regression: the button was cut off by the panel.
  await expect(page.getByRole("button", { name: "Run simulation" })).toBeInViewport({ ratio: 1 });
  await page.getByRole("button", { name: "Run simulation" }).click();
  await expect(result(page)).toContainText("DENY");
  await page.mouse.move(0, 0);
  await expect(page).toHaveScreenshot("simulation-1440.png");
});

test("a rule clicked with no Transition selected waits for one, and Escape cancels", async ({ page }) => {
  await page.goto("/#/workflow/gpt-only");
  const template = await rule(page, "Require", "Template");
  await template.click();
  await expect(page.getByText("Click a Transition to add Template")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByText("Click a Transition to add Template")).toHaveCount(0);
  await template.click();
  await transition(page, "To Do", "In Progress").focus();
  await page.keyboard.press("Enter");
  await expect(inspector(page).getByRole("button", { name: "Remove Template" })).toBeVisible();
});

test("Assign to sets and clears who receives the card", async ({ page }) => {
  await page.goto("/#/workflow/gpt-only");
  await transition(page, "To Do", "In Progress").focus();
  await page.keyboard.press("Enter");
  const assign = inspector(page).getByLabel("Assign to");
  await expect(assign).toHaveValue("keep");
  await assign.selectOption({ label: "GPT" });
  await saved(page);
  await revisit(page);
  await transition(page, "To Do", "In Progress").focus();
  await page.keyboard.press("Enter");
  await expect(assign).toHaveValue("actor:gpt");
  await assign.selectOption("keep");
  await expect(assign).toHaveValue("keep");
});

test("palette groups start closed, are remembered, and the width changes by keyboard", async ({ page }) => {
  await page.goto("/#/workflow/gpt-only");
  await expect(palette(page).locator("details[open]")).toHaveCount(0);
  await rule(page, "Require", "Template");
  await page.reload();
  await expect(palette(page).locator("details[open]")).toHaveCount(1);
  const width = page.getByRole("separator", { name: "Palette width" });
  const before = Number(await width.getAttribute("aria-valuenow"));
  await width.press("ArrowRight");
  await expect(width).toHaveAttribute("aria-valuenow", String(before + 16));
});

test("a planned rule can be placed and is never saved", async ({ page }) => {
  await page.goto("/#/workflow/gpt-only");
  await transition(page, "To Do", "In Progress").focus();
  await page.keyboard.press("Enter");
  await palette(page).locator("summary", { hasText: "Git" }).click();
  await palette(page).getByRole("button", { name: "Create Branch" }).click();
  await expect(inspector(page).getByRole("button", { name: "Remove Create Branch" })).toBeVisible();
  await revisit(page);
  await transition(page, "To Do", "In Progress").focus();
  await page.keyboard.press("Enter");
  await expect(inspector(page).getByRole("button", { name: "Remove Create Branch" })).toHaveCount(0);
});

test("All Tasks closed is offered only to a workflow that has Stories", async ({ page }) => {
  await page.goto("/#/workflow/empty");
  await rule(page, "Require", "Template");
  await expect(palette(page).getByRole("button", { name: "All Tasks closed" })).toHaveCount(0);
});

test("19-20/12: the palette of a Task workflow offers exactly these rules", async ({ page }) => {
  await page.goto("/#/workflow/gpt-only");
  const group = (name: string) => palette(page).locator("details", { has: page.locator("summary", { hasText: name }) });
  for (const name of ["Require", "Effects", "Git"]) await group(name).locator("summary").click();
  await expect(group("Require").getByRole("button")).toHaveText(["Template"]);
  await expect(group("Effects").getByRole("button")).toHaveText(["Set Blocked", "Notify Actor", "Create Continuation"]);
  await expect(group("Git").getByRole("button")).toHaveText(["Require Merge Context", "Require CI Passing", "Create Branch", "Commit", "Push", "Merge", "Delete Branch"]);
});

test("19-20/12: Assign to offers keep, By Execution Type, and each actor", async ({ page }) => {
  await page.goto("/#/workflow/gpt-only");
  await transition(page, "To Do", "In Progress").focus();
  await page.keyboard.press("Enter");
  await expect(inspector(page).getByLabel("Assign to").locator("option")).toHaveText(["Keep the assignee", "By Execution Type (Actors)", "Product Owner", "GPT", "Auditor"]);
});

test("who moves the Story when its last Task closes is chosen on All Tasks closed", async ({ page }) => {
  await page.goto("/#/projects");
  await page.getByRole("button", { name: "+ Project" }).click();
  await page.getByRole("dialog").getByLabel("Name").fill("Shop");
  await page.getByRole("button", { name: "Create project" }).click();
  await page.getByRole("tab", { name: "Stories" }).click();
  const open = async () => {
    await transition(page, "In Progress", "Validation").focus();
    await page.keyboard.press("Enter");
  };
  await open();
  const mover = inspector(page).getByLabel("Moved by");
  await expect(mover).toHaveValue("");
  await expect(mover.locator("option").first()).toHaveText("NOMOS");
  await mover.selectOption({ label: "GPT" });
  await saved(page);
  await revisit(page);
  await page.getByRole("tab", { name: "Stories" }).click();
  await open();
  await expect(mover).toHaveValue("gpt");
  await mover.selectOption("");
  await saved(page);
  await transition(page, "Validation", "Done").focus();
  await page.keyboard.press("Enter");
  await expect(inspector(page).getByRole("button", { name: "Remove All Tasks closed" })).toBeVisible();
  await expect(inspector(page).getByLabel("Moved by")).toHaveCount(0);
});

/** A version in force with one final State, made through the screen. */
async function openInForce(page: Page) {
  await openEmpty(page);
  await palette(page).getByRole("button", { name: "State", exact: true }).click();
  await inspector(page).getByLabel("Final: work ends here").check();
  await saved(page);
  await page.getByRole("button", { name: "Publish 1.0.0" }).click();
  const inForce = page.getByRole("combobox", { name: "In force" });
  await inForce.selectOption({ label: "v1.0.0" });
  await page.getByRole("dialog").getByRole("button", { name: "Put in force" }).click();
  await expect(inForce).toHaveValue("1");
  await state(page, "State 1").click();
}
const editSwitch = (page: Page) => page.getByRole("button", { name: "Edit", exact: true });
const final = (page: Page) => inspector(page).getByLabel("Final: work ends here");

test("#218: the version in force changes only between Edit on and Edit off, and keeps its number", async ({ page }) => {
  await openInForce(page);
  await expect(editSwitch(page)).toHaveAttribute("aria-pressed", "false");
  await expect(palette(page).getByRole("button", { name: "State", exact: true })).toBeDisabled();
  await expect(final(page)).toBeDisabled();

  await editSwitch(page).click();
  await expect(page.getByRole("status").filter({ hasText: "Editing v1.0.0" })).toBeVisible();
  await final(page).uncheck();
  await expectAccessible(page);
  // Kept while moving between screens, and nothing is in force yet.
  await revisit(page);
  await state(page, "State 1").click();
  await expect(final(page)).not.toBeChecked();
  await expect(editSwitch(page)).toHaveAttribute("aria-pressed", "true");

  await editSwitch(page).click();
  await expect(page.getByText("Empty project v1.0.0 is in force with your changes")).toBeVisible();
  await expect(editSwitch(page)).toHaveAttribute("aria-pressed", "false");
  await expect(final(page)).not.toBeChecked();
  await expect(page.getByRole("combobox", { name: "In force" })).toHaveValue("1");
  // Off again: nothing takes the screen away from what is in force, undo included.
  await editSwitch(page).click();
  await final(page).check();
  await editSwitch(page).click();
  await expect(editSwitch(page)).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();
  await page.keyboard.press("Control+z");
  await expect(final(page)).toBeChecked();
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Audit" }).click();
  await expect(page.getByText("Workflow 1.0.0 edited in force: State 1")).toHaveCount(2);
});

test("#218: an edit that cannot be in force stays in edit mode, and Cancel drops it", async ({ page }) => {
  await openInForce(page);
  await editSwitch(page).click();
  await palette(page).getByRole("button", { name: "State", exact: true }).click();
  await inspector(page).getByLabel("Name").fill("State 1");
  await inspector(page).getByLabel("Name").press("Enter");
  await editSwitch(page).click();
  await expect(page.getByRole("alert")).toContainText("Not saved: fix the error under Problems. v1.0.0 stays in force as it was.");
  await expect(editSwitch(page)).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(canvas(page).getByLabel(/^State /)).toHaveCount(1);
  await expect(editSwitch(page)).toHaveAttribute("aria-pressed", "false");
});
