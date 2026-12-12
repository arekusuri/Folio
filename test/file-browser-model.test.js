import assert from "node:assert/strict";
import test from "node:test";
import {
  createFileBrowserState,
  getParentBrowserPath,
  normalizeBrowserPath,
  parseDirectoryEntries,
  resetFileBrowserState
} from "../src/content/file-browser-model.js";

test("file browser paths use workspace-relative POSIX form", () => {
  assert.equal(normalizeBrowserPath("\\\\src\\\\content\\"), "src/content");
  assert.equal(normalizeBrowserPath("/"), ".");
  assert.equal(getParentBrowserPath("src/content/index.js"), "src/content");
  assert.equal(getParentBrowserPath("src"), ".");
  assert.equal(getParentBrowserPath("."), ".");
});

test("file browser state caches roots without eagerly loading child folders", () => {
  const state = createFileBrowserState({
    rootPath: "/src/",
    content: "content/\nREADME.md",
    ui: {}
  });
  assert.equal(state.currentPath, "src");
  assert.deepEqual([...state.cache.keys()], ["src"]);
  assert.equal(state.loading, false);
});

test("directory entries are normalized, de-duplicated, and folders sort first", () => {
  assert.deepEqual(parseDirectoryEntries([
    "README.md",
    "src/",
    "src/",
    ".env [sensitive]",
    "../outside",
    "[content:sha256]"
  ].join("\n")), [
    { name: "src", path: "src", isDirectory: true, sensitive: false },
    { name: ".env", path: ".env", isDirectory: false, sensitive: true },
    { name: "README.md", path: "README.md", isDirectory: false, sensitive: false }
  ]);
});

test("resetting browser navigation clears cached and rendered folder state", () => {
  const ui = {
    detail: { hidden: false, textContent: "details" },
    count: { textContent: "2 items" },
    crumbs: {
      replacementCount: 0,
      replaceChildren() { this.replacementCount += 1; }
    },
    up: { disabled: false }
  };
  const state = createFileBrowserState({ rootPath: "src", content: "index.js", ui });
  state.currentPath = "src/content";
  state.loading = true;

  resetFileBrowserState(state);

  assert.equal(state.currentPath, ".");
  assert.equal(state.cache.size, 0);
  assert.equal(state.loading, false);
  assert.equal(ui.detail.hidden, true);
  assert.equal(ui.count.textContent, "");
  assert.equal(ui.up.disabled, true);
  assert.equal(ui.crumbs.replacementCount, 1);
});
