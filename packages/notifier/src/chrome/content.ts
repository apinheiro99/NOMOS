// Runs inside the ChatGPT tab. It can only type the fixed wake-up text: it has no token and no access to NOMOS.
chrome.runtime.onMessage.addListener((message, _sender, reply) => {
  const { type, text } = message as { type?: string; text?: string };
  if (type !== "nomos-wake" || typeof text !== "string") return;
  void import(chrome.runtime.getURL("dist/chrome/composer.js")).then(({ wake, chatgptPage }) => reply(wake(chatgptPage(document), text)));
  return true;
});
