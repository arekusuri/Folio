import { getWorkspaceHandle } from "./idb.js";
import { DEFAULT_SETTINGS, normalizeSettings } from "./defaults.js";
import { ApprovalChallengeStore, isAllowedApprovalDecision } from "./approval-store.js";
import { containsPrivateKeyBlock, maskSensitiveText } from "./redaction.js";

// Shared by the extension document and the content script that owns a native picker handle.
export function createWorkspaceRuntime({ getHandle = getWorkspaceHandle } = {}) {
  const workspaceCache = new Map();
  const taskState = new Map();
  const approvalChallenges = new ApprovalChallengeStore();
  const TASK_TTL_MS = 60 * 60 * 1000;

  async function handleMessage(message) {
    approvalChallenges.prune();
    switch (message.type) {
      case "FOLIO_OFFSCREEN_WORKSPACE_STATUS":
        return getWorkspaceStatus(message.workspaceKey);

      case "FOLIO_OFFSCREEN_REFRESH_WORKSPACE_HANDLE": {
        const workspaceKey = normalizeWorkspaceKey(message.workspaceKey);
        if (workspaceKey) workspaceCache.delete(workspaceKey);
        return getWorkspaceStatus(workspaceKey);
      }

      case "FOLIO_OFFSCREEN_RESET_TASK": {
        const taskId = requireTaskId(message.taskId);
        pruneTaskState();
        approvalChallenges.deleteForTask(taskId);
        taskState.set(taskId, { totalBytes: 0, toolCalls: 0, stopped: false, updatedAt: Date.now() });
        return { ok: true };
      }

      case "FOLIO_OFFSCREEN_STOP_TASK": {
        const taskId = message.taskId;
        if (taskId && taskState.has(taskId)) taskState.get(taskId).stopped = true;
        if (taskId) approvalChallenges.deleteForTask(taskId);
        return { ok: true };
      }

      case "FOLIO_OFFSCREEN_RELEASE_TASK": {
        const taskId = message.taskId;
        if (taskId) {
          taskState.delete(taskId);
          approvalChallenges.deleteForTask(taskId);
        }
        return { ok: true };
      }

      case "FOLIO_OFFSCREEN_EXECUTE_TOOL":
        return executeTool(message);

      case "FOLIO_OFFSCREEN_RESOLVE_APPROVAL":
        return resolveApproval(message);

      default:
        return { ok: false, error: `Unknown offscreen message type: ${message.type}` };
    }
  }

  function getSettingsFromMessage(message) {
    return normalizeSettings(message?.settings || DEFAULT_SETTINGS);
  }

  function normalizeWorkspaceKey(value) {
    const key = String(value || "").trim();
    return key || null;
  }

  async function getCurrentWorkspaceEntry(workspaceKey) {
    const key = normalizeWorkspaceKey(workspaceKey);
    if (!key) return null;
    if (workspaceCache.has(key)) return workspaceCache.get(key);

    const handle = await getHandle(key);
    if (!handle) return null;

    const entry = { handle, name: handle.name || "Selected folder" };
    workspaceCache.set(key, entry);
    return entry;
  }

  async function getWorkspaceStatus(workspaceKey) {
    const key = normalizeWorkspaceKey(workspaceKey);
    if (!key) return { ok: true, hasWorkspace: false, name: null, permission: "missing" };

    const entry = await getCurrentWorkspaceEntry(key);
    if (!entry?.handle) return { ok: true, hasWorkspace: false, name: null, permission: "missing" };

    let permission = "unknown";
    try {
      permission = await entry.handle.queryPermission({ mode: "read" });
    } catch (error) {
      permission = "error";
    }

    return { ok: true, hasWorkspace: true, name: entry.name || entry.handle.name || "Selected folder", permission };
  }

  async function executeTool(message) {
    const taskId = requireTaskId(message.taskId);
    const settings = getSettingsFromMessage(message);
    const call = validateToolCall(message.call);
    const state = getTaskState(taskId);

    if (state.stopped) return toolResult(call, "error", "Agent task was stopped by the user.");

    state.toolCalls += 1;
    if (state.toolCalls > settings.maxToolCalls) {
      return toolResult(call, "error", `Tool call limit reached (${settings.maxToolCalls}).`);
    }

    const workspaceKey = normalizeWorkspaceKey(message.workspaceKey);
    const workspaceEntry = await getCurrentWorkspaceEntry(workspaceKey);
    const root = workspaceEntry?.handle || null;
    if (!root) return toolResult(call, "error", "No workspace is selected for this chat. Use the Folio dropdown and choose Select folder for this chat.");

    // Chrome can report a persisted directory handle as "prompt" in an offscreen
    // document even when its read operations are still authorized. Probe the
    // operation itself and let File System Access return NotAllowedError if the
    // permission is genuinely unavailable.
    const permission = await root.queryPermission({ mode: "read" }).catch((error) => {
      console.warn("[Folio] Could not query workspace permission", error);
      return "unknown";
    });
    if (permission !== "granted") {
      console.info(`[Folio] Workspace permission reports "${permission}"; attempting the requested read operation.`);
    }

    switch (call.tool) {
      case "list_files":
        return listFiles(root, call, settings, state);
      case "read_file":
        return readFile(root, call, settings, state, taskId, workspaceKey);
      case "search_files":
        return searchFiles(root, call, settings, state);
      case "grep_files":
        return grepFiles(root, call, settings, state);
      case "get_file_info":
        return getFileInfo(root, call, settings, state);
      case "attach_file":
        return attachFile(root, call, settings, state, taskId, workspaceKey);
      default:
        return toolResult(call, "error", `Unsupported tool: ${call.tool}`);
    }
  }

  function requireTaskId(taskId) {
    if (!taskId || typeof taskId !== "string") throw new Error("Missing taskId.");
    return taskId;
  }

  function getTaskState(taskId) {
    pruneTaskState();
    const state = taskState.get(taskId) || {
      totalBytes: 0,
      toolCalls: 0,
      stopped: false,
      updatedAt: Date.now()
    };
    state.updatedAt = Date.now();
    taskState.set(taskId, state);
    return state;
  }

  function pruneTaskState() {
    const cutoff = Date.now() - TASK_TTL_MS;
    for (const [taskId, state] of taskState) {
      if ((state.updatedAt || 0) < cutoff) {
        taskState.delete(taskId);
        approvalChallenges.deleteForTask(taskId);
      }
    }
  }

  function validateToolCall(rawCall) {
    if (!rawCall || typeof rawCall !== "object") throw new Error("Invalid tool call.");

    const tool = String(rawCall.tool || "").trim();
    const allowed = new Set(["list_files", "read_file", "search_files", "grep_files", "get_file_info", "attach_file"]);
    if (!tool) throw new Error("Missing tool name.");
    if (!allowed.has(tool)) throw new Error(`Tool is not allowed: ${tool}`);

    const call = { tool };

    if (tool === "search_files" || tool === "grep_files") {
      call.query = String(rawCall.query || "").trim();
      if (!call.query) throw new Error(`${tool} requires query.`);
      call.path = normalizeRelativePath(String(rawCall.path || ".").trim());
      return call;
    }

    call.path = normalizeRelativePath(String(rawCall.path || ".").trim());
    if (tool === "list_files" && rawCall.depth !== undefined) {
      const depth = Number(rawCall.depth);
      if (!Number.isInteger(depth) || depth < 1) throw new Error("list_files depth must be a positive integer.");
      call.depth = Math.min(depth, 20);
    }
    return call;
  }

  function normalizeRelativePath(path) {
    const normalized = path.replaceAll("\\", "/").trim();
    if (!normalized || normalized === "./") return ".";
    if (normalized.startsWith("/") || /^[a-zA-Z]:\//.test(normalized)) throw new Error("Absolute paths are not allowed.");
    const parts = normalized.split("/").filter(Boolean);
    if (parts.some((part) => part === "..")) throw new Error("Paths containing '..' are not allowed.");
    return parts.length ? parts.join("/") : ".";
  }

  async function getDirectoryHandleByPath(root, path) {
    if (path === ".") return root;
    let current = root;
    for (const segment of path.split("/")) {
      current = await current.getDirectoryHandle(segment, { create: false });
    }
    return current;
  }

  async function getFileHandleByPath(root, path) {
    const parts = path.split("/").filter(Boolean);
    const fileName = parts.pop();
    if (!fileName) throw new Error("Path must point to a file.");
    let current = root;
    for (const segment of parts) {
      current = await current.getDirectoryHandle(segment, { create: false });
    }
    return current.getFileHandle(fileName, { create: false });
  }

  async function listFiles(root, call, settings, state) {
    try {
      const directory = await getDirectoryHandleByPath(root, call.path);
      const items = [];
      const truncated = { value: false };
      const budget = createScanBudget(settings);
      const largeDirs = new Set(settings.largeDirs.map((x) => x.toLowerCase()));

      await walkDirectory({
        dir: directory,
        basePath: call.path === "." ? "" : call.path,
        items,
        truncated,
        maxItems: settings.maxListItems,
        maxDepth: call.depth || settings.maxListDepth,
        depth: 0,
        state,
        budget,
        largeDirs,
        includeDirs: true,
        includeFiles: true,
        onFile: (itemPath) => itemPath + (isSensitiveName(itemPath, settings.sensitiveNamePatterns) ? " [sensitive]" : "")
      });

      let content = items.join("\n") || "[empty directory]";
      if (truncated.value) content += "\n[listing truncated by Folio limits]";
      return boundedToolResult(call, "success", content, settings, state);
    } catch (error) {
      if (error?.name === "AbortError") return toolResult(call, "error", "Agent task was stopped by the user.");
      return toolResult(call, "error", String(error?.message || error));
    }
  }

  async function searchFiles(root, call, settings, state) {
    try {
      const directory = await getDirectoryHandleByPath(root, call.path);
      const query = call.query.toLowerCase();
      const results = [];
      const truncated = { value: false };
      const budget = createScanBudget(settings);
      const largeDirs = new Set(settings.largeDirs.map((x) => x.toLowerCase()));

      await walkDirectory({
        dir: directory,
        basePath: call.path === "." ? "" : call.path,
        items: results,
        truncated,
        maxItems: settings.maxSearchResults,
        maxDepth: settings.maxListDepth,
        depth: 0,
        state,
        budget,
        largeDirs,
        includeDirs: true,
        includeFiles: true,
        onDirectory: (itemPath, name) => (itemPath.toLowerCase().includes(query) || name.toLowerCase().includes(query)) ? `${itemPath}/` : null,
        onFile: (itemPath, name) => {
          if (!itemPath.toLowerCase().includes(query) && !name.toLowerCase().includes(query)) return null;
          return itemPath + (isSensitiveName(itemPath, settings.sensitiveNamePatterns) ? " [sensitive]" : "");
        }
      });

      let content = results.join("\n") || `[no file or folder names matched query: ${call.query}]`;
      if (truncated.value) content += "\n[search truncated by Folio limits]";
      return boundedToolResult(call, "success", content, settings, state);
    } catch (error) {
      if (error?.name === "AbortError") return toolResult(call, "error", "Agent task was stopped by the user.");
      return toolResult(call, "error", String(error?.message || error));
    }
  }

  async function grepFiles(root, call, settings, state) {
    try {
      const directory = await getDirectoryHandleByPath(root, call.path);
      const query = call.query.toLowerCase();
      const results = [];
      const truncated = { value: false };
      const budget = createScanBudget(settings);
      const largeDirs = new Set(settings.largeDirs.map((x) => x.toLowerCase()));

      await walkFileHandles({
        dir: directory,
        basePath: call.path === "." ? "" : call.path,
        maxResults: settings.maxGrepResults,
        maxDepth: settings.maxListDepth,
        depth: 0,
        state,
        budget,
        largeDirs,
        truncated,
        async onFile(itemPath, fileHandle) {
          assertToolTaskActive(state);
          if (results.length >= settings.maxGrepResults) {
            truncated.value = true;
            return;
          }

          const file = await fileHandle.getFile();
          assertToolTaskActive(state);
          if (file.size > settings.maxGrepFileSizeKb * 1024) return;
          if (!await isTextFile(file, itemPath, file.type)) return;

          const content = await file.text();
          assertToolTaskActive(state);
          const sensitive = isSensitiveName(itemPath, settings.sensitiveNamePatterns) || Boolean(detectSensitivityInContent(content, settings));
          const lines = content.split(/\r?\n/);
          let hiddenMatches = 0;

          for (let i = 0; i < lines.length; i += 1) {
            if ((i & 63) === 0) assertToolTaskActive(state);
            if (!lines[i].toLowerCase().includes(query)) continue;
            if (sensitive) {
              hiddenMatches += 1;
              continue;
            }
            const excerpt = collapseWhitespace(lines[i]).slice(0, 220);
            results.push(`${itemPath}:${i + 1}: ${excerpt}`);
            if (results.length >= settings.maxGrepResults) {
              truncated.value = true;
              return;
            }
          }

          if (hiddenMatches > 0) {
            results.push(`${itemPath} [sensitive]: ${hiddenMatches} match(es), content not shown. Use read_file if explicitly needed.`);
          }
        }
      });

      let content = results.join("\n") || `[no text matches found for query: ${call.query}]`;
      if (truncated.value) content += "\n[grep truncated by Folio limits]";
      return boundedToolResult(call, "success", content, settings, state);
    } catch (error) {
      if (error?.name === "AbortError") return toolResult(call, "error", "Agent task was stopped by the user.");
      return toolResult(call, "error", String(error?.message || error));
    }
  }

  async function getFileInfo(root, call, settings, state) {
    try {
      const fileHandle = await getFileHandleByPath(root, call.path);
      const file = await fileHandle.getFile();
      const mime = inferMimeType(call.path, file.type);
      const textLike = await isTextFile(file, call.path, mime);
      const kind = textLike ? "text" : classifyKind(call.path, mime);
      const byNameSensitive = isSensitiveName(call.path, settings.sensitiveNamePatterns);
      let byContentSensitive = false;

      if (textLike && file.size <= settings.maxFileSizeKb * 1024) {
        const content = await file.text();
        byContentSensitive = Boolean(detectSensitivityInContent(content, settings));
      }

      const sensitive = byNameSensitive || byContentSensitive;
      const recommended = kind === "text" ? "read_file" : "attach_file";
      const content = [
        `name: ${file.name}`,
        `path: ${call.path}`,
        `type: ${mime || "unknown"}`,
        `kind: ${kind}`,
        `size_bytes: ${file.size}`,
        `size_human: ${formatBytes(file.size)}`,
        `sensitive: ${sensitive ? "true" : "false"}`,
        `recommended_delivery: ${recommended}`
      ].join("\n");

      return boundedToolResult(call, "success", content, settings, state);
    } catch (error) {
      return toolResult(call, "error", String(error?.message || error));
    }
  }

  async function readFile(root, call, settings, state, taskId, workspaceKey) {
    try {
      const fileHandle = await getFileHandleByPath(root, call.path);
      const file = await fileHandle.getFile();
      const mime = inferMimeType(call.path, file.type);

      if (!await isTextFile(file, call.path, mime)) {
        return toolResult(call, "error", `This file does not look like text (${mime || "unknown"}). Use get_file_info or attach_file.`);
      }

      if (file.size > settings.maxFileSizeKb * 1024) {
        return toolResult(call, "error", `File is larger than the configured text-read limit (${settings.maxFileSizeKb} KB). Use get_file_info or attach_file.`);
      }

      const content = await file.text();
      const sensitiveReason = detectSensitivity(call.path, content, settings);

      if (sensitiveReason) {
        const challenge = approvalChallenges.create({
          taskId,
          workspaceKey,
          kind: "sensitive_text",
          call,
          path: call.path,
          reason: sensitiveReason,
          payload: {
            content,
            policy: {
              sensitiveContentPatterns: [...settings.sensitiveContentPatterns]
            }
          }
        });
        return {
          ok: true,
          approvalRequired: true,
          approvalKind: "sensitive_text",
          approvalChallengeId: challenge.challengeId,
          expiresAt: challenge.expiresAt,
          path: call.path,
          reason: sensitiveReason,
          call
        };
      }

      return boundedToolResult(call, "success", content, settings, state);
    } catch (error) {
      return toolResult(call, "error", String(error?.message || error));
    }
  }

  async function attachFile(root, call, settings, state, taskId, workspaceKey) {
    try {
      const fileHandle = await getFileHandleByPath(root, call.path);
      const file = await fileHandle.getFile();
      const mime = inferMimeType(call.path, file.type);
      const textLike = await isTextFile(file, call.path, mime);
      const kind = textLike ? "text" : classifyKind(call.path, mime);

      if (file.size > settings.maxAttachSizeKb * 1024) {
        return toolResult(call, "error", `File is larger than the configured attach limit (${settings.maxAttachSizeKb} KB).`);
      }

      let sensitiveReason = "";
      if (isSensitiveName(call.path, settings.sensitiveNamePatterns)) sensitiveReason = "name_pattern";
      if (!sensitiveReason && textLike && file.size <= settings.maxFileSizeKb * 1024) {
        const content = await file.text();
        sensitiveReason = detectSensitivityInContent(content, settings);
      }

      const fileInfo = {
        name: file.name,
        size: file.size,
        type: mime,
        kind,
        sensitive: Boolean(sensitiveReason)
      };
      const challenge = approvalChallenges.create({
        taskId,
        workspaceKey,
        kind: "attach_file",
        call,
        path: call.path,
        reason: sensitiveReason || "attachment_confirmation",
        fileInfo,
        payload: { file, mime, fileInfo }
      });
      return {
        ok: true,
        approvalRequired: true,
        approvalKind: "attach_file",
        approvalChallengeId: challenge.challengeId,
        expiresAt: challenge.expiresAt,
        path: call.path,
        reason: sensitiveReason || "attachment_confirmation",
        fileInfo,
        call
      };
    } catch (error) {
      return toolResult(call, "error", String(error?.message || error));
    }
  }

  async function resolveApproval(message) {
    const taskId = requireTaskId(message.taskId);
    const settings = getSettingsFromMessage(message);
    const state = getTaskState(taskId);
    const workspaceKey = normalizeWorkspaceKey(message.workspaceKey);
    const challengeId = String(message.challengeId || "").trim();
    const decision = String(message.decision || "").trim();

    if (state.stopped) {
      approvalChallenges.deleteForTask(taskId);
      return { ok: false, error: "Agent task was stopped by the user." };
    }
    if (!challengeId) return { ok: false, error: "Missing approval challengeId." };

    let challenge;
    try {
      challenge = approvalChallenges.take(challengeId, { taskId, workspaceKey });
    } catch (error) {
      return { ok: false, error: String(error?.message || error) };
    }

    if (!isAllowedApprovalDecision(challenge.kind, decision)) {
      return toolResult(challenge.call, "error", `Invalid ${challenge.kind} decision: ${decision || "missing"}.`);
    }
    if (decision === "deny") {
      const message = challenge.kind === "sensitive_text"
        ? "The user did not authorize sending this sensitive file."
        : "The user did not authorize attaching this file.";
      return toolResult(challenge.call, "denied", message);
    }

    if (challenge.kind === "sensitive_text") {
      const content = String(challenge.payload?.content || "");
      if (decision === "masked") {
        const redacted = maskSensitiveText({
          content,
          path: challenge.path,
          patterns: challenge.payload?.policy?.sensitiveContentPatterns || settings.sensitiveContentPatterns,
          reason: challenge.reason
        });
        if (containsPrivateKeyBlock(redacted.content)) {
          return toolResult(challenge.call, "error", "Sensitive content could not be fully redacted.");
        }
        const report = redacted.report;
        const summary = report.withheldNameSensitiveFiles
          ? "\n[Folio withheld the full contents because the filename is sensitive]"
          : `\n[Folio redacted ${report.privateKeyBlocks} private-key block(s) and ${report.sensitiveLines} sensitive line(s)]`;
        return boundedToolResult(challenge.call, "success_masked", redacted.content + summary, settings, state);
      }
      return boundedToolResult(challenge.call, "success", content, settings, state);
    }

    const file = challenge.payload?.file;
    const mime = challenge.payload?.mime || "application/octet-stream";
    const fileInfo = challenge.payload?.fileInfo || { name: file?.name, size: file?.size, type: mime };
    if (!file) return toolResult(challenge.call, "error", "Approved attachment snapshot is unavailable.");

    const base64 = await fileToBase64(file);
    return {
      ok: true,
      result: {
        tool: challenge.call.tool,
        path: challenge.call.path,
        status: "attach_ready",
        content: `File is ready to attach: ${fileInfo.name || file.name} (${mime}, ${formatBytes(fileInfo.size || file.size || 0)}).`,
        attachment: {
          name: fileInfo.name || file.name,
          type: mime,
          size: fileInfo.size || file.size,
          base64
        }
      }
    };
  }

  function assertToolTaskActive(state) {
    if (state?.stopped) throw new DOMException("Agent task was stopped by the user.", "AbortError");
  }

  function createScanBudget(settings) {
    return {
      files: 0,
      directories: 0,
      maxFiles: settings.maxScannedFiles,
      maxDirectories: settings.maxScannedDirectories,
      deadline: Date.now() + settings.scanTimeoutMs
    };
  }

  function consumeScanBudget(budget, kind) {
    if (Date.now() > budget.deadline) return false;
    if (kind === "directory") {
      if (budget.directories >= budget.maxDirectories) return false;
      budget.directories += 1;
      return true;
    }
    if (budget.files >= budget.maxFiles) return false;
    budget.files += 1;
    return true;
  }

  async function walkDirectory({ dir, basePath, items, truncated, maxItems, maxDepth, depth, state, budget, largeDirs, includeDirs, includeFiles, onDirectory, onFile }) {
    assertToolTaskActive(state);
    if (!consumeScanBudget(budget, "directory")) {
      truncated.value = true;
      return;
    }
    if (items.length >= maxItems) {
      truncated.value = true;
      return;
    }

    const entries = [];
    for await (const [name, handle] of dir.entries()) entries.push([name, handle]);
    entries.sort(([aName, aHandle], [bName, bHandle]) => {
      if (aHandle.kind !== bHandle.kind) return aHandle.kind === "directory" ? -1 : 1;
      return aName.localeCompare(bName);
    });

    for (const [name, handle] of entries) {
      assertToolTaskActive(state);
      if (items.length >= maxItems) {
        truncated.value = true;
        return;
      }

      const itemPath = basePath ? `${basePath}/${name}` : name;
      if (handle.kind === "directory") {
        const rendered = onDirectory ? onDirectory(itemPath, name, handle) : `${itemPath}/`;
        if (includeDirs && rendered) items.push(rendered);
        if (largeDirs.has(name.toLowerCase())) {
          if (!onDirectory && includeDirs && !items.includes(`${itemPath}/ [truncated]`)) items.push(`${itemPath}/ [truncated]`);
          continue;
        }
        if (depth + 1 < maxDepth) {
          await walkDirectory({ dir: handle, basePath: itemPath, items, truncated, maxItems, maxDepth, depth: depth + 1, state, budget, largeDirs, includeDirs, includeFiles, onDirectory, onFile });
        }
        continue;
      }

      if (includeFiles) {
        if (!consumeScanBudget(budget, "file")) {
          truncated.value = true;
          return;
        }
        const rendered = onFile ? onFile(itemPath, name, handle) : itemPath;
        if (rendered) items.push(rendered);
      }
    }
  }

  async function walkFileHandles({ dir, basePath, maxResults, maxDepth, depth, state, budget, largeDirs, truncated, onFile }) {
    assertToolTaskActive(state);
    if (!consumeScanBudget(budget, "directory")) {
      truncated.value = true;
      return;
    }
    if (depth >= maxDepth) return;
    const entries = [];
    for await (const [name, handle] of dir.entries()) entries.push([name, handle]);
    entries.sort(([aName, aHandle], [bName, bHandle]) => {
      if (aHandle.kind !== bHandle.kind) return aHandle.kind === "directory" ? -1 : 1;
      return aName.localeCompare(bName);
    });

    for (const [name, handle] of entries) {
      assertToolTaskActive(state);
      if (truncated.value) return;
      const itemPath = basePath ? `${basePath}/${name}` : name;
      if (handle.kind === "directory") {
        if (largeDirs.has(name.toLowerCase())) continue;
        await walkFileHandles({ dir: handle, basePath: itemPath, maxResults, maxDepth, depth: depth + 1, state, budget, largeDirs, truncated, onFile });
      } else {
        if (!consumeScanBudget(budget, "file")) {
          truncated.value = true;
          return;
        }
        await onFile(itemPath, handle);
      }
    }
  }

  function detectSensitivity(path, content, settings) {
    if (isSensitiveName(path, settings.sensitiveNamePatterns)) return "name_pattern";
    return detectSensitivityInContent(content, settings);
  }

  function detectSensitivityInContent(content, settings) {
    if (containsPrivateKeyBlock(content)) return "private_key_block";
    const upper = String(content || "").toUpperCase();
    const matched = settings.sensitiveContentPatterns.find((pattern) => upper.includes(String(pattern).toUpperCase()));
    return matched ? `content_pattern:${matched}` : "";
  }

  function isSensitiveName(path, patterns) {
    const fileName = path.split("/").pop() || path;
    const lowerPath = path.toLowerCase();
    const lowerName = fileName.toLowerCase();

    return patterns.some((pattern) => {
      const lowerPattern = String(pattern).toLowerCase().trim();
      if (!lowerPattern) return false;
      if (!lowerPattern.includes("*")) return lowerName === lowerPattern || lowerPath.endsWith(`/${lowerPattern}`);
      const regex = new RegExp(`^${globToRegexSource(lowerPattern)}$`, "i");
      return regex.test(lowerName) || regex.test(lowerPath);
    });
  }

  function globToRegexSource(value) {
    return String(value).replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  }

  function boundedToolResult(call, status, content, settings, state) {
    const bytes = new TextEncoder().encode(String(content || "")).length;
    if (state.totalBytes + bytes > settings.maxTotalBytes) {
      return toolResult(call, "error", `Total content limit reached (${settings.maxTotalBytes} bytes).`);
    }
    state.totalBytes += bytes;
    return toolResult(call, status, content);
  }

  function toolResult(call, status, contentOrMessage) {
    const contentKey = status === "success" || status === "success_masked" ? "content" : "message";
    return { ok: true, result: { tool: call.tool, path: call.path || ".", status, [contentKey]: String(contentOrMessage || "") } };
  }

  async function isTextFile(file, path, mime) {
    if (isLikelyTextFile(path, mime)) return true;
    if (!file?.slice) return false;
    const sample = new Uint8Array(await file.slice(0, 4096).arrayBuffer());
    if (!sample.length) return true;
    let suspicious = 0;
    for (const byte of sample) {
      if (byte === 0) return false;
      if (byte < 7 || (byte > 13 && byte < 32)) suspicious += 1;
    }
    return suspicious / sample.length < 0.05;
  }

  function isLikelyTextFile(path, mime) {
    const ext = extensionOf(path);
    if (mime && (mime.startsWith("text/") || ["application/json", "application/xml", "application/javascript", "application/typescript", "image/svg+xml"].includes(mime))) return true;
    return new Set([
      "txt", "md", "markdown", "json", "jsonc", "js", "jsx", "ts", "tsx", "mjs", "cjs", "css", "scss", "sass", "less", "html", "htm", "xml", "svg", "yml", "yaml", "toml", "ini", "env", "gitignore", "dockerignore", "py", "rb", "go", "rs", "java", "c", "h", "cpp", "hpp", "cs", "php", "sh", "bash", "zsh", "sql", "prisma", "vue", "svelte", "astro", "tsx"
    ]).has(ext) || path.split("/").pop()?.startsWith(".");
  }

  function inferMimeType(path, provided) {
    if (provided) return provided;
    const ext = extensionOf(path);
    const map = {
      png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", svg: "image/svg+xml",
      pdf: "application/pdf", txt: "text/plain", md: "text/markdown", json: "application/json", js: "application/javascript", mjs: "application/javascript", ts: "text/typescript", tsx: "text/typescript", jsx: "text/javascript", css: "text/css", html: "text/html", xml: "application/xml", csv: "text/csv", yaml: "text/yaml", yml: "text/yaml"
    };
    return map[ext] || "application/octet-stream";
  }

  function classifyKind(path, mime) {
    if (mime.startsWith("image/")) return "image";
    if (mime === "application/pdf") return "pdf";
    if (isLikelyTextFile(path, mime)) return "text";
    return "binary";
  }

  function extensionOf(path) {
    const name = path.split("/").pop() || "";
    const idx = name.lastIndexOf(".");
    return idx >= 0 ? name.slice(idx + 1).toLowerCase() : name.toLowerCase();
  }

  function collapseWhitespace(value) {
    return String(value || "").replace(/\s+/g, " ").trim();
  }

  function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }

  function fileToBase64(file) {
    if (typeof FileReader === "undefined" && file.arrayBuffer) {
      return file.arrayBuffer().then((buffer) => {
        const bytes = new Uint8Array(buffer);
        let binary = "";
        for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
        return btoa(binary);
      });
    }
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || "");
        resolve(result.includes(",") ? result.split(",").pop() : result);
      };
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
  }

  return { handleMessage, attachFile, listFiles, readFile, resolveApproval, setHandle(key, handle) { workspaceCache.set(key, { handle, name: handle.name }); } };
}
