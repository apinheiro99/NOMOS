import { createInbox } from "../inbox.ts";
import { isExtensionFolder, savedFolder, saveFolder } from "./selfupdate.ts";

type Project = { id: string; name: string };
type Stored = { baseUrl?: string; token?: string; enabled?: boolean; projects?: Project[]; routes?: [string, { tabId: number }][]; status?: string; up?: boolean; connectError?: string };

const $ = (id: string) => document.getElementById(id) as HTMLInputElement;
const say = (text: string, bad = false) => { $("message").textContent = text; $("message").className = bad ? "bad" : ""; };
const read = () => chrome.storage["local"].get(["baseUrl", "token", "enabled", "projects", "routes", "status", "up", "connectError"]) as Promise<Stored>;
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
  const { baseUrl, token, enabled, projects = [], routes = [], status, up, connectError } = await read();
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
  if (!linked && !$("token").value) $("token").value = token ?? "";
  if (linked) $("token").value = "";
  if (!linked && connectError) say(connectError, true);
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

// What is typed is kept at once: Chrome's permission prompt closes the popup.
for (const id of ["baseUrl", "token"]) $(id).addEventListener("input", () => void chrome.storage["local"].set({ [id]: $(id).value.trim(), connectError: "" }));
$("connect").addEventListener("click", () => void (async () => {
  let url: URL;
  try { url = new URL($("baseUrl").value.trim()); } catch { return say("That address is not valid.", true); }
  const token = $("token").value.trim();
  if (!token) return say("Paste the token first.", true);
  // Left pending: if the prompt closes the popup, the background connects as soon as Chrome allows.
  await chrome.storage["local"].set({ baseUrl: url.href, token, pending: true });
  const origins = [`${url.protocol}//${url.hostname}/*`];
  // Has to run inside the click: Chrome only asks for a host on a user gesture.
  if (!(await chrome.permissions.contains({ origins })) && !(await chrome.permissions.request({ origins }))) return say("Chrome needs permission for this address.", true);
  say(String(await send({ type: "connect" })), true);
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
// The folder dialog closes a popup, so the folder is chosen in a small window of this same page, which closes by itself.
const choosingFolder = location.search === "?folder";
$("pick").addEventListener("click", () => void chrome.windows.create({ url: chrome.runtime.getURL("popup.html?folder"), type: "popup", width: 380, height: 260 }).then(() => window.close()));
$("choose").addEventListener("click", () => void (async () => {
  const root = await showDirectoryPicker({ mode: "readwrite" });
  if (!(await isExtensionFolder(root))) return void ($("folderText").textContent = "That is not the folder of this extension. Choose the one with manifest.json.");
  await saveFolder(root);
  $("folderTitle").textContent = "✓ Updates itself";
  $("folderText").textContent = "This window closes by itself.";
  $("choose").hidden = true;
  setTimeout(() => window.close(), 1500);
})().catch(() => {}));

if (choosingFolder) {
  for (const part of document.querySelectorAll<HTMLElement>(".pop > *")) part.hidden = part.id !== "folder";
} else {
  chrome.storage["local"].onChanged.addListener((changes) => { if (changes.up || changes.projects || changes.connectError) void show(); });
  void show();
}
