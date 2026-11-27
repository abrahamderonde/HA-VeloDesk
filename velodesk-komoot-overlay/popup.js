const DEFAULTS = {
  baseUrl: "",
  apiPrefix: "/trainiq",
  enabled: true,
  mode: "visited",
  opacity: 0.35,
  labels: true,
  nearKm: 2,
  lineScale: 1,
};

const $ = (id) => document.getElementById(id);
let previous = DEFAULTS;

function setStatus(text, cls) {
  const el = $("status");
  el.textContent = text;
  el.className = cls || "";
}

async function init() {
  previous = { ...DEFAULTS, ...(await chrome.storage.sync.get(DEFAULTS)) };
  $("baseUrl").value = previous.baseUrl;
  $("apiPrefix").value = previous.apiPrefix;
  $("mode").value = previous.mode;
  $("opacity").value = previous.opacity;
  $("lineScale").value = previous.lineScale;
  $("nearKm").value = String(previous.nearKm);
  $("labels").checked = previous.labels;
  $("enabled").checked = previous.enabled;
}

async function save() {
  const baseUrl = $("baseUrl").value.trim().replace(/\/+$/, "");
  const apiPrefix = "/" + $("apiPrefix").value.trim().replace(/^\/+|\/+$/g, "");
  const next = {
    baseUrl,
    apiPrefix: apiPrefix === "/" ? "" : apiPrefix,
    enabled: $("enabled").checked,
    mode: $("mode").value,
    opacity: parseFloat($("opacity").value),
    lineScale: parseFloat($("lineScale").value),
    nearKm: parseInt($("nearKm").value, 10),
    labels: $("labels").checked,
  };

  if (baseUrl) {
    let origin;
    try {
      const u = new URL(baseUrl);
      origin = `${u.protocol}//${u.hostname}/*`;
    } catch {
      setStatus("Invalid URL", "err");
      return;
    }
    const granted = await chrome.permissions.request({ origins: [origin] });
    if (!granted) {
      setStatus("Host permission denied", "err");
      return;
    }
  }

  if (next.baseUrl !== previous.baseUrl || next.apiPrefix !== previous.apiPrefix) {
    await chrome.storage.local.remove("boundaries");
  }
  await chrome.storage.sync.set(next);
  previous = next;

  setStatus("Testing…");
  const res = await chrome.runtime.sendMessage({ type: "velodesk:test" });
  if (res && res.ok) {
    const s = res.stats;
    setStatus(s ? `Connected: ${s.visited_count}/${s.total_count} gemeenten` : "Connected", "ok");
  } else {
    setStatus((res && res.error) || "Connection failed", "err");
  }
}

$("save").addEventListener("click", save);
init();
