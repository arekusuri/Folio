import assert from "node:assert/strict";
import test from "node:test";
import { createWorkspaceRuntime } from "../lib/workspace-runtime.js";

test("a directly selected workspace supports browsing, stop, and reload from stored handles", async () => {
  const handle = {
    name: "test-workspace",
    async queryPermission() { return "granted"; },
    async *entries() { yield ["hello.txt", { kind: "file", name: "hello.txt" }]; }
  };
  const key = "site-workspace:test";
  const runtime = createWorkspaceRuntime({ getHandle: async (storedKey) => storedKey === key ? handle : null });
  runtime.setHandle(key, handle);
  const send = (type, extra = {}) => runtime.handleMessage({ type: `FOLIO_OFFSCREEN_${type}`, workspaceKey: key, taskId: "browse", ...extra });
  assert.equal((await send("WORKSPACE_STATUS")).permission, "granted");
  await send("RESET_TASK");
  const call = { tool: "list_files", path: "." };
  const listing = await send("EXECUTE_TOOL", { call });
  assert.equal(listing.ok, true);
  assert.match(JSON.stringify(listing.result), /hello.txt/);
  await send("STOP_TASK");
  assert.equal((await send("EXECUTE_TOOL", { call })).result.status, "error");
  await send("RELEASE_TASK");
  assert.equal((await send("REFRESH_WORKSPACE_HANDLE")).name, "test-workspace");
  const restored = createWorkspaceRuntime({ getHandle: async () => handle });
  assert.equal((await restored.handleMessage({ type: "FOLIO_OFFSCREEN_WORKSPACE_STATUS", workspaceKey: key })).permission, "granted");
});
