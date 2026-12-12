import assert from "node:assert/strict";
import test from "node:test";

let messageListener;
let offscreenCreateCount = 0;
let storage = {};
let createdWindowOptions = null;
let nextWindowId = 101;
const tabMessages = [];
let windowRemovedListener = null;

globalThis.chrome = {
  runtime: {
    onInstalled: { addListener() {} },
    onMessage: { addListener(listener) { messageListener = listener; } },
    async sendMessage() { return { ok: true }; },
    getURL: (path) => `chrome-extension://folio-test/${path}`
  },
  tabs: {
    async sendMessage(tabId, message) {
      tabMessages.push({ tabId, message });
      return { ok: true };
    }
  },
  windows: {
    async get(windowId) {
      return { id: windowId, left: 100, top: 50, width: 1000, height: 800 };
    },
    async getLastFocused() {
      return { left: 100, top: 50, width: 1000, height: 800 };
    },
    async create(options) {
      createdWindowOptions = options;
      return { id: nextWindowId };
    },
    onRemoved: {
      addListener(listener) { windowRemovedListener = listener; }
    }
  },
  storage: {
    local: {
      async get(key) {
        if (typeof key === "string") return { [key]: structuredClone(storage[key]) };
        return structuredClone(storage);
      },
      async set(values) {
        await new Promise((resolve) => setTimeout(resolve, 2));
        storage = { ...storage, ...structuredClone(values) };
      }
    }
  },
  offscreen: {
    async hasDocument() { return false; },
    async createDocument() {
      offscreenCreateCount += 1;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
};

await import(`../background.js?test=${Date.now()}`);

function sendMessage(message, sender = {}) {
  return new Promise((resolve, reject) => {
    messageListener(message, sender, (response) => {
      if (response?.ok === false) reject(new Error(response.error));
      else resolve(response);
    });
  });
}

test("serializes concurrent conversation-state patches without losing fields", async () => {
  await Promise.all([
    sendMessage({
      type: "FOLIO_SAVE_CONVERSATION_STATE",
      key: "conversation-1",
      patch: { mode: "active" }
    }),
    sendMessage({
      type: "FOLIO_SAVE_CONVERSATION_STATE",
      key: "conversation-1",
      patch: { workspaceKey: "workspace-1" }
    })
  ]);

  const state = storage.conversationStates["conversation-1"];
  assert.equal(state.mode, "active");
  assert.equal(state.workspaceKey, "workspace-1");
});

test("shares one in-flight offscreen creation", async () => {
  await Promise.all([
    sendMessage({ type: "FOLIO_PREPARE_OFFSCREEN" }),
    sendMessage({ type: "FOLIO_PREPARE_OFFSCREEN" })
  ]);
  assert.equal(offscreenCreateCount, 1);
});

test("partial settings updates preserve customized sensitive patterns and limits", async () => {
  storage.settings = {
    maxToolCalls: 7,
    sensitiveNamePatterns: [".custom-secret"],
    sensitiveContentPatterns: ["CUSTOM_TOKEN"],
    hideTechnicalMessages: true
  };
  const response = await sendMessage({
    type: "FOLIO_UPDATE_SETTINGS",
    patch: { hideTechnicalMessages: false }
  });
  assert.equal(response.settings.hideTechnicalMessages, false);
  assert.equal(response.settings.maxToolCalls, 7);
  assert.deepEqual(response.settings.sensitiveNamePatterns, [".custom-secret"]);
  assert.deepEqual(response.settings.sensitiveContentPatterns, ["CUSTOM_TOKEN"]);
});

test("opens a centered workspace picker popup and routes its result to the source tab", async () => {
  const requestId = "workspace-request-1";
  await sendMessage({
    type: "FOLIO_OPEN_WORKSPACE_PICKER",
    requestId,
    workspaceKey: "workspace-1",
    mode: "select",
    openerOrigin: "https://chatgpt.com"
  }, {
    tab: { id: 17, windowId: 9 },
    url: "https://chatgpt.com/"
  });

  assert.equal(createdWindowOptions.type, "popup");
  assert.equal(createdWindowOptions.width, 460);
  assert.equal(createdWindowOptions.height, 360);
  assert.equal(createdWindowOptions.left, 370);
  assert.equal(createdWindowOptions.top, 270);
  assert.match(createdWindowOptions.url, /workspace-picker\.html/);
  assert.match(createdWindowOptions.url, /requestId=workspace-request-1/);

  await sendMessage({
    type: "FOLIO_WORKSPACE_PICKER_RESULT",
    requestId,
    ok: true,
    workspaceKey: "workspace-1",
    name: "Safe folder",
    permission: "granted"
  }, {
    url: "chrome-extension://folio-test/workspace-picker.html"
  });

  assert.deepEqual(tabMessages.at(-1), {
    tabId: 17,
    message: {
      type: "FOLIO_WORKSPACE_PICKER_RESULT",
      requestId,
      ok: true,
      workspaceKey: "workspace-1",
      name: "Safe folder",
      permission: "granted"
    }
  });

  assert.equal(typeof windowRemovedListener, "function");
});
