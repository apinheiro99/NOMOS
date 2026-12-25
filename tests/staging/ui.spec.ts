import { expect, test, type Page } from "@playwright/test";

// The draft of a new project becomes version 1.0.0 and is put in force.
async function publishAndActivate(page: Page) {
  await page.getByRole("button", { name: "Publish 1.0.0" }).click();
  await page.getByRole("combobox", { name: "In force" }).selectOption({ label: "v1.0.0" });
  const plan = page.getByRole("dialog");
  await plan.getByRole("button", { name: "Put in force" }).click();
  await expect(plan).toHaveCount(0);
}

test("the UI opens, the menu navigates and the version is the one of this pipeline", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Config" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Config" })).toBeVisible();
  await expect(page.getByLabel("Server version")).toHaveText(process.env.NOMOS_EXPECTED_BUILD!);
});

// The whole path of a first project, against the disposable Taiga that this job installed (deploy/prod/compose.test-taiga.yaml).
test.describe("with a real Taiga", () => {
  // The project can be connected only once, so a second try would fail for another reason.
  test.describe.configure({ retries: 0 });

  test("Taiga is connected from Connectors, one project is imported and another is born from the template, both activated and in the history", async ({ page }) => {
    const name = `E2E ${process.env.NOMOS_E2E_PROJECT}`;
    await page.goto("/#/connectors");
    const taiga = page.getByRole("region", { name: "Connector: Taiga" });
    // Staging keeps its database, so from the second run on it is already connected.
    const change = taiga.getByRole("button", { name: "Change connection" });
    await expect(change.or(taiga.getByLabel("Address"))).toBeVisible();
    if (await change.isVisible()) await change.click();
    await taiga.getByLabel("Address").fill("http://nomos-taiga:8000");
    await taiga.getByLabel("Account").fill("nomos");
    await taiga.getByLabel("Password").fill("disposable");
    await taiga.getByRole("button", { name: "Test and save" }).click();
    await expect(taiga.getByRole("status", { name: "Connection" })).toContainText("Connected to Taiga");
    // A brand new installation is still in the first-run guide, which asks for an agent token before the first project.
    if ((await (await page.request.get("/api/v1/agents")).json() as unknown[]).length === 0) {
      const made = await page.request.post("/api/v1/agents", { data: { name: "E2E first run" }, headers: { origin: process.env.NOMOS_STAGING_URL! } });
      expect(made.ok()).toBe(true);
      await page.reload();
    }

    const watcher = await page.context().newPage();
    await watcher.goto("/#/projects");
    await page.goto("/#/projects");
    await page.getByRole("button", { name: "+ Project" }).first().click();
    const dialog = page.getByRole("dialog", { name: "New project" });
    await dialog.getByLabel("Name").fill(name);
    await dialog.getByLabel("An existing Taiga project, with its statuses").check();
    await dialog.getByLabel("Connector project").selectOption({ label: name });
    await dialog.getByRole("button", { name: "Create project" }).click();

    await expect(page.getByRole("button", { name: "Publish 1.0.0" })).toBeVisible();
    for (const status of ["New", "In progress", "Ready for test", "Closed", "Needs Info"]) await expect(page.getByRole("group", { name: status }).or(page.getByText(status, { exact: true })).first()).toBeVisible();
    await publishAndActivate(page);
    // The second page was never touched: it follows by itself.
    await expect(watcher.getByRole("listitem").filter({ hasText: name }).getByText("v1 active")).toBeVisible({ timeout: 20_000 });
    await watcher.close();
    await page.goto("/#/connectors");
    await expect(taiga.getByRole("status", { name: "Connection" })).toContainText("Connected to Taiga");

    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Audit" }).click();
    await expect(page.getByText(/activated/i).first()).toBeVisible();

    // NOMOS creates this one in Taiga. Activation reads the real statuses there, so it only passes if they were all created.
    await page.goto("/#/projects");
    await page.getByRole("button", { name: "+ Project" }).first().click();
    await dialog.getByLabel("Name").fill(`${name} born`);
    await dialog.getByRole("button", { name: "Create project" }).click();
    await expect(page.getByRole("button", { name: "Publish 1.0.0" })).toBeVisible({ timeout: 60_000 });
    for (const status of ["To Do", "Request", "Validation", "Human Decision", "Cancelled"]) await expect(page.getByLabel(`State ${status}`, { exact: true })).toBeVisible();
    await publishAndActivate(page);
  });
});

// An agent of any name is notified by its token, and by nothing else. The agent and the token are thrown away at the end.
test("an agent of any name is added, given a notifier token, loses it and leaves", async ({ page, request }) => {
  const name = `XPTO ${process.env.NOMOS_E2E_PROJECT}`;
  const headers = { origin: process.env.NOMOS_STAGING_URL!, "content-type": "application/json" };
  const made = await page.request.post("/api/v1/agents", { data: { name }, headers });
  expect(made.ok()).toBe(true);
  const { id } = await made.json() as { id: string };
  try {
    await page.goto("/#/notifications");
    await expect(page.getByRole("textbox", { name: "Card moved" })).toHaveValue(/\S/);
    await expect(page.getByRole("textbox", { name: "Card waiting" })).toHaveValue(/\S/);
    const row = page.getByRole("row", { name: new RegExp(name) });
    await row.getByRole("button", { name: "Generate token" }).click();
    const token = await page.getByLabel("Notifier token", { exact: true }).inputValue();
    const inbox = () => request.get("/notifications/projects", { headers: { authorization: `Bearer ${token}` } });
    expect((await inbox()).status()).toBe(200);
    await page.getByRole("button", { name: "Send test" }).click();
    await expect(page.getByRole("button", { name: "Test sent" })).toBeVisible();
    await row.getByRole("button", { name: "Revoke" }).click();
    await expect.poll(async () => (await inbox()).status()).toBe(401);
  } finally {
    const gone = await page.request.delete(`/api/v1/agents/${id}`, { headers });
    expect(gone.status(), await gone.text()).toBe(200);
  }
});
