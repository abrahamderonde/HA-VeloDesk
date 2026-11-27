const CHANNEL = "velodesk";
let lastPayload = null;

async function load() {
  try {
    lastPayload = await chrome.runtime.sendMessage({ type: "velodesk:getData" });
  } catch (e) {
    lastPayload = { ok: false, error: String((e && e.message) || e) };
  }
  window.postMessage({ channel: CHANNEL, type: "payload", payload: lastPayload }, "*");
}

window.addEventListener("message", (event) => {
  if (event.source !== window) return;
  const data = event.data;
  if (!data || data.channel !== CHANNEL || data.type !== "request") return;
  if (lastPayload) {
    window.postMessage({ channel: CHANNEL, type: "payload", payload: lastPayload }, "*");
  } else {
    load();
  }
});

chrome.storage.onChanged.addListener((_changes, area) => {
  if (area === "sync") load();
});

load();
