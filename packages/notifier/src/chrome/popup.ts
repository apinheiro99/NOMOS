import { createInbox } from "../inbox.ts";
import { isExtensionFolder, savedFolder, saveFolder } from "./selfupdate.ts";

type Project = { id: string; name: string };
type Stored = { baseUrl?: string; token?: string; enabled?: boolean; projects?: Project[]; routes?: [string, { tabId: number }][]; status?: string; up?: boolean };

const $ = (id: string) => document.getElementById(id) as HTMLInputElement;
const say = (text: string, bad = false) => { $("message").textContent = text; $("message").className = bad ? "bad" : ""; };
const read = () => chrome.storage["local"].get(["baseUrl", "token", "enabled", "projects", "routes", "status", "up"]) as Promise<Stored>;
const send = (message: unknown) => chrome.runtime.sendMessage(message);
const text = (value: string) => { const el = document.createElement("span"); el.textContent = value; return el; };

async function showUpdates() {
  const root = await savedFolder();
  const granted = !!root && (await root.queryPermission({ mode: "readwrite" })) === "granted";
  $("updatesText").textContent = granted ? `Updates itself · ${root.name}` : "Updates are manual.";
  $("updates").className = granted ? "on" : "";
  $("pick").textContent = granted ? "Change" : "Choose extension folder";
  $("pick").className = granted ? "link" : "button primary";
}

async function show() {
  const { baseUrl, token, enabled, projects = [], routes = [], status, up } = await read();
  const linked = !!baseUrl && !!token && projects.length > 0;
  const on = enabled === true && linked;
  $("conn").hidden = linked;
  $("linked").hidden = !linked;
  $("updates").hidden = !linked;
  await showUpdates();
  $("tabsec").hidden = !linked;
  $("hint").hidden = linked;
  const names = projects.map((p) => p.name).join(", ");
  $("linkline").textContent = on ? `Wake-up ${up ? "on" : "off"}: ${names}` : `Connected to NOMOS · ${projects.length} projects`;
  $("linkline").className = on && !up ? "bad" : "";
  $("linkdot").className = on && !up ? "dot down" : "dot";
  $("enabled").disabled = !linked;
  $("enabled").setAttribute("aria-checked", String(on));
  $("stateTxt").textContent = on ? "On" : "Off";
  $("stateTxt").className = on ? "ok" : "muted";
  if (!$("baseUrl").value) $("baseUrl").value = baseUrl ?? "";
  if (!linked && token) $("token").placeholder = "Token kept. Press Connect to finish.";
  $("status").textContent = status ?? "";
  if (!linked) return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const here = routes.find(([, r]) => r.tabId === tab?.id);
  const name = (id: string) => projects.find((p) => p.id === id)?.name ?? id;
  $("tabname").textContent = `${tab?.title ?? "No tab"}${here ? ` · listening for ${name(here[0])}` : ""}`;
  const chosen = $("project").value || here?.[0];
  $("project").replaceChildren(...projects.map((p) => Object.assign(document.createElement("option"), { value: p.id, textContent: p.name })));
  if (chosen) $("project").value = chosen;
  const rows = await Promise.all(routes.map(async ([id, r]) => {
    const row = document.createElement("div");
    row.className = "item";
    const title = (await chrome.tabs.get(r.tabId).catch(() => undefined))?.title ?? "tab closed";
    const stop = Object.assign(document.createElement("button"), { className: "link", textContent: "Stop" });
    stop.addEventListener("click", () => void send({ type: "unregister", projectId: id }).then(show));
    const label = document.createElement("span");
    label.append(Object.assign(document.createElement("span"), { className: "dot" }), text(`${name(id)} → ${title}`));
    row.append(label, stop);
    return row;
  }));
  $("routes").replaceChildren(...(rows.length ? rows : [Object.assign(document.createElement("p"), { className: "muted", textContent: "No tab yet. Pick a project and press the button." })]));
}

$("connect").addEventListener("click", () => void (async () => {
  let url: URL;
  try { url = new URL($("baseUrl").value.trim()); } catch { return say("That address is not valid.", true); }
  // Left empty after the permission prompt closed the popup: the token kept before it is used.
  const token = $("token").value.trim() || ((await read()).token ?? "");
  if (!token) return say("Paste the token first.", true);
  // Kept before anything that can close the popup (Chrome's permission prompt does), so a second press only has to finish.
  await chrome.storage["local"].set({ baseUrl: url.href, token });
  const origins = [`${url.protocol}//${url.hostname}/*`];
  // Has to run inside the click: Chrome only asks for a host on a user gesture.
  if (!(await chrome.permissions.contains({ origins })) && !(await chrome.permissions.request({ origins }))) return say("Chrome needs permission for this address.", true);
  try {
    const projects = await createInbox({ baseUrl: url.href, token }).projects();
    if (projects.length === 0) return say("This agent is not an actor in any project.", true);
    $("token").value = "";
    say("");
    await chrome.storage["local"].set({ projects, enabled: true });
    await send({ type: "apply" });
  } catch (error) {
    say(/401/.test((error as Error).message) ? "NOMOS does not recognise this token. Generate one in Notifications." : `NOMOS did not answer: ${(error as Error).message}`, true);
  }
  await show();
})());
$("disconnect").addEventListener("click", () => void (async () => {
  const { routes = [] } = await read();
  for (const [id] of routes) await send({ type: "unregister", projectId: id });
  await chrome.storage["local"].set({ token: "", projects: [], enabled: false });
  await send({ type: "apply" });
  await show();
})());
$("enabled").addEventListener("click", () => void (async () => {
  await chrome.storage["local"].set({ enabled: $("enabled").getAttribute("aria-checked") !== "true" });
  await send({ type: "apply" });
  await show();
})());
$("register").addEventListener("click", () => void send({ type: "register", projectId: $("project").value }).then(async (answer) => { $("status").textContent = String(answer); await show(); }));
chrome.storage["local"].onChanged.addListener((changes) => { if (changes.up) void show(); });
// The folder dialog closes a popup, so it is opened from this same page in a tab.
$("pick").addEventListener("click", () => void (async () => {
  if (!(await chrome.tabs.getCurrent())) return void chrome.tabs.create({ url: chrome.runtime.getURL("popup.html") });
  const root = await showDirectoryPicker({ mode: "readwrite" });
  if (!(await isExtensionFolder(root))) return void ($("updatesText").textContent = "That is not the folder of this extension.");
  await saveFolder(root);
  await showUpdates();
})().catch(() => {}));

void show();
