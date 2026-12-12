import assert from "node:assert/strict";
import test from "node:test";
import { formatBytes } from "../src/content/approval-ui.js";

test("approval attachment sizes use stable human-readable units", () => {
  assert.equal(formatBytes(0), "0 B");
  assert.equal(formatBytes(1023), "1023 B");
  assert.equal(formatBytes(1536), "1.5 KB");
  assert.equal(formatBytes(2.5 * 1024 * 1024), "2.5 MB");
});
