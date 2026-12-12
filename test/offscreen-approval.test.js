import assert from "node:assert/strict";
import test, { after } from "node:test";
import { normalizeSettings, DEFAULT_SETTINGS } from "../lib/defaults.js";

globalThis.chrome = {
  runtime: {
    onMessage: { addListener() {} }
  }
};

const { attachFile, closeOffscreenForTests, listFiles, readFile, resolveApproval } = await import(
  `../offscreen.js?test=${Date.now()}`
);
after(() => closeOffscreenForTests());

function createRoot(initialFile) {
  let currentFile = initialFile;
  const root = {
    async getFileHandle(name) {
      if (name !== initialFile.name) throw new Error("File not found");
      return { async getFile() { return currentFile; } };
    },
    async getDirectoryHandle() {
      throw new Error("Directory not found");
    },
    replaceFile(file) {
      currentFile = file;
    }
  };
  return root;
}

function createSettings(overrides = {}) {
  return normalizeSettings({ ...DEFAULT_SETTINGS, ...overrides });
}

function createState() {
  return { totalBytes: 0, toolCalls: 1, stopped: false, updatedAt: Date.now() };
}

test("approval masking uses the policy snapshot from challenge creation", async () => {
  const file = new File(["PASSWORD=policy-secret"], "notes.txt", { type: "text/plain" });
  const root = createRoot(file);
  const taskId = "task-policy-snapshot";
  const workspaceKey = "workspace-policy-snapshot";
  const initialSettings = createSettings({ sensitiveContentPatterns: ["PASSWORD"] });

  const challenge = await readFile(root, { tool: "read_file", path: "notes.txt" }, initialSettings, createState(), taskId, workspaceKey);
  assert.equal(challenge.approvalRequired, true);

  const result = await resolveApproval({
    taskId,
    workspaceKey,
    challengeId: challenge.approvalChallengeId,
    decision: "masked",
    settings: createSettings({ sensitiveContentPatterns: [] })
  });
  assert.equal(result.result.status, "success_masked");
  assert.equal(result.result.content.includes("policy-secret"), false);
});

test("truncated private-key content is challenged and fully masked", async () => {
  const file = new File([
    "prefix\n-----BEGIN RSA PRIVATE KEY\nprivate-key-body-without-end-marker"
  ], "key-material.txt", { type: "text/plain" });
  const root = createRoot(file);
  const taskId = "task-truncated-key";
  const workspaceKey = "workspace-truncated-key";
  const settings = createSettings();

  const challenge = await readFile(root, { tool: "read_file", path: "key-material.txt" }, settings, createState(), taskId, workspaceKey);
  assert.equal(challenge.approvalRequired, true);
  assert.equal(challenge.reason, "private_key_block");

  const result = await resolveApproval({
    taskId,
    workspaceKey,
    challengeId: challenge.approvalChallengeId,
    decision: "masked",
    settings
  });
  assert.equal(result.result.content.includes("private-key-body"), false);
});

test("attachment approval uses the immutable File snapshot captured before consent", async () => {
  const original = new File(["original-approved-bytes"], "report.txt", { type: "text/plain" });
  const root = createRoot(original);
  const taskId = "task-attachment-snapshot";
  const workspaceKey = "workspace-attachment-snapshot";
  const settings = createSettings();

  const challenge = await attachFile(root, { tool: "attach_file", path: "report.txt" }, settings, createState(), taskId, workspaceKey);
  assert.equal(challenge.approvalRequired, true);
  root.replaceFile(new File(["changed-after-approval"], "report.txt", { type: "text/plain" }));

  const result = await resolveApproval({
    taskId,
    workspaceKey,
    challengeId: challenge.approvalChallengeId,
    decision: "attach",
    settings
  });
  const decoded = Buffer.from(result.result.attachment.base64, "base64").toString("utf8");
  assert.equal(decoded, "original-approved-bytes");
});

test("extensionless text is sniffed while binary content is rejected", async () => {
  const textFile = new File(["plain extensionless text\n"], "NOTES", { type: "application/octet-stream" });
  const textRoot = createRoot(textFile);
  const textResult = await readFile(
    textRoot,
    { tool: "read_file", path: "NOTES" },
    createSettings(),
    createState(),
    "task-extensionless-text",
    "workspace-extensionless-text"
  );
  assert.equal(textResult.result.status, "success");
  assert.match(textResult.result.content, /plain extensionless text/);

  const binaryFile = new File([new Uint8Array([0, 1, 2, 3, 0, 4])], "BLOB", { type: "application/octet-stream" });
  const binaryResult = await readFile(
    createRoot(binaryFile),
    { tool: "read_file", path: "BLOB" },
    createSettings(),
    createState(),
    "task-binary-sniff",
    "workspace-binary-sniff"
  );
  assert.equal(binaryResult.result.status, "error");
  assert.match(binaryResult.result.message, /does not look like text/);
});

test("recursive listings enforce scan budgets and cancellation", async () => {
  const files = Array.from({ length: 5 }, (_, index) => [
    `file-${index}.txt`,
    { kind: "file" }
  ]);
  const directory = {
    async *entries() {
      for (const entry of files) yield entry;
    }
  };
  const truncated = await listFiles(
    directory,
    { tool: "list_files", path: ".", depth: 1 },
    createSettings({ maxScannedFiles: 2, maxListItems: 20 }),
    createState()
  );
  assert.match(truncated.result.content, /listing truncated/);
  assert.equal((truncated.result.content.match(/file-\d\.txt/g) || []).length, 2);

  const stoppedState = { ...createState(), stopped: true };
  const cancelled = await listFiles(
    directory,
    { tool: "list_files", path: ".", depth: 1 },
    createSettings(),
    stoppedState
  );
  assert.equal(cancelled.result.status, "error");
  assert.match(cancelled.result.message, /stopped by the user/);
});
