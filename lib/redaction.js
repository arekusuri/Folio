const PRIVATE_KEY_BEGIN_SOURCE = String.raw`-----BEGIN\s+(?:[A-Z0-9]+\s+)*PRIVATE\s+KEY(?:\s+BLOCK)?(?:-----)?`;
const PRIVATE_KEY_END_SOURCE = String.raw`-----END\s+(?:[A-Z0-9]+\s+)*PRIVATE\s+KEY(?:\s+BLOCK)?(?:-----)?`;
const PRIVATE_KEY_BLOCK = new RegExp(
  `${PRIVATE_KEY_BEGIN_SOURCE}[\\s\\S]*?${PRIVATE_KEY_END_SOURCE}`,
  "gi"
);
const PRIVATE_KEY_BEGIN = new RegExp(PRIVATE_KEY_BEGIN_SOURCE, "i");

export function containsPrivateKeyBlock(content) {
  return PRIVATE_KEY_BEGIN.test(String(content || ""));
}

export function redactSensitiveContent(content, patterns = []) {
  let source = String(content || "");
  let privateKeyCount = 0;

  source = source.replace(PRIVATE_KEY_BLOCK, () => {
    privateKeyCount += 1;
    return "[REDACTED PRIVATE KEY]";
  });
  source = source.replace(new RegExp(`${PRIVATE_KEY_BEGIN_SOURCE}[\\s\\S]*$`, "i"), () => {
    privateKeyCount += 1;
    return "[REDACTED PRIVATE KEY]";
  });

  const normalizedPatterns = patterns
    .map((pattern) => String(pattern).trim().toUpperCase())
    .filter(Boolean);
  let maskedLineCount = 0;

  source = source.split(/\r?\n/).map((line) => {
    const upper = line.toUpperCase();
    if (!normalizedPatterns.some((pattern) => upper.includes(pattern))) return line;
    maskedLineCount += 1;
    return "[REDACTED SENSITIVE LINE]";
  }).join("\n");

  return {
    content: source,
    report: {
      privateKeyBlocks: privateKeyCount,
      sensitiveLines: maskedLineCount
    }
  };
}

export function maskSensitiveText({ content, path = "", patterns = [], reason = "" }) {
  if (reason === "name_pattern") {
    return {
      content: `[REDACTED SENSITIVE FILE]\npath: ${String(path || "sensitive file")}\ncontent withheld because the filename is configured as sensitive.`,
      report: {
        privateKeyBlocks: 0,
        sensitiveLines: 0,
        withheldNameSensitiveFiles: 1
      }
    };
  }
  const redacted = redactSensitiveContent(content, patterns);
  return {
    content: redacted.content,
    report: {
      ...redacted.report,
      withheldNameSensitiveFiles: 0
    }
  };
}
