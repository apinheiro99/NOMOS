const $ = (id: string) => document.getElementById(id) as HTMLInputElement;
const say = (text: unknown) => { $("message").textContent = String(text); };

async function show() {
  const { baseUrl, enabled, routes, status } = await chrome.storage["local"].get(["baseUrl", "enabled", "routes", "status"]);
  $("baseUrl").value = String(baseUrl ?? "");
  $("enabled").checked = enabled === true;
  $("routes").textContent = ((routes ?? []) as [string, { conversationPath: string }][]).map(([project, r]) => `${project} → ${r.conversationPath}`).join("\n") || "no tab registered";
  $("status").textContent = String(status ?? "");
}

const send = async (message: unknown) => { say(await chrome.runtime.sendMessage(message)); await show(); };

$("save").addEventListener("click", () => void (async () => {
  let url: URL;
  try { url = new URL($("baseUrl").value.trim()); } catch { return say("invalid address"); }
  // Has to run inside the click: Chrome only asks for a host on a user gesture.
  if (!(await chrome.permissions.request({ origins: [`${url.protocol}//${url.hostname}/*`] }))) return say("permission for this host denied");
  const token = $("token").value.trim();
  await chrome.storage["local"].set({ baseUrl: url.href, ...(token ? { token } : {}) });
  $("token").value = "";
  await send({ type: "apply" });
})());
$("enabled").addEventListener("change", () => void chrome.storage["local"].set({ enabled: $("enabled").checked }).then(() => send({ type: "apply" })));
$("register").addEventListener("click", () => void send({ type: "register", projectId: $("projectId").value.trim() }));
void show();
