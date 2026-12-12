import assert from "node:assert/strict";
import test from "node:test";
import { createFileBrowserGeometry } from "../src/content/file-browser-geometry.js";

function createPanel({ left = 120, top = 90, width = 640, height = 480 } = {}) {
  return {
    hidden: false,
    style: {},
    getBoundingClientRect() {
      return { left, top, width, height };
    }
  };
}

test("file browser geometry controller loads and clamps persisted geometry", async () => {
  const geometry = createFileBrowserGeometry({
    load: async () => ({ left: 900, top: 700, width: 800, height: 600 }),
    save: async () => {},
    viewport: () => ({ width: 1000, height: 800 })
  });

  const panel = createPanel();
  await geometry.initialize();
  assert.equal(geometry.apply(panel), true);
  assert.deepEqual(panel.style, {
    left: "192px",
    top: "192px",
    right: "auto",
    bottom: "auto",
    width: "800px",
    height: "600px",
    transform: "none"
  });
});

test("file browser geometry controller captures and persists resized panels", async () => {
  const saved = [];
  const geometry = createFileBrowserGeometry({
    load: async () => null,
    save: async (value) => saved.push(value),
    viewport: () => ({ width: 900, height: 700 })
  });
  const panel = createPanel({ left: -20, top: 30, width: 300, height: 200 });

  geometry.update({ left: -20, top: 30, width: 300, height: 200 });
  geometry.apply(panel);
  assert.equal(panel.style.width, "420px");
  assert.equal(panel.style.height, "320px");

  await geometry.savePanel(panel);
  assert.deepEqual(saved, [{ left: 8, top: 30, width: 420, height: 320 }]);
});

test("external geometry changes are applied only to visible panels", () => {
  const visible = createPanel();
  const hidden = { ...createPanel(), hidden: true };
  const root = {
    querySelectorAll() {
      return [visible, hidden];
    }
  };
  const geometry = createFileBrowserGeometry({
    viewport: () => ({ width: 1200, height: 900 })
  });

  geometry.update({ left: 40, top: 50, width: 600, height: 500 });
  geometry.applyVisiblePanels(root);

  assert.equal(visible.style.left, "40px");
  assert.equal(hidden.style.left, undefined);
});
