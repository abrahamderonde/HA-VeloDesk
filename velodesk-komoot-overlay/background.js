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

const BOUNDARY_MAX_AGE_MS = 7 * 24 * 3600 * 1000;

async function getSettings() {
  const stored = await chrome.storage.sync.get(DEFAULTS);
  return { ...DEFAULTS, ...stored };
}

async function fetchJson(url) {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

async function loadBoundaries(api) {
  const stored = await chrome.storage.local.get("boundaries");
  const entry = stored.boundaries;
  if (entry && entry.api === api && Date.now() - entry.at < BOUNDARY_MAX_AGE_MS) {
    return entry.data;
  }
  const data = await fetchJson(`${api}/gemeenten/boundaries`);
  await chrome.storage.local.set({ boundaries: { api, at: Date.now(), data } });
  return data;
}

async function getData() {
  const settings = await getSettings();
  if (!settings.baseUrl) {
    return { ok: false, settings, error: "Base URL not configured. Open the extension popup." };
  }
  const api = settings.baseUrl.replace(/\/+$/, "") + settings.apiPrefix;
  try {
    const [boundaries, visitedRes] = await Promise.all([
      loadBoundaries(api),
      fetchJson(`${api}/gemeenten/visited`),
    ]);
    return {
      ok: true,
      settings,
      boundaries,
      visited: (visitedRes.visited || []).map((v) => v.code),
      stats: visitedRes.stats || null,
    };
  } catch (e) {
    return { ok: false, settings, error: String((e && e.message) || e) };
  }
}

async function testConnection() {
  const settings = await getSettings();
  if (!settings.baseUrl) return { ok: false, error: "Base URL not configured" };
  const api = settings.baseUrl.replace(/\/+$/, "") + settings.apiPrefix;
  try {
    const res = await fetchJson(`${api}/gemeenten/visited`);
    return { ok: true, stats: res.stats || null };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg && msg.type === "velodesk:getData") {
    getData().then(sendResponse);
    return true;
  }
  if (msg && msg.type === "velodesk:test") {
    testConnection().then(sendResponse);
    return true;
  }
  return false;
});
