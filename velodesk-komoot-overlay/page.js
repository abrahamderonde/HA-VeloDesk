(() => {
  const CHANNEL = "velodesk";
  const SRC = "velodesk-gemeenten";
  const IDS = {
    fill: "velodesk-fill",
    casing: "velodesk-casing",
    line: "velodesk-line",
    hiCasing: "velodesk-hi-casing",
    hiLine: "velodesk-hi-line",
    label: "velodesk-label",
  };
  const COLORS = {
    routeNew: "#f97316",
    routeSeen: "#3b82f6",
    near: "#eab308",
    visited: "#25855a",
    open: "#94a3b8",
  };
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [0.7, -0.7], [-0.7, 0.7], [-0.7, -0.7]];
  const PREFERRED = /\/tours\/\d+|routing|route|plan/i;
  const NAME_LIMIT = 25;

  let payload = null;
  let map = null;
  let dirty = false;
  let styleDirty = false;
  let busy = false;
  let misses = 0;
  let missReported = false;
  let collection = null;
  let index = [];
  let routeSource = null;
  let routeLines = null;
  let routeOrigin = "";
  let mapSig = "";
  let routeCodes = [];
  let nearCodes = [];
  let routeInfo = null;
  let analyzeTimer = null;
  let panelEl = null;
  let collapsed = false;
  try {
    collapsed = localStorage.getItem("velodesk-collapsed") === "1";
  } catch {}

  function plausible(x, y) {
    return typeof x === "number" && typeof y === "number" && isFinite(x) && isFinite(y) && Math.abs(x) <= 180 && Math.abs(y) <= 90;
  }

  function normalizePair(a, b) {
    if (a >= 50 && a <= 54 && b >= 3 && b <= 8) return [b, a];
    return [a, b];
  }

  function extract(node, out, depth) {
    if (!node || typeof node !== "object" || depth > 9 || out.length > 20) return;
    if (Array.isArray(node)) {
      if (node.length >= 20) {
        const first = node[0];
        if (Array.isArray(first) && typeof first[0] === "number" && typeof first[1] === "number") {
          const line = [];
          for (const p of node) {
            if (Array.isArray(p) && plausible(p[0], p[1])) line.push(normalizePair(p[0], p[1]));
          }
          if (line.length >= node.length * 0.9) {
            out.push(line);
            return;
          }
        } else if (first && typeof first === "object" && typeof first.lat === "number") {
          const line = [];
          for (const p of node) {
            const lon = p && (p.lng !== undefined ? p.lng : p.lon);
            if (p && plausible(lon, p.lat)) line.push([lon, p.lat]);
          }
          if (line.length >= node.length * 0.9) {
            out.push(line);
            return;
          }
        }
      }
      const limit = Math.min(node.length, 200);
      for (let i = 0; i < limit; i++) extract(node[i], out, depth + 1);
      return;
    }
    for (const key of Object.keys(node)) extract(node[key], out, depth + 1);
  }

  function isRouteLike(line) {
    if (line.length < 20) return false;
    const [x, y] = line[0];
    if (x < 2 || x > 8.5 || y < 49.5 || y > 54.5) return false;
    const n = Math.min(line.length - 1, 40);
    for (let i = 0; i < n; i++) {
      if (Math.abs(line[i + 1][0] - line[i][0]) + Math.abs(line[i + 1][1] - line[i][1]) > 0.1) return false;
    }
    return true;
  }

  function isKomoot(url) {
    try {
      return new URL(url, location.href).hostname.includes("komoot");
    } catch {
      return false;
    }
  }

  function handleJson(url, json) {
    const lines = [];
    extract(json, lines, 0);
    const good = lines.filter(isRouteLike);
    if (!good.length) return;
    const preferred = PREFERRED.test(url);
    if (routeSource && routeSource.preferred && !preferred) return;
    routeSource = { url, lines: good, preferred };
    routeLines = good;
    routeOrigin = url;
    scheduleAnalyze();
  }

  function inspectResponse(res) {
    if (!res || !res.url || !isKomoot(res.url)) return;
    const type = res.headers && res.headers.get("content-type");
    if (!type || !type.includes("json")) return;
    res.clone().json().then((json) => handleJson(res.url, json)).catch(() => {});
  }

  function inspectXhr(xhr, url) {
    const target = xhr.responseURL || url;
    if (!isKomoot(target)) return;
    const type = xhr.getResponseHeader("content-type");
    if (!type || !type.includes("json")) return;
    let json = null;
    if (xhr.responseType === "json") json = xhr.response;
    else if (xhr.responseType === "" || xhr.responseType === "text") {
      try {
        json = JSON.parse(xhr.responseText);
      } catch {
        return;
      }
    }
    if (json) handleJson(target, json);
  }

  function installHooks() {
    const nativeFetch = window.fetch;
    if (typeof nativeFetch === "function") {
      window.fetch = function (...args) {
        const result = nativeFetch.apply(this, args);
        try {
          result.then(inspectResponse).catch(() => {});
        } catch {}
        return result;
      };
    }
    if (typeof XMLHttpRequest !== "undefined") {
      const nativeOpen = XMLHttpRequest.prototype.open;
      XMLHttpRequest.prototype.open = function (method, url, ...rest) {
        try {
          this.addEventListener("load", () => {
            try {
              inspectXhr(this, url);
            } catch {}
          });
        } catch {}
        return nativeOpen.call(this, method, url, ...rest);
      };
    }
  }

  function routeFromMapSources() {
    const style = map.getStyle();
    const lines = [];
    for (const [id, source] of Object.entries((style && style.sources) || {})) {
      if (id === SRC || source.type !== "geojson" || !source.data || typeof source.data !== "object") continue;
      extract(source.data, lines, 0);
    }
    const good = lines.filter(isRouteLike);
    return good.length ? good : null;
  }

  function pollMapRoute() {
    let lines = null;
    try {
      lines = routeFromMapSources();
    } catch {}
    const sig = lines
      ? lines.length + ":" + lines.reduce((n, l) => n + l.length, 0) + ":" + lines[0][0] + ":" + lines[0][lines[0].length - 1]
      : "";
    if (sig === mapSig) return;
    mapSig = sig;
    routeLines = lines;
    routeOrigin = "map";
    scheduleAnalyze();
  }

  function buildCollection() {
    collection = null;
    index = [];
    if (!payload || !payload.ok || !payload.boundaries || !Array.isArray(payload.boundaries.features)) return;
    const visited = new Set(payload.visited || []);
    const features = [];
    for (const f of payload.boundaries.features) {
      const g = f.geometry;
      if (!g) continue;
      const p = f.properties || {};
      const code = p.statcode || p.gemeentecode || p.code || "";
      const name = p.statnaam || p.gemeentenaam || p.naam || code;
      const polys = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const poly of polys) {
        for (const pt of poly[0]) {
          if (pt[0] < minX) minX = pt[0];
          if (pt[0] > maxX) maxX = pt[0];
          if (pt[1] < minY) minY = pt[1];
          if (pt[1] > maxY) maxY = pt[1];
        }
      }
      const isVisited = visited.has(code);
      index.push({ code, name, visited: isVisited, polys, bbox: [minX, minY, maxX, maxY] });
      features.push({ type: "Feature", geometry: g, properties: { code, name, vd_visited: isVisited } });
    }
    collection = { type: "FeatureCollection", features };
  }

  function ringContains(ring, x, y) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0];
      const yi = ring[i][1];
      const xj = ring[j][0];
      const yj = ring[j][1];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  function polyContains(poly, x, y) {
    if (!ringContains(poly[0], x, y)) return false;
    for (let h = 1; h < poly.length; h++) if (ringContains(poly[h], x, y)) return false;
    return true;
  }

  function entryContains(entry, x, y) {
    const b = entry.bbox;
    if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) return false;
    return entry.polys.some((poly) => polyContains(poly, x, y));
  }

  function locate(x, y, hint) {
    if (hint && entryContains(hint, x, y)) return hint;
    for (const entry of index) if (entry !== hint && entryContains(entry, x, y)) return entry;
    return null;
  }

  function densify(lines, stepMeters) {
    const out = [];
    for (const line of lines) {
      for (let i = 0; i < line.length; i++) {
        const [x, y] = line[i];
        out.push(line[i]);
        if (i < line.length - 1) {
          const [x2, y2] = line[i + 1];
          const dx = (x2 - x) * 111320 * Math.cos((y * Math.PI) / 180);
          const dy = (y2 - y) * 110540;
          const n = Math.floor(Math.hypot(dx, dy) / stepMeters);
          for (let k = 1; k <= n; k++) out.push([x + ((x2 - x) * k) / (n + 1), y + ((y2 - y) * k) / (n + 1)]);
          if (out.length > 300000) return out;
        }
      }
    }
    return out;
  }

  function scheduleAnalyze() {
    clearTimeout(analyzeTimer);
    analyzeTimer = setTimeout(analyze, 400);
  }

  function analyze() {
    analyzeTimer = null;
    routeCodes = [];
    nearCodes = [];
    routeInfo = null;
    if (routeLines && routeLines.length && index.length) {
      const points = densify(routeLines, 100);
      const hit = new Map();
      let hint = null;
      for (const [x, y] of points) {
        const entry = locate(x, y, hint);
        if (entry) {
          hint = entry;
          if (!hit.has(entry.code)) hit.set(entry.code, entry);
        }
      }
      const settings = (payload && payload.settings) || {};
      const km = typeof settings.nearKm === "number" ? settings.nearKm : 2;
      const near = new Map();
      if (km > 0) {
        const dyDeg = (km * 1000) / 110540;
        for (let i = 0; i < points.length; i += 10) {
          const [x, y] = points[i];
          const dxDeg = (km * 1000) / (111320 * Math.cos((y * Math.PI) / 180));
          for (const [ux, uy] of DIRS) {
            const entry = locate(x + ux * dxDeg, y + uy * dyDeg, null);
            if (entry && !entry.visited && !hit.has(entry.code) && !near.has(entry.code)) near.set(entry.code, entry);
          }
        }
      }
      const crossed = [...hit.values()];
      routeCodes = [...hit.keys()];
      nearCodes = [...near.keys()];
      routeInfo = {
        total: crossed.length,
        newNames: crossed.filter((e) => !e.visited).map((e) => e.name),
        nearNames: [...near.values()].map((e) => e.name),
        nearKm: km,
      };
      console.info(
        "[VeloDesk] route",
        routeOrigin,
        points.length,
        "points ->",
        routeInfo.total,
        "gemeenten,",
        routeInfo.newNames.length,
        "new,",
        routeInfo.nearNames.length,
        "close by"
      );
    }
    styleDirty = true;
    renderPanel();
    if (map) ensure();
  }

  function codesMatch(codes) {
    return codes.length ? ["match", ["get", "code"], codes, true, false] : false;
  }

  function widths(k, stops) {
    return ["interpolate", ["linear"], ["zoom"], ...stops.flatMap(([z, w]) => [z, w * k])];
  }

  function visibleFilter(mode) {
    const base =
      mode === "visited" ? ["==", ["get", "vd_visited"], true] : mode === "unvisited" ? ["==", ["get", "vd_visited"], false] : null;
    if (!base) return null;
    const extra = [codesMatch(routeCodes), codesMatch(nearCodes)].filter((e) => e !== false);
    return extra.length ? ["any", base, ...extra] : base;
  }

  function apply() {
    const s = payload.settings || {};
    const k = typeof s.lineScale === "number" ? s.lineScale : 1;
    const op = typeof s.opacity === "number" ? s.opacity : 0.35;
    const onRoute = codesMatch(routeCodes);
    const near = codesMatch(nearCodes);
    const color = [
      "case",
      onRoute,
      ["case", ["get", "vd_visited"], COLORS.routeSeen, COLORS.routeNew],
      near,
      COLORS.near,
      ["get", "vd_visited"],
      COLORS.visited,
      COLORS.open,
    ];
    const filter = visibleFilter(s.mode);
    const hiCodes = [...routeCodes, ...nearCodes];
    const hiFilter = hiCodes.length ? codesMatch(hiCodes) : ["==", ["get", "code"], "__none__"];

    map.setPaintProperty(IDS.fill, "fill-color", color);
    map.setPaintProperty(IDS.fill, "fill-opacity", ["case", onRoute, Math.min(0.8, op + 0.3), near, Math.min(0.7, op + 0.2), op]);
    map.setPaintProperty(IDS.line, "line-color", color);
    map.setPaintProperty(IDS.hiLine, "line-color", color);
    map.setPaintProperty(IDS.casing, "line-width", widths(k, [[6, 2], [10, 4.5], [13, 6.5], [16, 8]]));
    map.setPaintProperty(IDS.line, "line-width", widths(k, [[6, 1], [10, 2.2], [13, 3.5], [16, 4.5]]));
    map.setPaintProperty(IDS.hiCasing, "line-width", widths(k, [[6, 3.5], [10, 7], [13, 9], [16, 11]]));
    map.setPaintProperty(IDS.hiLine, "line-width", widths(k, [[6, 2], [10, 4.5], [13, 6.5], [16, 8]]));
    for (const id of [IDS.fill, IDS.casing, IDS.line, IDS.label]) map.setFilter(id, filter);
    for (const id of [IDS.hiCasing, IDS.hiLine]) map.setFilter(id, hiFilter);
    map.setLayoutProperty(IDS.label, "visibility", s.labels === false ? "none" : "visible");
  }

  function layerDefs(layers) {
    const before = (layers.find((l) => l.type === "symbol") || {}).id;
    const fontLayer = layers.find((l) => l.type === "symbol" && l.layout && l.layout["text-font"]);
    const labelLayout = {
      "text-field": ["get", "name"],
      "text-size": ["interpolate", ["linear"], ["zoom"], 9, 11, 13, 15],
      "text-max-width": 8,
    };
    if (fontLayer) labelLayout["text-font"] = fontLayer.layout["text-font"];
    const round = { "line-join": "round", "line-cap": "round" };
    return [
      { before, def: { id: IDS.fill, type: "fill", source: SRC, paint: { "fill-color": COLORS.open } } },
      { before, def: { id: IDS.casing, type: "line", source: SRC, layout: round, paint: { "line-color": "#0a0c10", "line-opacity": 0.6 } } },
      { before, def: { id: IDS.line, type: "line", source: SRC, layout: round, paint: { "line-color": COLORS.open, "line-opacity": 1 } } },
      { before, def: { id: IDS.hiCasing, type: "line", source: SRC, layout: round, paint: { "line-color": "#0a0c10", "line-opacity": 0.75 } } },
      { before, def: { id: IDS.hiLine, type: "line", source: SRC, layout: round, paint: { "line-color": COLORS.routeNew, "line-opacity": 1 } } },
      {
        before: undefined,
        def: {
          id: IDS.label,
          type: "symbol",
          source: SRC,
          minzoom: 9,
          layout: labelLayout,
          paint: { "text-color": "#111318", "text-halo-color": "#ffffff", "text-halo-width": 1.8 },
        },
      },
    ];
  }

  function teardown() {
    try {
      for (const id of Object.values(IDS)) if (map.getLayer(id)) map.removeLayer(id);
      if (map.getSource(SRC)) map.removeSource(SRC);
    } catch {}
  }

  function ensure() {
    if (!map || !payload || busy) return;
    busy = true;
    try {
      const settings = payload.settings || {};
      if (!settings.enabled || !collection) {
        teardown();
        return;
      }
      const style = map.getStyle();
      const layers = style && style.layers;
      if (!layers) return;
      let created = false;
      const source = map.getSource(SRC);
      if (!source) {
        map.addSource(SRC, { type: "geojson", data: collection });
        created = true;
      } else if (dirty) {
        source.setData(collection);
      }
      for (const { def, before } of layerDefs(layers)) {
        if (map.getLayer(def.id)) continue;
        try {
          map.addLayer(def, before);
          created = true;
        } catch (e) {
          console.warn("[VeloDesk] layer failed", def.id, e);
        }
      }
      if (created || dirty || styleDirty) {
        dirty = false;
        styleDirty = false;
        apply();
      }
    } catch {
    } finally {
      busy = false;
    }
  }

  function el(tag, css, text) {
    const node = document.createElement(tag);
    if (css) node.style.cssText = css;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function namesLabel(names) {
    if (!names.length) return "none";
    const shown = names.slice(0, NAME_LIMIT).join(", ");
    return names.length > NAME_LIMIT ? `${shown} +${names.length - NAME_LIMIT} more` : shown;
  }

  function listRow(color, label, names) {
    const row = el("div", "display:flex;gap:6px;margin-top:4px;align-items:flex-start");
    row.appendChild(el("span", `flex:none;width:10px;height:10px;margin-top:3px;border-radius:2px;background:${color}`));
    row.appendChild(el("span", "", `${label} (${names.length}): ${namesLabel(names)}`));
    return row;
  }

  function legendRow(color, label) {
    const row = el("div", "display:flex;gap:6px;align-items:center");
    row.appendChild(el("span", `width:10px;height:10px;border-radius:2px;background:${color}`));
    row.appendChild(el("span", "color:#9ca3af", label));
    return row;
  }

  function renderPanel() {
    if (!document.body) {
      document.addEventListener("DOMContentLoaded", renderPanel, { once: true });
      return;
    }
    const settings = payload && payload.settings;
    if (settings && settings.enabled === false) {
      if (panelEl) panelEl.remove();
      panelEl = null;
      return;
    }
    if (!panelEl) {
      panelEl = el(
        "div",
        "position:fixed;left:12px;bottom:28px;z-index:2147483647;max-width:300px;max-height:55vh;overflow:auto;" +
          "background:rgba(17,19,24,.95);color:#e8eaf0;font:12px/1.45 system-ui,sans-serif;padding:8px 10px;" +
          "border-radius:10px;border:1px solid #252a35;box-shadow:0 2px 12px rgba(0,0,0,.45)"
      );
    }
    panelEl.replaceChildren();

    const header = el("div", "display:flex;justify-content:space-between;align-items:center;gap:10px;cursor:pointer");
    header.appendChild(el("strong", "color:#3fb27f", "VeloDesk NL Challenge"));
    header.appendChild(el("span", "color:#6b7280", collapsed ? "+" : "–"));
    header.addEventListener("click", () => {
      collapsed = !collapsed;
      try {
        localStorage.setItem("velodesk-collapsed", collapsed ? "1" : "0");
      } catch {}
      renderPanel();
    });
    panelEl.appendChild(header);

    if (!collapsed) {
      if (!payload) {
        panelEl.appendChild(el("div", "margin-top:4px;color:#9ca3af", "Loading…"));
      } else if (!payload.ok) {
        panelEl.appendChild(el("div", "margin-top:4px;color:#ef4444", payload.error || "No data"));
      } else {
        if (payload.stats) {
          panelEl.appendChild(el("div", "margin-top:4px", `${payload.stats.visited_count}/${payload.stats.total_count} gemeenten visited`));
        }
        if (routeInfo) {
          panelEl.appendChild(el("div", "margin-top:6px;font-weight:600", `Route: ${routeInfo.total} gemeenten · ${routeInfo.newNames.length} new`));
          panelEl.appendChild(listRow(COLORS.routeNew, "New on route", routeInfo.newNames));
          if (routeInfo.nearKm > 0) {
            panelEl.appendChild(listRow(COLORS.near, `Close by, not visited, ≤${routeInfo.nearKm} km`, routeInfo.nearNames));
          }
          const clear = el("button", "margin-top:6px;background:none;border:1px solid #252a35;color:#9ca3af;border-radius:6px;padding:2px 8px;cursor:pointer;font-size:11px", "Clear route");
          clear.addEventListener("click", () => {
            routeSource = null;
            routeLines = null;
            mapSig = "";
            analyze();
          });
          panelEl.appendChild(clear);
        } else {
          panelEl.appendChild(el("div", "margin-top:6px;color:#9ca3af", "No route detected yet. Plan or open a route."));
        }
        const legend = el("div", "margin-top:8px;padding-top:6px;border-top:1px solid #252a35;display:grid;gap:2px");
        legend.appendChild(legendRow(COLORS.routeNew, "New on route"));
        legend.appendChild(legendRow(COLORS.routeSeen, "Visited, on route"));
        legend.appendChild(legendRow(COLORS.near, "Close to route, not visited"));
        legend.appendChild(legendRow(COLORS.visited, "Visited"));
        legend.appendChild(legendRow(COLORS.open, "Not visited"));
        panelEl.appendChild(legend);
      }
    }
    if (!panelEl.isConnected) document.body.appendChild(panelEl);
  }

  const isMap = (o) =>
    !!o &&
    typeof o === "object" &&
    typeof o.addSource === "function" &&
    typeof o.getStyle === "function" &&
    typeof o.project === "function";

  function scan(value, seen, depth) {
    if (!value || typeof value !== "object" || seen.has(value) || depth > 3) return null;
    if (value instanceof Node || value === window) return null;
    seen.add(value);
    if (isMap(value)) return value;
    let current;
    try {
      current = value.current;
    } catch {
      current = null;
    }
    if (isMap(current)) return current;
    let keys;
    try {
      keys = Object.keys(value);
    } catch {
      return null;
    }
    for (const key of keys.slice(0, 40)) {
      let child;
      try {
        child = value[key];
      } catch {
        continue;
      }
      const found = scan(child, seen, depth + 1);
      if (found) return found;
    }
    return null;
  }

  function fromElement(node) {
    const key = Object.keys(node).find((k) => k.startsWith("__reactFiber$"));
    if (!key) return null;
    const seen = new WeakSet();
    let fiber = node[key];
    for (let hops = 0; fiber && hops < 300; hops++, fiber = fiber.return) {
      let hook = fiber.memoizedState;
      const direct = scan(hook, seen, 0);
      if (direct) return direct;
      for (let n = 0; hook && n < 60; n++, hook = hook.next) {
        const found =
          scan(hook.memoizedState, seen, 0) || (hook.queue ? scan(hook.queue.lastRenderedState, seen, 0) : null);
        if (found) return found;
      }
      const fromProps = scan(fiber.memoizedProps, seen, 0);
      if (fromProps) return fromProps;
      const stateNode = fiber.stateNode;
      if (stateNode && !(stateNode instanceof Node)) {
        const fromNode = scan(stateNode, seen, 0);
        if (fromNode) return fromNode;
      }
    }
    return null;
  }

  function findMap() {
    const containers = document.querySelectorAll(".mapboxgl-map, .maplibregl-map, .mapboxgl-canvas, .maplibregl-canvas");
    if (!containers.length) return { map: null, hasContainer: false };
    for (const container of containers) {
      let node = container;
      for (let up = 0; node && up < 8; up++, node = node.parentElement) {
        const found = fromElement(node);
        if (found) return { map: found, hasContainer: true };
      }
    }
    for (const key of Object.keys(window)) {
      try {
        if (isMap(window[key])) return { map: window[key], hasContainer: true };
      } catch {}
    }
    return { map: null, hasContainer: true };
  }

  function attach() {
    if (map.__velodeskAttached) {
      ensure();
      return;
    }
    map.__velodeskAttached = true;
    map.on("styledata", ensure);
    map.on("load", ensure);
    ensure();
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.channel !== CHANNEL || data.type !== "payload") return;
    payload = data.payload;
    buildCollection();
    dirty = true;
    analyze();
  });

  setInterval(() => {
    if (map) {
      try {
        if (!map.getContainer().isConnected) map = null;
      } catch {
        map = null;
      }
    }
    if (!map) {
      const result = findMap();
      if (result.map) {
        map = result.map;
        misses = 0;
        missReported = false;
        attach();
      } else if (result.hasContainer) {
        misses++;
        if (misses >= 10 && !missReported) {
          missReported = true;
          console.warn("[VeloDesk] Map container found but no map instance could be located");
          if (panelEl && payload && payload.ok) {
            panelEl.appendChild(el("div", "margin-top:6px;color:#ef4444", "Map instance not found on this page"));
          }
        }
      }
    }
    if (map && !routeSource) pollMapRoute();
  }, 2000);

  installHooks();
  window.postMessage({ channel: CHANNEL, type: "request" }, "*");
})();
