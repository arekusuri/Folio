import assert from "node:assert/strict";
import test from "node:test";
import { ApprovalChallengeStore, isAllowedApprovalDecision } from "../lib/approval-store.js";

test("approval challenges are one-time and task-bound", () => {
  let now = 100;
  let id = 0;
  const store = new ApprovalChallengeStore({
    ttlMs: 50,
    now: () => now,
    createId: () => `challenge-${++id}`
  });
  const created = store.create({ taskId: "task-1", workspaceKey: "workspace-1", kind: "sensitive_text" });

  assert.throws(
    () => store.take(created.challengeId, { taskId: "task-2", workspaceKey: "workspace-1", kind: "sensitive_text" }),
    /different task/
  );
  assert.throws(
    () => store.take(created.challengeId, { taskId: "task-1", workspaceKey: "workspace-1", kind: "sensitive_text" }),
    /already used/
  );
});

test("expired approval challenges cannot be used", () => {
  let now = 100;
  const store = new ApprovalChallengeStore({ ttlMs: 20, now: () => now, createId: () => "challenge-1" });
  const created = store.create({ taskId: "task-1", workspaceKey: "workspace-1", kind: "attach_file" });
  now = 121;
  assert.throws(
    () => store.take(created.challengeId, { taskId: "task-1", workspaceKey: "workspace-1", kind: "attach_file" }),
    /expired/
  );
});

test("approval decisions are restricted by challenge kind", () => {
  assert.equal(isAllowedApprovalDecision("sensitive_text", "full"), true);
  assert.equal(isAllowedApprovalDecision("sensitive_text", "masked"), true);
  assert.equal(isAllowedApprovalDecision("sensitive_text", "attach"), false);
  assert.equal(isAllowedApprovalDecision("attach_file", "attach"), true);
  assert.equal(isAllowedApprovalDecision("attach_file", "full"), false);
  assert.equal(isAllowedApprovalDecision("attach_file", "yes"), false);
});
