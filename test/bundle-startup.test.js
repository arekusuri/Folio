import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

test("generated content bundle starts without initialization errors", async () => {
  execFileSync(process.execPath, ["scripts/build-content.mjs"], { cwd: process.cwd() });
  const bundle = await readFile("dist/content/chatgpt.js", "utf8");
  assert.match(bundle, /\/\/ ---- index\.js ----/);

  const errors = [];
  const element = () => ({
    style: {},
    dataset: {},
    hidden: false,
    isConnected: false,
    className: "",
    innerHTML: "",
    innerText: "",
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    addEventListener() {},
    append() {},
    appendChild() {},
    insertAdjacentElement() {},
    insertBefore() {},
    setAttribute() {},
    getAttribute() { return null; },
    removeAttribute() {},
    replaceChildren() {},
    remove() {},
    focus() {},
    closest() { return null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; },
    getClientRects() { return []; }
  });
  const document = {
    title: "ChatGPT",
    body: element(),
    documentElement: { ...element(), clientWidth: 1200, clientHeight: 800 },
    getElementById() { return null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    createElement() { return element(); },
    addEventListener() {},
    execCommand() {}
  };
  const chrome = {
    runtime: {
      id: "folio-test",
      getURL: (path) => `chrome-extension://folio-test/${path}`,
      onMessage: { addListener() {} },
      async sendMessage(message) {
        if (message.type === "FOLIO_GET_SETTINGS") {
          return { ok: true, settings: { enabled: true, hideTechnicalMessages: true, maxToolCalls: 30 } };
        }
        if (message.type === "FOLIO_GET_BROWSER_GEOMETRY") return { ok: true, geometry: null };
        return { ok: true };
      }
    },
    storage: {
      local: { async get() { return {}; } },
      onChanged: { addListener() {} }
    }
  };
  const sandbox = {
    document,
    chrome,
    location: { href: "https://chatgpt.com/", hostname: "chatgpt.com", pathname: "/", search: "", origin: "https://chatgpt.com" },
    history: { pushState() {}, replaceState() {} },
    navigator: { userActivation: { isActive: false } },
    URL,
    TextEncoder,
    DOMException,
    MutationObserver: class { observe() {} disconnect() {} },
    AbortController,
    setTimeout,
    clearTimeout,
    setInterval() { return 1; },
    clearInterval() {},
    requestAnimationFrame(callback) { callback(); },
    crypto: globalThis.crypto,
    addEventListener() {},
    removeEventListener() {},
    console: {
      info() {},
      debug() {},
      warn() {},
      error(...args) { errors.push(args); }
    }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(bundle, sandbox, { filename: "dist/content/chatgpt.js" });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(errors, []);
});
