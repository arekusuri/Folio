import {
  clampBrowserGeometryToViewport,
  createBrowserGeometryLimits,
  normalizeBrowserGeometry
} from "./geometry.js";

function getViewport() {
  return {
    width: Math.max(1, document.documentElement.clientWidth || window.innerWidth || 0),
    height: Math.max(1, document.documentElement.clientHeight || window.innerHeight || 0)
  };
}

export function createFileBrowserGeometry({
  load,
  save,
  viewport = getViewport,
  warn = console.warn
} = {}) {
  let cache = null;
  let saveQueue = Promise.resolve();

  function getLimits() {
    const size = viewport();
    return createBrowserGeometryLimits(size.width, size.height);
  }

  function clamp(geometry) {
    return clampBrowserGeometryToViewport(geometry, getLimits());
  }

  function apply(panel, geometry = cache) {
    const clamped = clamp(geometry);
    if (!clamped) return false;
    panel.style.left = `${clamped.left}px`;
    panel.style.top = `${clamped.top}px`;
    panel.style.right = "auto";
    panel.style.bottom = "auto";
    panel.style.width = `${clamped.width}px`;
    panel.style.height = `${clamped.height}px`;
    panel.style.transform = "none";
    return true;
  }

  function capture(panel) {
    const rect = panel.getBoundingClientRect();
    return clamp({
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height
    });
  }

  function update(value) {
    cache = normalizeBrowserGeometry(value);
    return cache;
  }

  async function initialize() {
    try {
      cache = normalizeBrowserGeometry(await load?.());
    } catch (error) {
      warn("[Folio] Could not load file browser geometry", error);
      cache = null;
    }
    return cache;
  }

  function savePanel(panel) {
    const geometry = capture(panel);
    if (!geometry) return saveQueue;
    cache = geometry;
    saveQueue = saveQueue
      .catch(() => {})
      .then(async () => {
        await save?.(geometry);
      })
      .catch((error) => {
        warn("[Folio] Could not save file browser geometry", error);
      });
    return saveQueue;
  }

  function applyVisiblePanels(root = document) {
    root.querySelectorAll(".folio-technical-panel").forEach((panel) => {
      if (!panel.hidden) apply(panel);
    });
  }

  function clampVisiblePanels(root = document) {
    root.querySelectorAll(".folio-technical-panel").forEach((panel) => {
      if (panel.hidden || !panel.style.left) return;
      apply(panel, capture(panel));
    });
  }

  return {
    initialize,
    update,
    get: () => cache,
    apply,
    capture,
    savePanel,
    applyVisiblePanels,
    clampVisiblePanels
  };
}
