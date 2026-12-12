import assert from "node:assert/strict";
import test from "node:test";
import { containsPrivateKeyBlock, maskSensitiveText, redactSensitiveContent } from "../lib/redaction.js";

const patterns = ["API_KEY", "PASSWORD", "TOKEN", "BEGIN PRIVATE KEY"];

test("redacts complete private key blocks", () => {
  for (const header of ["PRIVATE KEY", "RSA PRIVATE KEY", "EC PRIVATE KEY", "OPENSSH PRIVATE KEY", "ENCRYPTED PRIVATE KEY"]) {
    const source = `before\n-----BEGIN ${header}-----\nVGhpcy1pcy1zZWNyZXQ=\n-----END ${header}-----\nafter`;
    const result = redactSensitiveContent(source, patterns);
    assert.equal(containsPrivateKeyBlock(source), true);
    assert.equal(result.content.includes("VGhpcy1pcy1zZWNyZXQ="), false);
    assert.equal(result.report.privateKeyBlocks, 1);
  }
});

test("detects and redacts truncated RSA and OpenSSH private-key headers", () => {
  for (const source of [
    "prefix\n-----BEGIN RSA PRIVATE KEY\nsecret-body",
    "prefix\n-----BEGIN OPENSSH PRIVATE KEY\nsecret-body"
  ]) {
    const result = redactSensitiveContent(source, []);
    assert.equal(containsPrivateKeyBlock(source), true);
    assert.equal(result.content.includes("secret-body"), false);
    assert.match(result.content, /REDACTED PRIVATE KEY/);
  }
});

test("redacts generic sensitive lines entirely", () => {
  const source = "PASSWORD=correct-horse\napi_key: abc123\nsafe=true";
  const result = redactSensitiveContent(source, patterns);
  assert.equal(result.content.includes("correct-horse"), false);
  assert.equal(result.content.includes("abc123"), false);
  assert.match(result.content, /safe=true/);
  assert.equal(result.report.sensitiveLines, 2);
});

test("masked mode withholds name-sensitive files even without matching values", () => {
  const result = maskSensitiveText({
    content: "SAFE_VALUE=this-must-not-leak",
    path: ".env",
    patterns,
    reason: "name_pattern"
  });
  assert.equal(result.content.includes("this-must-not-leak"), false);
  assert.equal(result.report.withheldNameSensitiveFiles, 1);
});
