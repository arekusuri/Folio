import assert from "node:assert/strict";
import test from "node:test";
import {
  clampBrowserGeometryToViewport,
  createBrowserGeometryLimits,
  normalizeBrowserGeometry
} from "../src/content/geometry.js";

test("invalid browser geometry is rejected", () => {
  assert.equal(normalizeBrowserGeometry(null), null);
  assert.equal(normalizeBrowserGeometry({ left: 0, top: 0, width: 0, height: 300 }), null);
  assert.deepEqual(normalizeBrowserGeometry({ left: 1.4, top: 2.6, width: 500.2, height: 400.8 }), {
    left: 1,
    top: 3,
    width: 500,
    height: 401
  });
});

test("browser geometry is clamped inside the viewport", () => {
  const limits = createBrowserGeometryLimits(800, 600);
  const clamped = clampBrowserGeometryToViewport({
    left: 700,
    top: 500,
    width: 100,
    height: 100
  }, limits);
  assert.equal(clamped.width, 420);
  assert.equal(clamped.height, 320);
  assert.equal(clamped.left, 372);
  assert.equal(clamped.top, 272);
});
