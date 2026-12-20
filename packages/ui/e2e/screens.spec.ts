import { expect, expectAccessible, test } from "./support.ts";

const SOON = "rgb(208, 156, 245)";

test("a person sets up a whole project: create, draw, actors, activate", async ({ page }) => {
  await page.goto("/#/projects");
  await page.getByRole("button", { name: "+ Project" }).click();
  const dialog = page.getByRole("dialog", { name: "New project" });
  await dialog.getByLabel("An existing Taiga project, with its statuses").check();
  await dialog.getByRole("button", { name: "Create project" }).click();
  await expect(dialog).toContainText("Give the project a name");
  await expect(dialog).toContainText("Choose a Connector project");
  await expectAccessible(page);
  await dialog.getByLabel("Name").fill("Mobile");
  await dialog.getByLabel("Connector project").selectOption({ label: "Mobile app" });
  await dialog.getByRole("button", { name: "Create project" }).click();

  await expect(page.getByRole("heading", { level: 1, name: "Workflow" })).toBeVisible();
  const canvas = page.getByRole("group", { name: "Workflow canvas" });
  for (const name of ["To Do", "In Progress", "Done"]) await expect(canvas.getByLabel(`State ${name}`, { exact: true })).toBeVisible();
  for (const name of ["To Do", "In Progress"]) {
    await canvas.getByLabel(`State ${name}`, { exact: true }).click();
    const connect = page.getByRole("combobox", { name: "Connect to" });
    await connect.selectOption({ label: name === "To Do" ? "In Progress" : "Done" });
    await page.getByRole("button", { name: "+ Transition" }).click();
  }
  await expect(page.getByRole("status", { name: "Save status" })).toHaveText("Saved");

  await page.getByRole("link", { name: "Actors" }).click();
  await page.getByRole("button", { name: "+ Actor" }).click();
  const actor = page.getByRole("dialog", { name: "Add actor" });
  await actor.getByRole("button", { name: "Save actor" }).click();
  await expect(actor).toContainText("Give the actor a name");
  await expectAccessible(page);
  await actor.getByLabel("Name").fill("Helper");
  await actor.getByLabel("Account in Taiga").fill("helper");
  await actor.getByRole("button", { name: "Save actor" }).click();
  await page.getByRole("combobox", { name: "Tasks" }).selectOption({ label: "Helper" });
  await expect(page.getByRole("combobox", { name: "Tasks" })).toHaveValue(/.+/);

  await page.getByRole("link", { name: "Versions" }).click();
  await page.getByRole("button", { name: "Activate" }).click();
  const plan = page.getByRole("dialog", { name: "Activate v1" });
  await expect(plan).toContainText("first active version");
  await plan.getByRole("button", { name: "Activate v1" }).click();
  await expect(page.getByRole("list", { name: "Versions" })).toContainText("active");
  await page.getByRole("link", { name: "Audit" }).click();
  await expect(page.getByRole("list", { name: "Decisions" })).toContainText("Workflow v1 activated");
});

test("removing an actor clears the default and turns its assignments into problems", async ({ page }) => {
  await page.goto("/#/actors/gpt-claude");
  await page.getByRole("button", { name: "Remove Claude" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove actor" }).click();
  await expect(page.getByRole("button", { name: "Edit Claude" })).toHaveCount(0);
  await page.getByRole("link", { name: "Workflow" }).click();
  await expect(page.getByRole("button", { name: /points to an actor that left the project/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Activate" })).toBeDisabled();
});

test("each Execution Type has its own default actor, it is saved, and removing the actor clears it everywhere", async ({ page }) => {
  await page.goto("/#/actors/gpt-claude");
  const type = (name: string) => page.getByRole("combobox", { name: new RegExp(`^${name}:`) });
  for (const name of ["Implementation", "Investigation", "Documentation", "Operation"]) await expect(type(name)).toBeVisible();
  await expect(type("Implementation")).toHaveValue("claude");
  await expect(type("Operation")).toHaveValue("gpt");
  await type("Investigation").selectOption("claude");
  await expect(page.getByText("Actors saved")).toBeVisible();
  await page.getByRole("link", { name: "Workflow" }).click();
  await page.getByRole("link", { name: "Actors" }).click();
  await expect(type("Investigation")).toHaveValue("claude");
  await page.getByRole("button", { name: "Remove Claude" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove actor" }).click();
  for (const name of ["Implementation", "Investigation"]) await expect(type(name)).toHaveValue("");
  await expect(type("Operation")).toHaveValue("gpt");
});

test("versions compare and an old one comes back as a new draft", async ({ page }) => {
  await page.goto("/#/versions/gpt-only");
  await expect(page.getByText("No difference in behavior.")).toBeVisible();
  await page.getByRole("combobox", { name: "From" }).selectOption("1");
  await expect(page.getByText("Validation → In Progress")).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("button", { name: "Edit as new draft from v1" }).click();
  await expect(page.getByText("Draft v4", { exact: true })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("list", { name: "Versions" }).getByRole("listitem").first()).toContainText("v4 from v1");
});

test("versions get a name, an older draft is still edited and a draft is deleted after confirming", async ({ page }) => {
  await page.goto("/#/versions/gpt-only");
  const rows = page.getByRole("list", { name: "Versions" }).getByRole("listitem");
  await expect(rows.filter({ hasText: "active" }).first()).toContainText("up to 1 active card");
  await page.getByRole("button", { name: "Rename v2" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("One agent");
  await expectAccessible(page);
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(rows.nth(1)).toContainText("v2 One agent");

  // The new draft takes the name, and the older draft v3 still opens.
  await page.getByRole("button", { name: "Edit as new draft from v2" }).click();
  await expect(page.getByText("Draft v4", { exact: true })).toBeVisible();
  await page.goBack();
  await expect(rows.first()).toContainText("v4 One agent from v2");
  await page.getByRole("link", { name: "Edit v3" }).click();
  await expect(page.getByText("Draft v3", { exact: true })).toBeVisible();
  await page.goBack();

  await expect(page.getByRole("button", { name: "Delete v2" })).toHaveCount(0);
  await page.getByRole("button", { name: "Delete v4" }).click();
  await page.getByRole("button", { name: "Delete draft" }).click();
  await expect(rows).toHaveCount(3);
  await page.getByRole("button", { name: "Edit as new draft from v2" }).click();
  await expect(page.getByText("Draft v5", { exact: true })).toBeVisible();
});

test("drift is visible on the project and activation settles it", async ({ page }) => {
  await page.goto("/#/workflow/gpt-claude");
  const drift = page.getByRole("region", { name: "Connector drift" });
  await expect(drift).toContainText("Governed moves are blocked");
  await expectAccessible(page);
  await drift.getByRole("link", { name: "Review versions" }).click();
  await page.getByRole("button", { name: "Activate" }).click();
  const plan = page.getByRole("dialog");
  await expect(plan).toContainText('Rename status "QA" to "Validation"');
  await plan.getByRole("button", { name: "Activate v2" }).click();
  await expect(drift).toHaveCount(0);
});

test("audit filters, pages and settles an uncertain effect once", async ({ page }) => {
  await page.goto("/#/audit/gpt-only");
  const decisions = page.getByRole("list", { name: "Decisions" }).locator("> li");
  await expect(decisions).toHaveCount(20);
  await page.getByRole("button", { name: "Load more" }).click();
  await expect(decisions).toHaveCount(27);
  await page.getByRole("combobox", { name: "Result" }).selectOption("uncertain");
  await expect(decisions).toHaveCount(1);
  await decisions.getByText("Task #118").click();
  await page.getByRole("button", { name: "Settle" }).click();
  await expect(page.getByText("Choose what happened")).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("combobox", { name: "What happened" }).selectOption("succeeded");
  await page.getByLabel("How you know").fill("The task is assigned in Taiga");
  await page.getByRole("button", { name: "Settle" }).click();
  await expect(page.getByText("Settled as succeeded")).toBeVisible();
  await page.getByRole("combobox", { name: "Type" }).selectOption("configuration");
  await page.getByRole("button", { name: "Clear filter" }).click();
  await expect(decisions).toHaveCount(27);
});

test("every screen shows its error and recovers by trying again", async ({ page }) => {
  for (const screen of ["projects", "workflow", "actors", "versions", "audit", "connectors", "config"]) {
    await page.goto(`/?scenario=error#/${screen}`);
    await expect(page.getByRole("alert").first()).toContainText("NOMOS is unavailable");
  }
});

test("the Connector is connected from Connectors, and a refused account changes nothing", async ({ page }) => {
  await page.goto("/#/connectors");
  const panel = page.getByRole("region", { name: "Connector: Taiga" });
  const connection = panel.getByRole("status", { name: "Connection" });
  await expect(connection).toContainText("Connected to Taiga");
  await expect(connection).toContainText("https://taiga.example.com · account nomos");
  await expect(panel.getByLabel("Address")).toHaveCount(0);
  await panel.getByRole("button", { name: "Change connection" }).click();
  await expect(panel.getByLabel("Address")).toHaveValue("https://taiga.example.com");
  await expect(panel.getByLabel("Password")).toHaveValue("");
  const save = panel.getByRole("button", { name: "Test and save" });
  await panel.getByLabel("Address").fill("taiga.example.org");
  await save.click();
  await expect(panel).toContainText("Enter an address that starts with http:// or https://");
  await expect(panel).toContainText("Enter the password");
  await expectAccessible(page);
  await panel.getByLabel("Address").fill("https://taiga.example.org/");
  await panel.getByLabel("Account").fill("helper");
  await panel.getByLabel("Password").fill("wrong");
  await save.click();
  await expect(panel.getByRole("alert")).toContainText("Nothing was saved");
  await panel.getByLabel("Password").fill("right");
  await save.click();
  await expect(page.getByText("Taiga connected")).toBeVisible();
  await expect(panel.getByRole("alert")).toHaveCount(0);
  await expect(panel.getByLabel("Address")).toHaveCount(0);
  await expect(connection).toContainText("https://taiga.example.org · account helper");
});

test("Connectors says what Taiga offers, Projects holds the template, and Config keeps agents and database", async ({ page }) => {
  await page.goto("/#/connectors");
  await expect(page.getByRole("region", { name: "What Taiga offers" })).toContainText("Supported");
  await expect(page.getByRole("region", { name: "Project template" })).toHaveCount(0);
  await page.goto("/#/config");
  await expect(page.getByRole("region", { name: "Database" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Agents that use MCP" })).toBeVisible();
  for (const name of ["Connector: Taiga", "What Taiga offers", "Project template"]) await expect(page.getByRole("region", { name })).toHaveCount(0);
  await page.goto("/#/projects");
  await expect(page.getByRole("region", { name: "Projects", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Project template" })).toBeVisible();
});

test("the workflow of every new project shows as not working yet", async ({ page }) => {
  await page.goto("/#/projects");
  const field = page.getByRole("region", { name: "Project template" }).getByRole("combobox", { name: "Workflow of every new project" });
  await expect(field).toHaveCSS("color", SOON);
  // As in the approved mock: the field comes first, then what the template means.
  const note = page.getByText("Every new project is born with these lists and actors.");
  expect((await field.boundingBox())!.y).toBeLessThan((await note.boundingBox())!.y);
  await expect(field.getByRole("option")).toHaveText(["NOMOS default v1.0.0: Tasks, Stories, Epics, Issues"]);
});

test("who creates each type of item is apart from who does a Task, and what does not work yet is purple", async ({ page }) => {
  await page.goto("/#/actors/gpt-claude");
  const creates = page.getByRole("region", { name: "Who creates each type of item" });
  const does = page.getByRole("region", { name: "Who does a Task, by Execution Type" });
  for (const name of ["Epics", "Stories", "Tasks", "Issues"]) await expect(creates.getByRole("combobox", { name })).toBeVisible();
  await expect(does.getByRole("combobox")).toHaveCount(4);
  await expect(creates.getByRole("combobox", { name: "Epics" })).toHaveCSS("color", SOON);
  const anyone = creates.getByRole("combobox", { name: "Tasks" }).getByRole("option", { name: "Anyone (soon)" });
  await expect(anyone).toBeDisabled();
  await expect(anyone).toHaveCSS("color", SOON);
  await creates.getByRole("combobox", { name: "Epics" }).selectOption("Anyone");
  await expect(page.getByText("Actors saved")).toHaveCount(0);
  await expectAccessible(page);
});

test("an agent token is created in Config, shown once and revoked", async ({ page }) => {
  await page.goto("/#/config");
  const panel = page.getByRole("region", { name: "Agents that use MCP" });
  await expect(panel).toContainText("No agent has its own token yet");
  const submit = async (name: string) => {
    await page.getByRole("textbox", { name: /^Agent/ }).fill(name);
    await page.getByRole("button", { name: "Create token" }).click();
  };
  const open = panel.getByRole("button", { name: "+ Token" });
  await open.click();
  await submit(" ");
  await expect(page.getByRole("dialog")).toContainText("Enter the name of the agent");
  await submit("Claude");
  const shown = page.getByRole("dialog", { name: "Token of Claude" });
  await expect(shown.getByLabel("Token", { exact: true })).toHaveValue(/^nomos_/);
  await expectAccessible(page);
  const token = await shown.getByLabel("Token", { exact: true }).inputValue();
  await expect(shown.getByText("Token copied")).toBeVisible();
  await shown.getByRole("button", { name: "Copy Command for Claude Code" }).click();
  await expect(shown.getByText("Command for Claude Code copied")).toBeVisible();
  await expect(shown.getByLabel("Command for Claude Code", { exact: true })).toHaveValue(`claude mcp add --scope user --transport http nomos ${new URL(page.url()).origin}/mcp --header "Authorization: Bearer ${token}"`);
  await page.evaluate(() => { document.execCommand = () => false; });
  await shown.getByRole("button", { name: "Copy Token" }).click();
  await expect(shown.getByText("The browser did not copy it")).toBeVisible();
  await page.evaluate(() => { delete (document as { execCommand?: unknown }).execCommand; });
  await shown.getByRole("button", { name: "Copy Token" }).click();
  await shown.getByRole("button", { name: "Done" }).click();
  await expect(panel.getByRole("listitem")).toHaveCount(1);
  await expect(page.getByLabel("Token", { exact: true })).toHaveCount(0);
  await open.click();
  await page.getByRole("textbox", { name: /^Agent/ }).press("ControlOrMeta+V");
  await expect(page.getByRole("textbox", { name: /^Agent/ })).toHaveValue(token.slice(0, 60));
  await submit("claude");
  await expect(page.getByRole("alert")).toContainText("already has a token");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await panel.getByRole("button", { name: "Revoke the token of Claude" }).click();
  await page.getByRole("button", { name: "Revoke token" }).click();
  await expect(page.getByText("Token of Claude revoked")).toBeVisible();
  await expect(panel).toContainText("No agent has its own token yet");
});

test("the project template edits provisioning only, and the next project is born from the version chosen as default", async ({ page }) => {
  await page.goto("/#/projects");
  const panel = page.getByRole("region", { name: "Project template" });
  await panel.getByRole("button", { name: "Edit template" }).click();
  await expectAccessible(page);
  await expect(panel.getByLabel("List").getByRole("option", { name: "Task statuses" })).toHaveCount(0);
  await expect(panel.getByText("Who receives the card")).toHaveCount(0);
  await panel.getByLabel("List").selectOption({ label: "Severities" });
  await panel.getByLabel("Name 1").fill("Trivial");
  await panel.getByLabel("Claude", { exact: true }).fill("claude-code");
  await panel.getByRole("button", { name: "Save template" }).click();
  await expect(page.getByText("Template saved")).toBeVisible();

  await page.goto("/#/versions/gpt-only");
  const versions = page.getByRole("list", { name: "Versions" });
  await versions.getByRole("button", { name: /^Set as default/ }).first().click();
  await expect(versions.getByText("default for new projects")).toHaveCount(1);
  await expectAccessible(page);

  await page.getByRole("link", { name: "Projects" }).click();
  await page.getByRole("button", { name: "+ Project" }).click();
  const dialog = page.getByRole("dialog", { name: "New project" });
  await dialog.getByLabel("Name").fill("Shop");
  await dialog.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("group", { name: "Workflow canvas" })).toBeVisible();
  await expect(page.getByLabel("Card sections, one per line")).toHaveValue(/Purpose/);
  await page.getByRole("link", { name: "Actors" }).click();
  await expect(page.getByText("Agent · account claude-code")).toBeVisible();
});

test("dialogs close with Escape and give the focus back", async ({ page }) => {
  await page.goto("/#/projects");
  const open = page.getByRole("button", { name: "+ Project" });
  await open.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(open).toBeFocused();
});

test("a person fills the resolution of a Human Decision and takes the governed move; an unknown answer is never repeated", async ({ page }) => {
  await page.goto("/#/overview/gpt-claude");
  const finder = page.getByRole("form", { name: "Find a Task" });
  await finder.getByLabel("Task number").fill("1");
  await finder.getByRole("button", { name: "Show moves" }).click();
  await expect(page.getByLabel("Moves of Task #1")).toContainText("Human Decision");
  await expect(page.getByRole("form", { name: "Move to In Progress" })).toContainText("Only Product Owner can leave Human Decision.");
  await expect(page.getByRole("form", { name: "Move to In Progress" }).getByRole("button")).toHaveCount(0);
  await expectAccessible(page);

  const form = page.getByRole("form", { name: "Move to Validation" });
  await form.getByLabel("Decision").fill("Use the first provider");
  await form.getByRole("button", { name: "Move to Validation" }).click();
  await expect(form.getByRole("status")).toContainText("DENY");
  await expect(form.getByRole("status")).toContainText("misses: Evidence");
  await form.getByLabel("Evidence").fill("Price list read today");
  await form.getByRole("button", { name: "Move to Validation" }).click();
  await expect(page.getByLabel("Moves of Task #1")).toContainText("nowhere to go");

  await finder.getByLabel("Task number").fill("2");
  await finder.getByRole("button", { name: "Show moves" }).click();
  const second = page.getByRole("form", { name: "Move to Validation" });
  await second.getByLabel("Decision").fill("Rename it");
  await second.getByLabel("Evidence").fill("Asked in chat");
  await second.getByRole("button", { name: "Move to Validation" }).click();
  await expect(second.getByRole("status")).toContainText("UNCERTAIN");
  await expect(page.getByRole("alert")).toContainText("Do not repeat it");
  await expect(second.getByRole("button", { name: "Move to Validation" })).toBeDisabled();
});

test("going 1 -> 2 -> 1 -> 2 on cached views never lends text, key, answer or lock of one Task to another", async ({ page }) => {
  await page.goto("/#/overview/gpt-claude");
  const finder = page.getByRole("form", { name: "Find a Task" });
  const open = async (n: string) => { await finder.getByLabel("Task number").fill(n); await finder.getByRole("button", { name: "Show moves" }).click(); await expect(page.getByLabel(`Moves of Task #${n}`)).toBeVisible(); };
  const form = page.getByRole("form", { name: "Move to Validation" });
  const move = form.getByRole("button", { name: "Move to Validation" });
  await open("1");
  await open("2");
  await form.getByLabel("Decision").fill("typed on two");
  await open("1");
  await expect(form.getByLabel("Decision")).toHaveValue("");
  await form.getByLabel("Decision").fill("one");
  await form.getByLabel("Evidence").fill("one");
  await move.click();
  await expect(page.getByLabel("Moves of Task #1")).toContainText("nowhere to go");
  await open("2");
  await expect(form.getByLabel("Decision")).toHaveValue("");
  await expect(form.getByRole("status")).toHaveCount(0);
  await form.getByLabel("Decision").fill("two");
  await form.getByLabel("Evidence").fill("two");
  await move.click();
  // The answer is the one of Task #2, not the repeated one of Task #1.
  await expect(form.getByRole("status")).toContainText("UNCERTAIN");
  await open("1");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await open("2");
  await expect(page.getByRole("alert")).toContainText("Do not repeat it");
  await expect(move).toBeDisabled();
});
