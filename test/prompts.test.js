import assert from "node:assert/strict";
import test from "node:test";
import {
  FOLIO_BOOTSTRAP_MARKER,
  FOLIO_PROTOCOL_MARKER,
  FOLIO_REMINDER_MARKER
} from "../src/content/contracts.js";
import { buildBootstrapPrompt, buildReminderPrompt } from "../src/content/prompts.js";

test("bootstrap prompt includes protocol version, tools, and current request", () => {
  const prompt = buildBootstrapPrompt("Read the README.");
  assert.match(prompt, new RegExp(FOLIO_BOOTSTRAP_MARKER));
  assert.match(prompt, new RegExp(FOLIO_PROTOCOL_MARKER));
  assert.match(prompt, /6\. attach_file/);
  assert.match(prompt, /depth: optional positive integer/);
  assert.match(prompt, /\[USER REQUEST\]\n\nRead the README\.$/);
});

test("reminder prompt carries the reminder marker and current request", () => {
  const prompt = buildReminderPrompt("List the tests.");
  assert.match(prompt, new RegExp(FOLIO_REMINDER_MARKER));
  assert.match(prompt, new RegExp(FOLIO_PROTOCOL_MARKER));
  assert.match(prompt, /- grep_files:/);
  assert.match(prompt, /\[USER REQUEST\]\n\nList the tests\.$/);
});
