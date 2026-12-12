# Folio Architecture Review v5

Review target: latest current working tree

This report supersedes the previous reviews. It records which findings have been fixed, verifies the latest behavior, and keeps only issues that are still present in the current code.

## Executive verdict

The latest revision has moved Folio from a fragile feature monolith into a better-structured extension:

- Content modules now cover selectors, the ChatGPT DOM adapter, protocol parsing/formatting/escaping, prompts, geometry, abortable waits, approval UI, engine status, and the file browser.
- The file browser is split into model, rendering, controller, drag/resize interactions, surface lifecycle, and applied geometry persistence modules.
- The source still compiles into `dist/content/chatgpt.js` without an installed third-party bundler.
- Tests increased from 13 to 39 and now cover name-sensitive masked reads, partial settings updates, navigation state, applied geometry persistence, prompt contracts, protocol escaping, abortable waits, approval formatting, and centered workspace-picker routing.
- The previous P0 masked-file leak is fixed by withholding the full body for name-sensitive files.
- The previous settings-clobber bug is fixed with a dedicated settings patch path.
- File-browser tasks are released after use.
- Attachment confirmation now fails closed by default.
- File traversal checks task stop state while walking directories.
- Workspace picker results now validate the exact picker window and post to an explicit opener origin.

No newly confirmed P0 issue remains under static review. Approval challenges now retain the redaction policy used when they were created.

The main engineering risk is now maintainability and verification. `src/content/index.js` is still 1,575 lines, the custom bundler has limited execution-level coverage of its generated artifact, and the filesystem/approval integration has no end-to-end tests.

## Verification performed

Current checks:

```text
npm test
39 tests passed

npm run check
source syntax checks passed
generated content bundle built successfully

node --check dist/content/chatgpt.js
generated bundle syntax passed

git diff --check
no whitespace errors
```

The generated bundle currently contains no remaining `import` or `export` statements.

## Current structure

| Area | Main files | Responsibility | Current assessment |
| --- | --- | --- | --- |
| Extension configuration | `manifest.json`, `package.json`, `scripts/build-content.mjs` | Entry points and content bundling | Dependency-free build is simple; correctness gate needs strengthening |
| Background | `background.js` | Message routing, settings, conversation writes, offscreen lifecycle | Good single-flight and serialization fixes; settings writes are not serialized |
| Content orchestrator | `src/content/index.js` | Agent loop, workspace state, menus, DOM integration, turn hiding | Reduced but still a large feature monolith |
| ChatGPT adapters | `chatgpt-dom.js`, `selectors.js`, `protocol.js`, `prompts.js` | DOM discovery/manipulation, protocol, instruction text | Composer, turn, attachment, and technical-turn DOM behavior now live behind the adapter |
| File-browser feature | `file-browser-*.js`, `geometry.js` | Navigation state, rendering, controller, drag/resize, surface lifecycle, geometry | Well-isolated feature slice with focused tests |
| Offscreen runtime | `offscreen.js` | Files, traversal, sensitivity, approvals, tasks | Security paths improved; needs integration coverage and bounded scans |
| Shared security | `lib/approval-store.js`, `lib/redaction.js` | Challenges and redaction | Mostly sound; approval policy snapshot is missing |
| Tests | `test/*.test.js` | Unit coverage | Useful but too shallow for cross-context behavior |

Current flow:

```mermaid
flowchart LR
  Page[ChatGPT page]
  Content[src/content/index.js]
  Modules[DOM / protocol / UI modules]
  Background[background.js]
  Offscreen[offscreen.js]
  Security[approval-store + redaction]
  Storage[(chrome.storage.local)]
  IDB[(IndexedDB handles)]
  Picker[workspace-picker.js]
  Popup[popup.js]

  Page --> Content
  Modules --> Content
  Content -->|runtime messages| Background
  Background -->|runtime messages| Offscreen
  Offscreen --> Security
  Background --> Storage
  Background --> IDB
  Offscreen --> IDB
  Picker --> IDB
  Picker -->|BroadcastChannel handle| Offscreen
  Picker -->|postMessage result| Content
  Popup -->|full settings| Background
```

## Findings resolved since v2

### Name-only masked-file leak

`maskSensitiveText()` now withholds the complete body when the approval reason is `name_pattern`. The new test confirms that an unmatched value in a filename-sensitive file is not returned.

### Settings clobber

Menu actions now use `FOLIO_UPDATE_SETTINGS`. Background merges the patch with current settings before normalization. The new test verifies that custom limits and sensitive patterns survive a technical-message toggle.

### Attachment success

The old code treated any timeout as success. The current path establishes a baseline count, waits for a new visible attachment indicator, and throws when no confirmation appears.

### Prompt and cancellation lifecycle

- Assistant output parsing and escaping are case-insensitive.
- Wait loops accept an abort signal.
- Task finalization cannot loop after another tool request.
- File-browser task records are released in `finally`.
- Directory scans check whether the current tool task was stopped.

### Workspace picker boundary

- The content listener requires the exact expected popup window as `event.source`.
- The picker posts to an explicit opener origin instead of `"*"`.
- The extension origin is still required.

## Remaining findings

### P1: approval redaction policy can change after the challenge is created

Evidence:

- `readFile()` stores only the text payload and reason in the challenge (`offscreen.js:447-452`).
- It does not store the normalized settings or the matching sensitivity policy.
- `resolveApproval()` obtains current settings (`offscreen.js:522-525`).
- Masked resolution uses `settings.sensitiveContentPatterns` at that later time (`offscreen.js:553-569`).

Reproduction:

1. Sensitive content matches a custom pattern such as `CUSTOM_TOKEN`.
2. Folio creates the approval challenge.
3. Before the user chooses **Send masked**, the pattern is changed to an unrelated value.
4. Resolution uses the new pattern list.
5. The old sensitive line no longer matches, so it can pass through unchanged and still be wrapped in `success_masked`.

I exercised this behavior directly. A challenge reason of `content_pattern:CUSTOM_TOKEN` with current patterns `["OTHER_TOKEN"]` returned `CUSTOM_TOKEN=must-not-leak` unchanged with zero redactions reported.

Recommended fix:

1. Store the normalized sensitivity settings or the exact matching pattern list in the challenge payload.
2. Resolve masked content with the stored policy, never the current policy.
3. If a policy refresh is desired, take a content hash and issue a new challenge when policy or content changes.
4. Fail closed if a content-pattern challenge reports zero redactions.
5. Add a test that changes settings between challenge creation and resolution.

### P1: malformed or truncated private-key headers can miss sensitivity detection

Evidence:

- Complete key blocks are detected by `PRIVATE_KEY_BLOCK` in `lib/redaction.js:1-9`.
- Content detection falls back to configured substrings at `offscreen.js:671-675`.
- Default patterns include `BEGIN PRIVATE KEY`, but not every variant such as `BEGIN RSA PRIVATE KEY` or `BEGIN OPENSSH PRIVATE KEY`.

With only a truncated block:

```text
-----BEGIN RSA PRIVATE KEY-----
```

`containsPrivateKeyBlock()` returns false and the default content patterns produce no match. A `.txt` or embedded configuration file can therefore bypass approval for a malformed or truncated key body.

Recommended fix:

- Treat any private-key begin marker as sensitive, whether or not an end marker exists.
- If no matching end marker exists, fail closed or redact from the begin marker through end of file.
- Share one private-key marker policy between detection and redaction.
- Add tests for truncated RSA, EC, OpenSSH, and PKCS#8 markers.

### P1: `src/content/index.js` is still the main feature module

The file is 1,575 lines. It still owns:

- agent task lifecycle,
- tool approval orchestration,
- composer submission orchestration,
- assistant response waiting and completion policy,
- attachment confirmation and result conversion,
- instruction recording,
- conversation mode and workspace transitions,
- picker bridge,
- menu rendering,
- technical-turn expander orchestration,
- engine-status lifecycle calls.

The extracted modules are useful, but the dependency direction still points back into one large closure. This makes targeted tests difficult and encourages more behavior to accumulate in `index.js`.

Recommended next split:

```text
src/content/
  agent/
    task-runner.js
    instruction-plan.js
  chatgpt/
    adapter.js
    composer.js
    turns.js
    attachments.js
  workspace/
    controller.js
    picker-bridge.js
  ui/
    menu.js
    technical-turns.js
    header.js
  index.js             # mount and dependency wiring only
```

Extract one lifecycle at a time. Start with turn discovery and attachment injection because both are DOM-dependent and currently untested.

### P1: the custom bundler has no generated-artifact execution gate

`scripts/build-content.mjs` removes imports and exports with line-based regular expressions, concatenates modules in a manually maintained order, and writes the result as one IIFE.

The current artifact passes `node --check`, but `npm run check` does not verify the generated bundle. It syntax-checks source modules, runs the build, and exits. This cannot detect:

- duplicate top-level declarations introduced during extraction,
- namespace imports that the transformer does not support,
- imports added with aliases/default exports,
- a module-order dependency becoming invalid.

Current source avoids those cases, so this is not presently broken. It is nevertheless an easy way to ship a syntactically valid-looking build that fails only in Chrome.

Recommended fix, smallest first:

1. Add `node --check dist/content/chatgpt.js` to `npm run check`.
2. Add a small startup smoke test using stubbed Chrome and DOM globals.
3. Reject unsupported import/export syntax explicitly instead of only handling some forms.
4. Consider restoring a pinned standard bundler with a lockfile if module usage becomes more complex.

### P1: offscreen security execution is not tested end to end

The security helpers are tested, but the connection between files, settings, challenges, and resolution is not:

- no mocked `FileSystemDirectoryHandle` test,
- no `read_file` to approval to decision integration test,
- no test proving the approved snapshot still governs after settings or file changes,
- no test for truncated private keys,
- no test for attachment resolution after the source file changes,
- no test for task stop during traversal.

Add an offscreen test harness with in-memory directory/file handles. This should be the next testing priority before another content-script split.

### P2: file scans are interruptible but not fully bounded

Walkers now check the task stop flag. They still do not enforce:

- maximum directories scanned,
- maximum files inspected,
- a wall-clock deadline,
- a maximum aggregate bytes read by grep beyond per-file and result limits.

Each directory is also read completely into an array and sorted before traversal. Very large directories can consume significant memory before the item limit can stop the walk.

Recommended fix:

- Add scan budgets and explicit partial-result status.
- Check the deadline before descending and before reading each file.
- Page or stream very large directory listings.
- Keep the stop check already present.

### P2: search and grep configuration is incomplete

`searchFiles()` and `grepFiles()` hardcode depth 20 at `offscreen.js:306` and `offscreen.js:340`. The `maxResults` parameter passed to `walkFileHandles()` is unused.

The popup also does not expose `maxListDepth`, although defaults and normalization support it.

Use one scan-policy object for list, search, and grep with explicit depth and entry budgets.

### P2: text-file classification remains extension-centric

`isLikelyTextFile()` relies on MIME or a fixed extension set at `offscreen.js:710-715`. Browser MIME is often empty, so common text files can be classified as binary:

- `Makefile`
- `Dockerfile`
- `Gemfile`
- `Procfile`
- `LICENSE`
- `*.graphql`
- `*.proto`
- `*.swift`
- `*.kt`
- `*.diff`

This affects read, search, grep, sensitivity detection, and delivery recommendations.

Add a known-filename table and a bounded text sniff for unknown/empty MIME.

### P2: file metadata can under-report sensitivity

`getFileInfo()` scans content only up to `maxFileSizeKb` (`offscreen.js:402-404`). Larger text files can be shown as `sensitive: false` even when a filename pattern does not catch them.

The attachment dialog still always asks for confirmation, so this is not an automatic disclosure path, but the metadata is misleading and may steer the model toward an unsafe tool.

Return `sensitivity: unknown` or `content_not_inspected` for oversized text rather than a false negative.

### P2: two tabs can retain stale conversation mode or workspace state

The storage listener updates the menu on `conversationStates` changes but does not resync `currentConversationMode` or `currentWorkspaceKey`. A second tab viewing the same conversation can act on stale local values.

Make the conversation store expose a snapshot subscription and re-project the active conversation when its state changes.

Also consider removing volatile query parameters from the canonical conversation identity. The current key includes `url.search`, so model or tracking parameters can split what the user sees as one conversation into multiple state records.

### P2: settings writes are merged but not serialized

`FOLIO_UPDATE_SETTINGS` correctly merges current settings with a patch, but two concurrent updates can still read the same old value and overwrite one another.

Use a settings write queue or repository, as already done for conversation-state writes.

### P2: contracts and defaults are duplicated

Protocol markers now have a shared content module, but message names, tool names, statuses, approval kinds, sensitivity reasons, and persisted state fields remain string literals across contexts.

Content also has a partial settings normalizer with hardcoded fallback values, while `lib/defaults.js` owns the full settings schema.

Create a shared contract/settings schema and import or bundle it into every context. Add JSDoc request/response types.

### P2: dead configuration remains

- `DEFAULT_SETTINGS.enabled` is false, but content normalization always sets `enabled: true` and no runtime code uses it.
- `waitForElement` is created and imported but unused.
- `ensureComposerControl()` removes an obsolete composer control and always returns null.
- README says to run `npm install`, but the package currently has no dependencies.

Remove these paths or make the setting authoritative.

### P2: attachment input lookup is not fully abortable

The upload confirmation wait uses the task signal, which is good. The two initial input searches at `src/content/index.js:450-453` do not pass the signal and can each wait up to 10 seconds after the user stops the task.

Pass the task signal to both searches.

Attachment confirmation also counts matching visible elements anywhere in the document. The baseline comparison is a useful improvement, but a composer-scoped attachment chip check would be more reliable than filename text matching.

### P2: workspace handle lifecycle still needs cleanup

Conversation metadata is pruned, but directory handles in IndexedDB are not garbage-collected. There is also no user-facing clear-all-workspaces action.

Add reference tracking, a cleanup operation, and an explicit reset control.

### P2: attachment transfer is base64-heavy

The approved `File` becomes base64 in offscreen, crosses the service worker, and is decoded in content. A 10 MB file creates multiple large in-memory copies.

Use a `MessagePort` or chunked binary transfer, or lower the attachment ceiling and enforce a projected-memory budget before encoding.

## Recommended order

### 1. Finish approval security

- Snapshot the sensitivity policy in each challenge.
- Fail closed on zero-redaction masked results.
- Detect incomplete private-key markers.
- Add offscreen approval integration tests.

### 2. Protect the release artifact

- Add generated-bundle syntax checking.
- Add a startup smoke test using stubbed browser globals.
- Reject unsupported bundler syntax explicitly.

### 3. Continue behavior-first extraction

- Extract assistant-turn discovery and completion.
- Extract attachment injection and confirmation.
- Extract the task runner.
- Extract workspace and picker state.
- Leave `index.js` as startup and wiring.

### 4. Complete lifecycle and state ownership

- Queue settings writes.
- Resync active conversation state across tabs.
- Add scan budgets.
- Clean orphaned workspace handles.

## Suggested regression tests

```text
approval policy
  - pattern changes between challenge and resolution do not weaken masking
  - content-pattern masked result fails closed at zero redactions
  - incomplete RSA/EC/OpenSSH/PKCS#8 markers require approval

filesystem
  - modified source file does not alter approved attachment bytes
  - modified source file does not alter approved text snapshot
  - stop interrupts list, search, and grep promptly
  - search deadline returns a partial result with an explicit reason

settings
  - concurrent patches preserve both fields
  - full popup save replaces all normalized settings

workspace state
  - mode/workspace changes propagate to another tab
  - query-only URL changes do not split one conversation's state
  - stale or malformed picker messages are ignored

content integration
  - attachment chip confirmation is composer-scoped
  - no chip produces an error result
  - generated bundle boots with stubbed Chrome and DOM globals

lifecycle
  - agent and file-browser tasks are released after success, error, and stop
  - conversation pruning can collect unreferenced workspace handles
```

## Definition of done

- Sensitive decisions use an immutable content and policy snapshot.
- Every private-key marker fails closed, including incomplete blocks.
- `npm run check` validates the generated artifact, not only source modules.
- Offscreen approvals have filesystem integration tests.
- Scans are cancellable and bounded.
- Settings and conversation state each have one serialized owner.
- `index.js` is startup and wiring only.
- Message, tool, approval, and persisted-state contracts have one shared source.
