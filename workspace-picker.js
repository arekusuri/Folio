import { getWorkspaceHandle, saveWorkspaceHandle } from "./lib/idb.js";

const params = new URLSearchParams(location.search);
const requestId = params.get("requestId") || "";
const workspaceKey = params.get("workspaceKey") || `workspace:${crypto.randomUUID()}`;
const preferredName = params.get("name") || "";
const openerOrigin = params.get("openerOrigin") || "";
let mode = params.get("mode") === "reauthorize" ? "reauthorize" : "select";
const statusEl = document.getElementById("status");
const selectButton = document.getElementById("select");
let selecting = false;
let completed = false;
let savedWorkspaceHandle = null;

selectButton.addEventListener("click", () => selectWorkspace(false));

if (mode === "reauthorize") {
  // Chrome may allow the native picker to open because this window was opened
  // from a direct user gesture in the ChatGPT composer. If not, the visible
  // Select folder button remains as the explicit gesture fallback.
  selectButton.textContent = "Grant access";
  prepareReauthorize();
} else {
  setTimeout(() => selectWorkspace(true), 80);
}

async function prepareReauthorize() {
  try {
    const handle = await getWorkspaceHandle(workspaceKey);
    if (!handle) {
      setStatus("The saved folder could not be found. Choose the folder again.");
      selectButton.textContent = "Choose folder";
      return;
    }
    savedWorkspaceHandle = handle;
    setStatus(`Click Grant access to authorize ${handle.name || "the selected folder"}.`);
  } catch (error) {
    const message = String(error?.message || error);
    console.warn("[Folio] Could not load saved workspace", error);
    setStatus(`Could not load the saved folder. ${message}`);
  }
}

async function selectWorkspace(autoAttempt) {
  if (selecting || completed) return;
  if (!window.showDirectoryPicker) {
    const error = "This Chrome version does not support folder selection.";
    setStatus(error);
    postResult({ ok: false, error });
    return;
  }

  selecting = true;
  selectButton.disabled = true;
  setStatus(mode === "reauthorize" ? "Requesting folder access…" : "Opening native folder picker…");

  try {
    let handle;
    if (mode === "reauthorize") {
      // This handle was loaded before the click. Do not await IndexedDB here,
      // because the callback would run after transient user activation ended.
      handle = savedWorkspaceHandle;
      if (!handle) throw new Error("The saved folder could not be found.");
      const permission = await requestReadPermission(handle);
      if (permission !== "granted") {
        selecting = false;
        selectButton.disabled = false;
        setStatus("Folder access was not granted. Click Grant access to retry.");
        return;
      }
      await publishWorkspace(handle, permission, preferredName);
      return;
    }

    const pickerPromise = window.showDirectoryPicker({ mode: "read" });
    const restorePickerUi = hidePickerUiDuringNativeDialog();
    try {
      handle = await pickerPromise;
    } catch (error) {
      restorePickerUi();
      throw error;
    }
    restorePickerUi();
    const existingPermission = await handle.queryPermission({ mode: "read" });
    if (existingPermission !== "granted") {
      // The directory picker's activation may already be exhausted. Keep the
      // handle and turn this window into an explicit Grant access flow.
      savedWorkspaceHandle = handle;
      mode = "reauthorize";
      selecting = false;
      selectButton.disabled = false;
      selectButton.textContent = "Grant access";
      setStatus(`Folder selected: ${handle.name || "workspace"}. Click Grant access to authorize it.`);
      return;
    }

    await publishWorkspace(handle, existingPermission, preferredName);
  } catch (error) {
    if (error?.name === "AbortError") {
      completed = true;
      await postResult({ ok: false, cancelled: true });
      window.close();
      return;
    }

    if (autoAttempt) {
      selecting = false;
      selectButton.disabled = false;
      setStatus("Click Select folder to open the native folder picker.");
      return;
    }

    const details = {
      name: String(error?.name || "Error"),
      message: String(error?.message || error),
      stack: String(error?.stack || ""),
      userActivation: getActivationState(),
      mode
    };
    console.error("[Folio] Folder authorization failed", details);
    setStatus(`Could not connect folder. ${details.name}: ${details.message}`);
    await postResult({ ok: false, error: `${details.name}: ${details.message}` });
  } finally {
    if (!completed) {
      selecting = false;
      selectButton.disabled = false;
    }
  }
}

async function requestReadPermission(handle) {
  const userActivation = getActivationState();
  console.info("[Folio] Requesting folder permission", {
    name: handle.name,
    mode,
    userActivation
  });
  if (navigator.userActivation && !navigator.userActivation.isActive) {
    throw new DOMException(
      "Folder authorization requires an active user gesture. Click Grant access again.",
      "SecurityError"
    );
  }

  try {
    const permission = await handle.requestPermission({ mode: "read" });
    console.info("[Folio] Folder permission result", {
      name: handle.name,
      permission,
      userActivation
    });
    return permission;
  } catch (error) {
    console.error("[Folio] Folder permission request failed", {
      name: String(error?.name || "Error"),
      message: String(error?.message || error),
      stack: String(error?.stack || ""),
      userActivation
    });
    throw error;
  }
}

async function publishWorkspace(handle, permission, preferredName = "") {
  const name = String(preferredName || "").trim() || handle.name || "Selected folder";
  setStatus("Saving workspace…");
  await saveWorkspaceHandle(handle, workspaceKey);

  await chrome.runtime.sendMessage({ type: "FOLIO_PREPARE_OFFSCREEN" }).catch((error) => {
    console.warn("[Folio] Could not prepare offscreen after workspace selection", error);
  });

  try {
    const channel = new BroadcastChannel("folio-workspace");
    channel.postMessage({ type: "FOLIO_SET_WORKSPACE_HANDLE", workspaceKey, handle, name });
    setTimeout(() => channel.close(), 500);
  } catch (broadcastError) {
    console.warn("[Folio] Workspace picker could not broadcast handle", broadcastError);
  }

  await delay(100);
  const refreshed = await chrome.runtime.sendMessage({
    type: "FOLIO_GET_WORKSPACE_STATUS",
    workspaceKey
  }).catch((error) => {
    console.warn("[Folio] Could not refresh workspace status", error);
    return null;
  });

  completed = true;
  await postResult({
    ok: true,
    workspaceKey,
    name,
    permission: permission === "granted" ? "granted" : refreshed?.permission || permission
  });
  window.close();
}

function getActivationState() {
  if (!navigator.userActivation) return { supported: false, isActive: null, hasBeenActive: null };
  return {
    supported: true,
    isActive: navigator.userActivation.isActive,
    hasBeenActive: navigator.userActivation.hasBeenActive
  };
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function hidePickerUiDuringNativeDialog() {
  const root = document.documentElement;
  const previousVisibility = root.style.visibility;
  root.style.visibility = "hidden";
  return () => {
    root.style.visibility = previousVisibility;
  };
}

function setStatus(text) {
  statusEl.textContent = text;
}

async function postResult(payload) {
  const message = {
    type: "FOLIO_WORKSPACE_PICKER_RESULT",
    requestId,
    ...payload
  };

  try {
    await chrome.runtime.sendMessage(message);
  } catch (error) {
    console.warn("Folio workspace picker could not notify the extension", error);
  }

  try {
    if (!openerOrigin) throw new Error("Missing trusted opener origin.");
    window.opener?.postMessage(message, openerOrigin);
  } catch (error) {
    console.warn("Folio workspace picker could not notify opener", error);
  }
}
