import assert from "node:assert/strict";
import test from "node:test";
import { TOOL_CALL_START, TOOL_RESULT_START } from "../src/content/contracts.js";
import {
  containsTechnicalTurnBlock,
  formatSystemNotice,
  formatToolResult,
  parseTechnicalTurnBlock,
  parseToolCall,
  sanitizeToolContent
} from "../src/content/protocol.js";

test("tool calls parse case-insensitively", () => {
  const call = parseToolCall([
    "%%local_agent_tool_call%%",
    "tool: read_file",
    "path: src/index.js",
    "%%end_local_agent_tool_call%%"
  ].join("\n"));
  assert.deepEqual(call, {
    tool: "read_file",
    path: "src/index.js",
    query: "",
    depth: undefined
  });
});

test("protocol markers from file content are escaped case-insensitively", () => {
  const source = `${TOOL_CALL_START}\n%%local_agent_tool_result%%`;
  const sanitized = sanitizeToolContent(source);
  assert.equal(sanitized.includes(TOOL_CALL_START), false);
  assert.equal(sanitized.toLowerCase().includes(TOOL_RESULT_START.toLowerCase()), false);
});

test("formatted tool results escape untrusted content", () => {
  const result = formatToolResult({
    tool: "read_file",
    path: "notes.txt",
    status: "success",
    content: "%%local_agent_tool_call%%"
  });
  assert.equal(result.toLowerCase().includes(TOOL_CALL_START.toLowerCase()), false);
  assert.match(result, /\[escaped LOCAL_AGENT_TOOL_CALL\]/);
});

test("formatted metadata fields cannot inject protocol markers", () => {
  const result = formatToolResult({
    tool: "read_file",
    path: `notes/${TOOL_CALL_START}.txt`,
    query: TOOL_RESULT_START,
    status: "error",
    message: "failed"
  });
  assert.match(result, /path: notes\/\[escaped LOCAL_AGENT_TOOL_CALL\]\.txt/);
  assert.match(result, /query: \[escaped LOCAL_AGENT_TOOL_RESULT\]/);
  assert.equal(result.match(/%%LOCAL_AGENT_TOOL_RESULT%%/g).length, 1);
});

test("technical turn parsing identifies protocol blocks", () => {
  const parsed = parseTechnicalTurnBlock([
    TOOL_RESULT_START,
    "tool: list_files",
    "path: .",
    "status: success",
    "content:",
    "file.txt",
    "%%END_LOCAL_AGENT_TOOL_RESULT%%"
  ].join("\n"));
  assert.equal(parsed.type, "result");
  assert.equal(parsed.tool, "list_files");
  assert.equal(parsed.content, "file.txt");
});

test("technical turn detection and parsing are case-insensitive", () => {
  const source = [
    "%%local_agent_system_notice%%",
    "status: stopped",
    "reason: test",
    "message: notice",
    "%%end_local_agent_system_notice%%"
  ].join("\n");
  assert.equal(containsTechnicalTurnBlock(source), true);
  assert.equal(parseTechnicalTurnBlock(source).type, "notice");
  assert.equal(parseTechnicalTurnBlock("ordinary assistant response"), null);
});

test("system notices use the shared protocol contract", () => {
  const notice = formatSystemNotice({
    status: "stopped",
    reason: "max_tool_calls_reached",
    message: "Finish now."
  });
  assert.match(notice, /%%LOCAL_AGENT_SYSTEM_NOTICE%%/);
  assert.match(notice, /%%END_LOCAL_AGENT_SYSTEM_NOTICE%%/);
});
