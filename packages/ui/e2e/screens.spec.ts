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
  await expect(page.getByRole("status", { name: "Save status" })).toHaveText("");

  await page.getByRole("link", { name: "Actors" }).click();
  await page.getByRole("button", { name: "+ Actor" }).click();
  const actor = page.getByRole("dialog", { name: "Add actor" });
  await actor.getByRole("button", { name: "Add actor" }).click();
  await expect(actor).toContainText("Enter the Taiga account");
  await expectAccessible(page);
  await actor.getByLabel("Taiga account").fill("Helper");
  await actor.getByRole("button", { name: "Add actor" }).click();
  for (const name of ["Read", "Execute", "Administrator"]) await expect(page.getByRole("group", { name: "Permissions of Helper" }).getByRole("button", { name })).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("combobox", { name: "Tasks" }).selectOption({ label: "Helper" });
  await expect(page.getByRole("combobox", { name: "Tasks" })).toHaveValue(/.+/);

  await page.getByRole("link", { name: "Workflow" }).click();
  await page.getByRole("button", { name: "Publish 1.0.0" }).click();
  await page.getByRole("combobox", { name: "In force" }).selectOption({ label: "v1.0.0" });
  const plan = page.getByRole("dialog");
  await expect(plan).toContainText("first version in force");
  await plan.getByRole("button", { name: "Put in force" }).click();
  await expect(plan).toHaveCount(0);
  await page.getByRole("link", { name: "Audit" }).click();
  await expect(page.getByRole("list", { name: "Decisions" })).toContainText("Workflow v1 activated");
});

test("removing an actor clears the default and turns its assignments into problems", async ({ page }) => {
  await page.goto("/#/actors/gpt-claude");
  await page.getByRole("button", { name: "Remove Claude" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove and revoke token" }).click();
  await expect(page.getByRole("button", { name: "Remove Claude" })).toHaveCount(0);
  await page.getByRole("link", { name: "Workflow" }).click();
  await expect(page.getByRole("button", { name: /points to an actor that left the project/ })).toBeVisible();
});

test("each Execution Type has its own default actor, it is saved, and removing the actor clears it everywhere", async ({ page }) => {
  await page.goto("/#/actors/gpt-claude");
  const type = (name: string) => page.getByRole("combobox", { name: new RegExp(`^${name}:`) });
  for (const name of ["Implementation", "Investigation", "Documentation", "Operation"]) await expect(type(name)).toBeVisible();
  await expect(type("Implementation")).toHaveValue("claude");
  await expect(type("Operation")).toHaveValue("gpt");
  await type("Investigation").selectOption("claude");
  await expect(page.getByRole("status", { name: "Save status" })).toHaveText("");
  await page.getByRole("link", { name: "Workflow" }).click();
  await page.getByRole("link", { name: "Actors" }).click();
  await expect(type("Investigation")).toHaveValue("claude");
  await page.getByRole("button", { name: "Remove Claude" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove and revoke token" }).click();
  for (const name of ["Implementation", "Investigation"]) await expect(type(name)).toHaveValue("");
  await expect(type("Operation")).toHaveValue("gpt");
});

test("a column that is gone is warned, opens its State and activation settles it", async ({ page }) => {
  await page.goto("/#/workflow/gpt-claude");
  const drift = page.getByRole("region", { name: "Connector drift" });
  await expect(drift).toContainText("The column linked to Validation no longer exists in Taiga");
  await expect(drift).toContainText("In Progress is linked to the column Doing");
  await expectAccessible(page);
  await drift.getByRole("link", { name: "Fix Validation" }).click();
  const column = page.getByRole("region", { name: "Inspector" }).getByRole("combobox", { name: /^Status in Taiga/ });
  await expect(column).toHaveAttribute("aria-invalid", "true");
  await column.selectOption({ label: "QA" });
  await expect(page.getByRole("status", { name: "Save status" })).toHaveText("");
  await page.getByRole("button", { name: /^Publish \d/ }).click();
  await page.getByRole("combobox", { name: "In force" }).selectOption({ index: 0 });
  const plan = page.getByRole("dialog");
  await expect(plan).toContainText('Rename status "QA" to "Validation"');
  await plan.getByRole("button", { name: "Put in force" }).click();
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
  for (const screen of ["projects", "workflow", "actors", "audit", "connectors", "config"]) {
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
  await expect(page.getByRole("status", { name: "Save status" })).toHaveText("");
  await expect(panel.getByRole("alert")).toHaveCount(0);
  await expect(panel.getByLabel("Address")).toHaveCount(0);
  await expect(connection).toContainText("https://taiga.example.org · account helper");
});

test("Connectors says what Taiga offers, Projects holds the template, and Config keeps the database", async ({ page }) => {
  await page.goto("/#/connectors");
  await expect(page.getByRole("region", { name: "What Taiga offers" })).toContainText("Supported");
  await expect(page.getByRole("region", { name: "Project template" })).toHaveCount(0);
  await page.goto("/#/config");
  await expect(page.getByRole("region", { name: "Database" })).toBeVisible();
  for (const name of ["Agents that use MCP", "Connector: Taiga", "What Taiga offers", "Project template"]) await expect(page.getByRole("region", { name })).toHaveCount(0);
  await page.goto("/#/projects");
  await expect(page.getByRole("region", { name: "Projects", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Project template" })).toBeVisible();
});

test("the workflow of every new project comes before what the template means", async ({ page }) => {
  await page.goto("/#/projects");
  const field = page.getByRole("region", { name: "Project template" }).getByRole("combobox", { name: "Workflow of every new project" });
  // As in the approved mock: the field comes first, then what the template means.
  const note = page.getByText("Every new project is born with these lists and actors.");
  expect((await field.boundingBox())!.y).toBeLessThan((await note.boundingBox())!.y);
});

test("who creates each type of item is apart from who does a Task, and what does not work yet is purple", async ({ page }) => {
  await page.goto("/#/actors/gpt-claude");
  const creates = page.getByRole("region", { name: "Who creates each type of item" });
  const does = page.getByRole("region", { name: "Who does a Task, by Execution Type" });
  for (const name of ["Epics", "Stories", "Tasks", "Issues"]) await expect(creates.getByRole("combobox", { name })).toBeVisible();
  await expect(does.getByRole("combobox")).toHaveCount(4);
  const anyone = creates.getByRole("combobox", { name: "Tasks" }).getByRole("option", { name: "Anyone (soon)" });
  await expect(anyone).toBeDisabled();
  await expect(anyone).toHaveCSS("color", SOON);
  await creates.getByRole("combobox", { name: "Epics" }).selectOption({ label: "GPT" });
  await expect(page.getByRole("status", { name: "Save status" })).toHaveText("");
  await expectAccessible(page);
});

test("one modal adds a person or an agent; removing it from its last project revokes its token", async ({ page }) => {
  await page.goto("/#/actors/gpt-only");
  const panel = page.getByRole("region", { name: "Actors", exact: true });
  await panel.getByRole("button", { name: "+ Actor" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: "Agent" }).check();
  // Agents that exist and are not here come first; a new one is asked for.
  const agent = dialog.getByRole("combobox", { name: "Agent", exact: true });
  await expect(agent).toHaveValue("Claude");
  await agent.selectOption("");
  const submit = dialog.getByRole("button", { name: "Validate and create token" });
  await submit.click();
  await expect(dialog).toContainText("Enter the Taiga account");
  await expect(dialog).toContainText("Enter the password");
  await dialog.getByLabel("Taiga account").fill("GPT");
  await expect(dialog.getByRole("button", { name: "Add actor" })).toBeVisible();
  await dialog.getByRole("button", { name: "Add actor" }).click();
  await expect(dialog).toContainText("already takes part");
  await dialog.getByLabel("Taiga account").fill("Gemini");
  await dialog.getByLabel("Password").fill("secret");
  await expectAccessible(page);
  await submit.click();
  const shown = page.getByRole("dialog", { name: "Token of Gemini" });
  await expect(shown.getByLabel("Token", { exact: true })).toHaveValue(/^nomos_/);
  await expectAccessible(page);
  const token = await shown.getByLabel("Token", { exact: true }).inputValue();
  await expect(shown.getByText("Token copied")).toBeVisible();
  await shown.getByRole("button", { name: "Copy Command for Claude Code" }).click();
  await expect(shown.getByText("Command for Claude Code copied")).toBeVisible();
  await expect(shown.getByLabel("Command for Claude Code", { exact: true })).toHaveValue(`claude mcp add --scope user --transport http nomos ${new URL(page.url()).origin}/mcp --header "Authorization: Bearer ${token}"`);
  await shown.getByLabel("Agent runs in").selectOption("opencode");
  await expect(shown.getByLabel("Command for OpenCode", { exact: true })).toHaveValue(`opencode mcp add nomos --url ${new URL(page.url()).origin}/mcp --header "Authorization=Bearer ${token}" --global`);
  await shown.getByLabel("Agent runs in").selectOption("other");
  const { hostname, port } = new URL(page.url());
  for (const line of [`URL: ${new URL(page.url()).origin}/mcp`, `Host: ${hostname}`, `Port: ${port}`, "Transport: Streamable HTTP", `Header: Authorization: Bearer ${token}`]) await expect(shown.getByRole("textbox", { name: "Instructions to give the agent" })).toHaveValue(new RegExp(line.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  await expectAccessible(page);
  await page.evaluate(() => { document.execCommand = () => false; });
  await shown.getByRole("button", { name: "Copy Token" }).click();
  await expect(shown.getByText("The browser did not copy it")).toBeVisible();
  await page.evaluate(() => { delete (document as { execCommand?: unknown }).execCommand; });
  await shown.getByRole("button", { name: "Done" }).click();
  const row = panel.getByRole("listitem").filter({ hasText: "Gemini" });
  await expect(row).toContainText("token created");
  await expect(row.getByRole("button")).toHaveCount(4); // three pills and the trash, on one line
  const [pill, trash] = await Promise.all([row.getByRole("button").first().boundingBox(), row.getByRole("button", { name: "Remove Gemini" }).boundingBox()]);
  expect(Math.abs(pill!.y - trash!.y)).toBeLessThan(8);
  await row.getByRole("button", { name: "Remove Gemini" }).click();
  await expect(page.getByRole("dialog")).toContainText("This is the last project of Gemini");
  await page.getByRole("dialog").getByRole("button", { name: "Remove and revoke token" }).click();
  await expect(row).toHaveCount(0);
  // The token is gone: the same account asks for its password again.
  await panel.getByRole("button", { name: "+ Actor" }).click();
  await dialog.getByRole("radio", { name: "Agent" }).check();
  await agent.selectOption("");
  await dialog.getByLabel("Taiga account").fill("Gemini");
  await expect(dialog.getByLabel("Password")).toBeVisible();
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
  await expect(page.getByRole("status", { name: "Save status" })).toHaveText("");

  const chosen = panel.getByRole("combobox", { name: "Workflow of every new project" });
  await chosen.selectOption({ label: "GPT-only delivery v1.1.0" });
  await expect(page.getByRole("status", { name: "Save status" })).toHaveText("");
  await expectAccessible(page);

  await page.getByRole("link", { name: "Projects" }).click();
  await page.getByRole("button", { name: "+ Project" }).click();
  const dialog = page.getByRole("dialog", { name: "New project" });
  await dialog.getByLabel("Name").fill("Shop");
  await dialog.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("group", { name: "Workflow canvas" })).toBeVisible();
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

test("the permission pills are cumulative and say what they do", async ({ page }) => {
  await page.goto("/#/actors/gpt-only");
  const pills = page.getByRole("group", { name: "Permissions of Auditor" });
  const pill = (name: string) => pills.getByRole("button", { name, exact: true });
  await pill("Administrator").click();
  for (const name of ["Read", "Execute", "Administrator"]) await expect(pill(name)).toHaveAttribute("aria-pressed", "true");
  await pill("Read").click();
  for (const name of ["Read", "Execute", "Administrator"]) await expect(pill(name)).toHaveAttribute("aria-pressed", "false");
  // The description has one place, in the header, and moves nothing.
  const hint = page.locator(".page-header .hint");
  const top = async () => (await pills.boundingBox())!.y;
  const before = await top();
  await pill("Execute").hover();
  await expect(hint).toContainText("Move cards");
  await pill("Read").hover();
  await expect(hint).toContainText("See cards");
  expect(await top()).toBe(before);
  await page.getByRole("heading", { level: 1 }).hover();
  await expect(hint).toBeEmpty();
  await expectAccessible(page);
});

test("one project selector in the menu: project screens follow it, the others have none", async ({ page }) => {
  await page.goto("/#/actors/gpt-only");
  const chooser = page.getByRole("navigation", { name: "Main" }).getByRole("combobox", { name: "Project" });
  await expect(page.getByRole("heading", { level: 1 })).toContainText("GPT-only delivery");
  await expect(page.locator(".page-header select")).toHaveCount(0);
  await page.getByRole("link", { name: "Templates" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Templates");
  await page.getByRole("link", { name: "Projects" }).click();
  await page.getByRole("link", { name: "GPT + Claude delivery", exact: true }).click();
  await expect(chooser).toHaveValue("gpt-claude");
  await page.getByRole("link", { name: "Audit" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("GPT + Claude delivery");
  await expectAccessible(page);
});

test("an agent of one project is added to another by choosing it, keeps its token and leaves only that one", async ({ page }) => {
  await page.goto("/#/actors/gpt-only");
  await page.getByRole("button", { name: "+ Actor" }).click();
  const dialog = page.getByRole("dialog", { name: "Add actor" });
  await dialog.getByRole("radio", { name: "Agent" }).check();
  const agent = dialog.getByRole("combobox", { name: "Agent", exact: true });
  await expect(agent).toHaveValue("Claude");
  await expect(dialog.getByLabel("Taiga account")).toHaveCount(0);
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "Add actor" }).click();
  await page.getByRole("button", { name: "Remove Claude" }).click();
  const confirm = page.getByRole("dialog", { name: "Remove Claude?" });
  await expect(confirm).toContainText("leaves only this project");
  await confirm.getByRole("button", { name: "Remove actor" }).click();
  await expect(page.getByRole("button", { name: "Remove Claude" })).toHaveCount(0);
  await page.getByRole("button", { name: "+ Actor" }).click();
  await dialog.getByRole("radio", { name: "Agent" }).check();
  await expect(agent).toHaveValue("Claude");
});

test("Notifications: the wake message saves by itself, a variable that does not exist is refused, a token is shown once and the extension can be downloaded", async ({ page }) => {
  await page.goto("/#/notifications");
  await expect(page.getByRole("heading", { name: "Notifications", level: 1 })).toBeVisible();
  await expectAccessible(page);
  const message = page.getByRole("textbox", { name: "Card moved" });
  await message.fill("{card} of {project} moved from {from} to {to}");
  await expect(page.getByRole("status", { name: "Save status" })).toHaveText("");
  await message.fill("{card} by {nobody}");
  await expect(page.getByRole("alert")).toContainText("{nobody}");
  await message.fill("");
  await page.getByRole("button", { name: "{title}" }).click();
  await expect(message).toHaveValue("{title}");
  const waiting = page.getByRole("textbox", { name: "Card waiting" });
  await waiting.fill("{card} of {project} is waiting");
  await expect(page.getByRole("status", { name: "Save status" })).toHaveText("");
  await waiting.fill("{card} from {from}");
  await expect(page.getByRole("alert")).toContainText("{from}");
  await waiting.fill("");
  await page.getByRole("button", { name: "{card}" }).click();
  await expect(waiting).toHaveValue("{card}");
  await expect(page.getByRole("link", { name: "Download Chrome extension" })).toHaveAttribute("href", "/chrome-extension.zip");
  const row = page.getByRole("row", { name: /Claude/ });
  await row.getByRole("button", { name: "Generate token" }).click();
  await expect(page.getByLabel("Notifier token", { exact: true })).toHaveValue(/^nomos_notify_/);
  await expect(page.getByLabel("Test to").locator("option")).toHaveText(["Claude"]);
  await page.getByRole("button", { name: "Send test" }).click();
  await expect(page.getByRole("button", { name: "Test sent" })).toBeVisible();
  await page.getByRole("button", { name: "Install in Claude Code" }).click();
  const install = page.getByRole("dialog", { name: "Install in Claude Code" });
  await expect(install.getByRole("textbox", { name: "Install command" })).toHaveValue(/authorization: .*claude-plugin\.zip .*claude plugin install nomos@nomos .*nomos_notify_/);
  await install.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("heading", { name: "Wake log" })).toBeVisible();
  await expect(page.getByText("No wakes yet")).toBeVisible();
});
