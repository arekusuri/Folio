import { clearWorkspaceHandle, getWorkspaceHandle } from "./lib/idb.js";
import { DEFAULT_SETTINGS, normalizeSettings } from "./lib/defaults.js";

const OFFSCREEN_URL = "offscreen.html";
let offscreenCreationPromise = null;
let conversationStateWriteQueue = Promise.resolve();
const workspacePickerRequests = new Map();
const workspacePickerWindows = new Map();

chrome.runtime.onInstalled.addListener(async () => {
  const stored = await chrome.storage.local.get("settings");
  if (!stored.settings) {
    await chrome.storage.local.set({ settings: DEFAULT_SETTINGS });
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.target === "folio-offscreen") return false;

  handleMessage(message, sender)
    .then(sendResponse)
    .catch((error) => {
      console.error("Folio background error", error);
      sendResponse({ ok: false, error: String(error?.message || error) });
    });
  return true;
});

async function handleMessage(message, sender) {
  switch (message?.type) {
    case "FOLIO_GET_SETTINGS": {
      return { ok: true, settings: await getSettings() };
    }

    case "FOLIO_SAVE_SETTINGS": {
      const current = await getSettings();
      const settings = normalizeSettings({ ...current, ...(message.settings || {}) });
      await chrome.storage.local.set({ settings });
      return { ok: true, settings };
    }

    case "FOLIO_UPDATE_SETTINGS": {
      const current = await getSettings();
      const settings = normalizeSettings({ ...current, ...(message.patch || {}) });
      await chrome.storage.local.set({ settings });
      return { ok: true, settings };
    }

    case "FOLIO_GET_BROWSER_GEOMETRY": {
      const stored = await chrome.storage.local.get("browserGeometry");
      return { ok: true, geometry: normalizeBrowserGeometry(stored.browserGeometry) };
    }

    case "FOLIO_SAVE_BROWSER_GEOMETRY": {
      const geometry = normalizeBrowserGeometry(message.geometry);
      if (!geometry) return { ok: false, error: "Invalid file browser geometry." };
      await chrome.storage.local.set({ browserGeometry: geometry });
      return { ok: true, geometry };
    }

    case "FOLIO_OPEN_POPUP": {
      try {
        await chrome.action.openPopup();
        return { ok: true };
      } catch (error) {
        return { ok: false, error: String(error?.message || error) };
      }
    }

    case "FOLIO_OPEN_WORKSPACE_PICKER": {
      return openWorkspacePickerWindow(message, sender);
    }

    case "FOLIO_WORKSPACE_PICKER_RESULT": {
      return routeWorkspacePickerResult(message, sender);
    }

    case "FOLIO_GET_CONVERSATION_STATE": {
      return { ok: true, state: await getConversationState(message.key) };
    }

    case "FOLIO_SAVE_CONVERSATION_STATE": {
      const state = await saveConversationState(message.key, message.patch || {});
      return { ok: true, state };
    }

    case "FOLIO_PREPARE_OFFSCREEN": {
      await ensureOffscreenDocument();
      return { ok: true };
    }

    case "FOLIO_GET_WORKSPACE_STATUS": {
      const workspaceKey = await resolveWorkspaceKey(message);
      await ensureOffscreenDocument();
      const status = await sendToOffscreen({ type: "FOLIO_OFFSCREEN_WORKSPACE_STATUS", workspaceKey });
      if (status?.hasWorkspace) return status;
      return getFallbackWorkspaceStatus(workspaceKey);
    }

    case "FOLIO_REFRESH_WORKSPACE_HANDLE": {
      const workspaceKey = await resolveWorkspaceKey(message);
      await ensureOffscreenDocument();
      const status = await sendToOffscreen({ type: "FOLIO_OFFSCREEN_REFRESH_WORKSPACE_HANDLE", workspaceKey });
      if (status?.hasWorkspace) return status;
      return getFallbackWorkspaceStatus(workspaceKey);
    }

    case "FOLIO_RESET_TASK": {
      await ensureOffscreenDocument();
      return sendToOffscreen({ type: "FOLIO_OFFSCREEN_RESET_TASK", taskId: message.taskId });
    }

    case "FOLIO_STOP_TASK": {
      await ensureOffscreenDocument();
      return sendToOffscreen({ type: "FOLIO_OFFSCREEN_STOP_TASK", taskId: message.taskId });
    }

    case "FOLIO_RELEASE_TASK": {
      await ensureOffscreenDocument();
      return sendToOffscreen({ type: "FOLIO_OFFSCREEN_RELEASE_TASK", taskId: message.taskId });
    }

    case "FOLIO_EXECUTE_TOOL": {
      await ensureOffscreenDocument();
      const settings = await getSettings();
      const workspaceKey = await resolveWorkspaceKey(message);
      if (!workspaceKey) {
        return {
          ok: true,
          result: makeToolErrorResult(message.call, "No workspace is selected for this chat. Use the Folio dropdown and choose Select folder for this chat.")
        };
      }
      return sendToOffscreen({
        type: "FOLIO_OFFSCREEN_EXECUTE_TOOL",
        taskId: message.taskId,
        call: message.call,
        workspaceKey,
        settings
      });
    }

    case "FOLIO_RESOLVE_TOOL_APPROVAL": {
      await ensureOffscreenDocument();
      const settings = await getSettings();
      const workspaceKey = await resolveWorkspaceKey(message);
      if (!workspaceKey) return { ok: false, error: "No workspace is associated with this approval." };
      return sendToOffscreen({
        type: "FOLIO_OFFSCREEN_RESOLVE_APPROVAL",
        taskId: message.taskId,
        challengeId: message.challengeId,
        decision: message.decision,
        workspaceKey,
        settings
      });
    }

    default:
      return { ok: false, error: `Unknown message type: ${message?.type}` };
  }
}

chrome.windows?.onRemoved?.addListener(async (windowId) => {
  const request = workspacePickerWindows.get(windowId);
  if (!request) return;
  workspacePickerWindows.delete(windowId);
  workspacePickerRequests.delete(request.requestId);
  await chrome.tabs.sendMessage(request.tabId, {
    type: "FOLIO_WORKSPACE_PICKER_RESULT",
    requestId: request.requestId,
    ok: false,
    cancelled: true
  }).catch((error) => {
    console.warn("Folio could not notify the closed workspace picker", error);
  });
});

async function openWorkspacePickerWindow(message, sender) {
  const requestId = String(message?.requestId || "").trim();
  const workspaceKey = String(message?.workspaceKey || "").trim();
  const mode = message?.mode === "reauthorize" ? "reauthorize" : "select";
  const openerOrigin = String(message?.openerOrigin || "").trim();
  const tabId = sender?.tab?.id;
  if (!requestId || !workspaceKey || !openerOrigin || !Number.isInteger(tabId)) {
    return { ok: false, error: "Invalid workspace picker request." };
  }

  const pickerUrl = new URL(chrome.runtime.getURL("workspace-picker.html"));
  pickerUrl.searchParams.set("requestId", requestId);
  pickerUrl.searchParams.set("workspaceKey", workspaceKey);
  pickerUrl.searchParams.set("mode", mode);
  pickerUrl.searchParams.set("openerOrigin", openerOrigin);

  const parent = await getParentWindow(sender.tab.windowId);
  const width = Math.min(460, Math.max(360, Number(parent?.width || 920)));
  const height = Math.min(360, Math.max(300, Number(parent?.height || 720)));
  const bounds = centerPopupBounds(parent, width, height);
  const popup = await chrome.windows.create({
    url: pickerUrl.toString(),
    type: "popup",
    focused: true,
    width,
    height,
    ...bounds
  });
  if (!popup?.id) throw new Error("Chrome did not create the workspace picker window.");

  const request = { requestId, tabId, windowId: popup.id };
  workspacePickerRequests.set(requestId, request);
  workspacePickerWindows.set(popup.id, request);
  return { ok: true, requestId, windowId: popup.id };
}

async function routeWorkspacePickerResult(message, sender) {
  const requestId = String(message?.requestId || "").trim();
  const expectedOrigin = chrome.runtime.getURL("");
  if (!requestId || !String(sender?.url || "").startsWith(expectedOrigin)) {
    return { ok: false, error: "Invalid workspace picker result." };
  }
  const request = workspacePickerRequests.get(requestId);
  if (!request) return { ok: true, ignored: true };

  workspacePickerRequests.delete(requestId);
  workspacePickerWindows.delete(request.windowId);
  await chrome.tabs.sendMessage(request.tabId, {
    ...message,
    type: "FOLIO_WORKSPACE_PICKER_RESULT",
    requestId
  });
  return { ok: true };
}

async function getParentWindow(windowId) {
  try {
    if (Number.isInteger(windowId)) return await chrome.windows.get(windowId);
  } catch (error) {
    console.warn("Folio could not read the ChatGPT window bounds", error);
  }
  try {
    return await chrome.windows.getLastFocused();
  } catch {
    return null;
  }
}

function centerPopupBounds(parent, width, height) {
  const parentLeft = Number(parent?.left || 0);
  const parentTop = Number(parent?.top || 0);
  const parentWidth = Number(parent?.width || 0);
  const parentHeight = Number(parent?.height || 0);
  return {
    left: Math.max(0, Math.round(parentLeft + (parentWidth - width) / 2)),
    top: Math.max(0, Math.round(parentTop + (parentHeight - height) / 2))
  };
}

async function getSettings() {
  const stored = await chrome.storage.local.get("settings");
  return normalizeSettings(stored.settings || DEFAULT_SETTINGS);
}

function normalizeBrowserGeometry(value) {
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

async function resolveWorkspaceKey(message) {
  const directKey = normalizeWorkspaceKey(message?.workspaceKey);
  if (directKey) return directKey;

  const conversationKey = String(message?.conversationKey || "").trim();
  if (!conversationKey) return null;

  const state = await getConversationState(conversationKey);
  return normalizeWorkspaceKey(state?.workspaceKey);
}

function normalizeWorkspaceKey(value) {
  const key = String(value || "").trim();
  return key || null;
}

function makeToolErrorResult(call, message) {
  const rawCall = call && typeof call === "object" ? call : {};
  return {
    tool: String(rawCall.tool || "unknown"),
    path: String(rawCall.path || "."),
    query: rawCall.query ? String(rawCall.query) : undefined,
    status: "error",
    message
  };
}

async function getFallbackWorkspaceStatus(workspaceKey) {
  const key = normalizeWorkspaceKey(workspaceKey);
  if (!key) {
    return { ok: true, hasWorkspace: false, name: null, permission: "missing" };
  }

  const handle = await getWorkspaceHandle(key);
  if (!handle) {
    return { ok: true, hasWorkspace: false, name: null, permission: "missing" };
  }

  let permission = "unknown";
  try {
    permission = await handle.queryPermission({ mode: "read" });
  } catch (error) {
    permission = "error";
  }

  return {
    ok: true,
    hasWorkspace: true,
    name: handle.name || "Selected folder",
    permission
  };
}

async function ensureOffscreenDocument() {
  if (!chrome.offscreen) return;
  if (!offscreenCreationPromise) {
    offscreenCreationPromise = (async () => {
      const existing = await chrome.offscreen.hasDocument?.();
      if (existing) return;
      await chrome.offscreen.createDocument({
        url: OFFSCREEN_URL,
        reasons: ["LOCAL_STORAGE"],
        justification: "Keep the selected local folder handle active while Folio executes local file tools for the current ChatGPT agent loop."
      });
    })().finally(() => {
      offscreenCreationPromise = null;
    });
  }
  await offscreenCreationPromise;
}

async function sendToOffscreen(message) {
  return chrome.runtime.sendMessage({ ...message, target: "folio-offscreen" });
}

async function getConversationState(key) {
  if (!key) return null;
  const stored = await chrome.storage.local.get("conversationStates");
  return stored.conversationStates?.[key] || null;
}

async function saveConversationState(key, patch) {
  if (!key) return null;
  const write = conversationStateWriteQueue
    .catch(() => {})
    .then(async () => {
      const stored = await chrome.storage.local.get("conversationStates");
      const conversationStates = stored.conversationStates || {};
      const previous = conversationStates[key] || {};
      const cleanPatch = Object.fromEntries(
        Object.entries(patch || {}).filter(([, value]) => value !== undefined)
      );
      const next = {
        ...previous,
        ...cleanPatch,
        updatedAt: Date.now()
      };
      conversationStates[key] = next;

      const sortedEntries = Object.entries(conversationStates)
        .sort((a, b) => (b[1]?.updatedAt || 0) - (a[1]?.updatedAt || 0));
      const entries = sortedEntries.slice(0, 100);
      const retainedWorkspaceKeys = new Set(
        entries.map(([, state]) => normalizeWorkspaceKey(state?.workspaceKey)).filter(Boolean)
      );
      const orphanedWorkspaceKeys = sortedEntries
        .slice(100)
        .map(([, state]) => normalizeWorkspaceKey(state?.workspaceKey))
        .filter((workspaceKey) => workspaceKey && !retainedWorkspaceKeys.has(workspaceKey));

      await chrome.storage.local.set({ conversationStates: Object.fromEntries(entries) });
      await Promise.allSettled(orphanedWorkspaceKeys.map((workspaceKey) => clearWorkspaceHandle(workspaceKey)));
      return next;
    });
  conversationStateWriteQueue = write;
  return write;
}
