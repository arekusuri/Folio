import {
  TOOL_CALL_START,
  TOOL_CALL_END,
  TOOL_RESULT_START,
  TOOL_RESULT_END,
  SYSTEM_NOTICE_START,
  SYSTEM_NOTICE_END
} from "./contracts.js";

export function parseToolCall(text) {
    const pattern = new RegExp(
      `${escapeRegExp(TOOL_CALL_START)}([\\s\\S]*?)${escapeRegExp(TOOL_CALL_END)}`,
      "i"
    );
    const match = String(text || "").match(pattern);
    if (!match) return null;
    const values = {};
    for (const line of match[1].trim().split(/\r?\n/)) {
      const parsed = line.match(/^\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*:\s*(.*?)\s*$/);
      if (parsed) values[parsed[1]] = parsed[2];
    }
    const tool = String(values.tool || "").trim();
    const path = String(values.path || ".").trim();
    const query = String(values.query || "").trim();
    const depth = values.depth === undefined ? undefined : Number(values.depth);
    if (!tool) return { tool: "invalid", path: ".", invalidReason: "TOOL_CALL was missing tool." };
    return { tool, path, query, depth: Number.isInteger(depth) ? depth : undefined };
  }

export function formatToolResult(result) {
    const status = result?.status || "error";
    const valueKey = status === "success" || status === "success_masked" ? "content" : "message";
    const value = sanitizeToolContent(result?.[valueKey] || result?.content || result?.message || "");
    const tool = sanitizeToolContent(result?.tool || "unknown");
    const lines = [TOOL_RESULT_START, `tool: ${tool}`];
    if (result?.query) lines.push(`query: ${sanitizeToolContent(result.query)}`);
    lines.push(
      `path: ${sanitizeToolContent(result?.path || ".")}`,
      `status: ${status}`,
      `${valueKey}:`,
      value,
      TOOL_RESULT_END
    );
    return lines.join("\n");
  }

export function sanitizeToolContent(value) {
    return replaceAllCaseInsensitive(String(value || ""), [
      [TOOL_CALL_START, "[escaped LOCAL_AGENT_TOOL_CALL]"],
      [TOOL_CALL_END, "[escaped END_LOCAL_AGENT_TOOL_CALL]"],
      [TOOL_RESULT_START, "[escaped LOCAL_AGENT_TOOL_RESULT]"],
      [TOOL_RESULT_END, "[escaped END_LOCAL_AGENT_TOOL_RESULT]"],
      [SYSTEM_NOTICE_START, "[escaped LOCAL_AGENT_SYSTEM_NOTICE]"],
      [SYSTEM_NOTICE_END, "[escaped END_LOCAL_AGENT_SYSTEM_NOTICE]"]
    ]);
  }

export function replaceAllCaseInsensitive(source, replacements) {
    return replacements.reduce((value, [marker, replacement]) => {
      const escaped = escapeRegExp(marker);
      return value.replace(new RegExp(escaped, "gi"), replacement);
    }, source);
  }

export function containsTechnicalTurnBlock(text) {
    const source = String(text || "").toLowerCase();
    return [
      TOOL_CALL_START,
      TOOL_RESULT_START,
      SYSTEM_NOTICE_START
    ].some((marker) => source.includes(marker.toLowerCase()));
  }

export function formatSystemNotice({ status, reason, message }) {
    return [SYSTEM_NOTICE_START, `status: ${status}`, `reason: ${reason}`, `message: ${message}`, SYSTEM_NOTICE_END].join("\n");
  }

export function parseTechnicalTurnBlock(text) {
    const source = String(text || "");
    const blocks = [
      ["call", TOOL_CALL_START, TOOL_CALL_END],
      ["result", TOOL_RESULT_START, TOOL_RESULT_END],
      ["notice", SYSTEM_NOTICE_START, SYSTEM_NOTICE_END]
    ];
    for (const [type, startMarker, endMarker] of blocks) {
      const startIndex = findCaseInsensitive(source, startMarker);
      if (startIndex < 0) continue;
      const endIndex = findCaseInsensitive(source, endMarker, startIndex + startMarker.length);
      if (endIndex < 0) continue;
      const body = source.slice(startIndex + startMarker.length, endIndex).trim();
      const data = { type };
      const contentLines = [];
      let readingContent = false;
      for (const line of body.split(/\r?\n/)) {
        if (readingContent) {
          contentLines.push(line);
          continue;
        }
        const match = line.match(/^\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*:\s*(.*?)\s*$/);
        if (!match) continue;
        if (match[1] === "content" || match[1] === "message") {
          readingContent = true;
          if (match[2]) contentLines.push(match[2]);
        } else {
          data[match[1]] = match[2];
        }
      }
      if (contentLines.length) data.content = contentLines.join("\n").trimEnd();
      return data;
    }
    return null;
  }

function findCaseInsensitive(source, marker, fromIndex = 0) {
  return source.toLowerCase().indexOf(marker.toLowerCase(), fromIndex);
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
