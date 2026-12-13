const $ = (id: string) => document.getElementById(id) as HTMLInputElement;
void chrome.storage["local"].get(["baseUrl", "token"]).then(({ baseUrl, token }) => { $("baseUrl").value = String(baseUrl ?? ""); $("token").value = String(token ?? ""); });
$("save").addEventListener("click", () => void chrome.storage["local"].set({ baseUrl: $("baseUrl").value, token: $("token").value }));
$("register").addEventListener("click", () => void chrome.runtime.sendMessage({ type: "register", projectId: $("projectId").value.trim() }));
