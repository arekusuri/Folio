import { createWorkspaceRuntime } from "./lib/workspace-runtime.js";

const runtime = createWorkspaceRuntime();
const workspaceChannel = new BroadcastChannel("folio-workspace");
workspaceChannel.addEventListener("message", ({ data }) => {
  if (data?.type === "FOLIO_SET_WORKSPACE_HANDLE" && data.workspaceKey && data.handle) {
    runtime.setHandle(data.workspaceKey, data.handle);
  }
});
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.target !== "folio-offscreen") return false;
  runtime.handleMessage(message).then(sendResponse).catch((error) => {
    console.error("Folio offscreen error", error);
    sendResponse({ ok: false, error: String(error?.message || error) });
  });
  return true;
});

export const { attachFile, listFiles, readFile, resolveApproval } = runtime;
export function closeOffscreenForTests() { workspaceChannel.close(); }
