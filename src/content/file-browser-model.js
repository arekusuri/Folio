export function normalizeBrowserPath(path) {
  const normalized = String(path || ".")
    .replaceAll("\\", "/")
    .replace(/\/{2,}/g, "/")
    .replace(/^\/+|\/+$/g, "");
  return normalized && normalized !== "." ? normalized : ".";
}

export function getParentBrowserPath(path) {
  const normalized = normalizeBrowserPath(path);
  if (normalized === ".") return ".";
  const parts = normalized.split("/").filter(Boolean);
  parts.pop();
  return parts.join("/") || ".";
}

export function createFileBrowserState({ rootPath = ".", content = "", ui } = {}) {
  const normalizedRoot = normalizeBrowserPath(rootPath);
  const state = {
    currentPath: normalizedRoot,
    cache: new Map(),
    loading: false,
    ui
  };
  if (content) state.cache.set(normalizedRoot, { content });
  return state;
}

export function resetFileBrowserState(state) {
  if (!state) return;
  state.cache.clear();
  state.currentPath = ".";
  state.loading = false;
  if (!state.ui) return;
  state.ui.detail.hidden = true;
  state.ui.detail.textContent = "";
  state.ui.count.textContent = "";
  state.ui.crumbs.replaceChildren();
  state.ui.up.disabled = true;
}

export function parseDirectoryEntries(content) {
  const entries = [];
  const seen = new Set();
  for (const line of String(content || "").split(/\r?\n/)) {
    let value = line.trim();
    if (!value || value.startsWith("[") || value.startsWith("content:")) continue;
    const sensitive = /\s+\[sensitive\]$/i.test(value);
    value = value.replace(/\s+\[sensitive\]$/i, "");
    value = value.replace(/\s+\[truncated\]$/i, "");
    const isDirectory = value.endsWith("/");
    value = value.replace(/\/+$/, "");
    if (!value || value === "." || value.split("/").includes("..")) continue;
    const key = `${isDirectory ? "d" : "f"}:${value}`;
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push({
      name: value.split("/").filter(Boolean).pop() || value,
      path: value,
      isDirectory,
      sensitive
    });
  }
  return entries.sort((left, right) => {
    if (left.isDirectory !== right.isDirectory) return left.isDirectory ? -1 : 1;
    return left.name.localeCompare(right.name, undefined, { numeric: true, sensitivity: "base" });
  });
}
