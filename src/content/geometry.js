export function normalizeBrowserGeometry(value) {
  if (!value || typeof value !== "object") return null;
  const left = Number(value.left);
  const top = Number(value.top);
  const width = Number(value.width);
  const height = Number(value.height);
  if (![left, top, width, height].every(Number.isFinite) || width <= 0 || height <= 0) return null;
  return {
    left: Math.max(0, Math.round(left)),
    top: Math.max(0, Math.round(top)),
    width: Math.round(width),
    height: Math.round(height)
  };
}

export function createBrowserGeometryLimits(viewportWidth, viewportHeight, margin = 8) {
  const safeWidth = Math.max(1, viewportWidth || 0);
  const safeHeight = Math.max(1, viewportHeight || 0);
  return {
    margin,
    viewportWidth: safeWidth,
    viewportHeight: safeHeight,
    minWidth: Math.min(420, Math.max(1, safeWidth - margin * 2)),
    minHeight: Math.min(320, Math.max(1, safeHeight - margin * 2)),
    maxWidth: Math.max(1, safeWidth - margin * 2),
    maxHeight: Math.max(1, safeHeight - margin * 2)
  };
}

export function clampBrowserGeometryToViewport(geometry, limits) {
  const normalized = normalizeBrowserGeometry(geometry);
  if (!normalized) return null;
  const width = Math.round(Math.min(
    limits.maxWidth,
    Math.max(limits.minWidth, normalized.width)
  ));
  const height = Math.round(Math.min(
    limits.maxHeight,
    Math.max(limits.minHeight, normalized.height)
  ));
  return {
    left: Math.round(Math.min(
      Math.max(limits.margin, normalized.left),
      Math.max(limits.margin, limits.viewportWidth - limits.margin - width)
    )),
    top: Math.round(Math.min(
      Math.max(limits.margin, normalized.top),
      Math.max(limits.margin, limits.viewportHeight - limits.margin - height)
    )),
    width,
    height
  };
}
