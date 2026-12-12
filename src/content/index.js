import { createWorkspaceRuntime } from "../../lib/workspace-runtime.js";
import { saveWorkspaceHandle } from "../../lib/idb.js";
import {
  attachFileToComposerInput,
  countVisibleAttachmentIndicators,
  createFileFromBase64Attachment,
  dispatchSyntheticClick,
  extractAssistantText,
  findComposerUploadInput,
  findComposerContainer,
  findComposerInput,
  findComposerSendButton,
  findSendButtonControl,
  findTechnicalActionContainer,
  findVisibleStopButton,
  getAssistantTurns,
  getChatWorkMode,
  getComposer,
  getComposerText,
  getConversationMessageContainers,
  getConversationRole,
  getTechnicalTurnDisplayContainer,
  isNewChatControl,
  setComposerText,
  submitComposerWithButton,
  submitComposerWithKeyboard,
  takeAssistantSnapshot
} from "./chatgpt-dom.js";
import {
  containsTechnicalTurnBlock,
  formatSystemNotice,
  formatToolResult,
  parseTechnicalTurnBlock,
  parseToolCall
} from "./protocol.js";
import { installFolioStyles } from "./styles.js";
import { createApprovalUi, formatBytes } from "./approval-ui.js";
import { createEngineStatusUi } from "./engine-status.js";
import { createAsyncControl } from "./async-control.js";
import { buildBootstrapPrompt, buildReminderPrompt } from "./prompts.js";
import { createFileBrowserController } from "./file-browser-controller.js";
import { createFileBrowserGeometry } from "./file-browser-geometry.js";
import { createFileBrowserSurfaces } from "./file-browser-surface.js";

(() => {
  "use strict";

  const localWorkspaceRuntime = createWorkspaceRuntime();
  let settingsCache = null;
  let programmaticSend = false;
  let currentTask = null;
  let currentConversationKey = null;
  let currentWorkspaceKey = null;
  let currentConversationMode = "active";
  let pendingNewChatMode = "active";
  let pendingConversationHandoff = false;
  let lastKnownCanonicalUrl = null;
  let composerObserver = null;
  let workspacePickerRequestId = null;
  let pendingNewChatWorkspace = null;
  let extensionContextInvalidated = false;
  let folioMenuAnchor = null;

  const {
    delay,
    waitForComposer,
    waitUntil
  } = createAsyncControl({ getCurrentTask: () => currentTask, createTaskError });
  const engineStatusUi = createEngineStatusUi();
  const approvalUi = createApprovalUi({
    getCurrentTask: () => currentTask,
    createTaskError
  });

  const fileBrowserGeometry = createFileBrowserGeometry({
    load: loadBrowserGeometry,
    save: saveBrowserGeometry
  });

  const fileBrowserController = createFileBrowserController({
    executeTool: executeFolioUiTool,
    applyBrowserPanelGeometry: fileBrowserGeometry.apply,
    saveBrowserPanelGeometry: fileBrowserGeometry.savePanel,
    toggleMenu: toggleFolioMenu,
    closeMenu: closeFolioMenu,
    updateMenu: updateFolioMenu,
    getConversationMode: () => currentConversationMode,
    hasWorkspace: () => Boolean(currentWorkspaceKey || pendingNewChatWorkspace?.workspaceKey),
    getChatWorkMode,
    onToggleActive: toggleChatActivity,
    onUnselectWorkspace: unselectWorkspaceFromBrowser,
    onToggleChatWork: toggleChatWorkMode,
    onMinimize(expander) {
      fileBrowserSurfaces.minimizeExpander(expander);
    },
    async onChooseWorkspace(mode, expander) {
      fileBrowserSurfaces.markWorkspaceSetupRequested(expander);
      if (mode === "reauthorize") await reauthorizeWorkspaceFromComposer();
      else await selectWorkspaceFromComposer();
    }
  });
  const {
    buildFolderBrowser,
    onTechnicalExpanderContentClick,
    openFolderBrowserPath,
    showFileDetails,
    updateToolbarControls,
    showWorkspaceSetup,
    resetBrowserState
  } = fileBrowserController;

  const fileBrowserSurfaces = createFileBrowserSurfaces({
    buildFolderBrowser,
    onTechnicalExpanderContentClick,
    openFolderBrowserPath,
    showWorkspaceSetup,
    applyBrowserPanelGeometry: fileBrowserGeometry.apply,
    resolveWorkspaceStatus: resolveBrowserWorkspaceStatus,
    onOpenTechnicalExpander: (expander) => setTechnicalExpanderOpen(expander, true),
    onCloseTechnicalExpander: (expander) => setTechnicalExpanderOpen(expander, false),
    collapseTechnicalTurn(expander) {
      const turn = expander.__folioTechnicalTurn;
      if (turn) setTechnicalTurnCollapsed(turn, true);
    }
  });

  init().catch((error) => {
    console.error("[Folio] Initialization failed", error);
  });

  async function init() {
    [settingsCache] = await Promise.all([
      getSettings(),
      fileBrowserGeometry.initialize()
    ]);
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      if (changes.settings) {
        settingsCache = normalizeClientSettings(changes.settings.newValue || {});
        if (settingsCache.hideTechnicalMessages) hideFolioTechnicalTurns();
        else showFolioTechnicalTurns();
        updateComposerControl();
      }
      if (changes.browserGeometry) {
        fileBrowserGeometry.update(changes.browserGeometry.newValue);
        fileBrowserGeometry.applyVisiblePanels();
      }
      if (changes.conversationStates) {
        updateFolioMenu();
        if (currentConversationKey) {
          syncConversationMode().catch((error) => {
            console.warn("[Folio] Could not synchronize conversation state from another tab", error);
          });
        }
      }
    });

    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (message?.type === "FOLIO_STOP") {
        stopCurrentTask();
        sendResponse({ ok: true });
        return false;
      }
      if (message?.type === "FOLIO_WORKSPACE_PICKER_RESULT") {
        handleWorkspacePickerResult(message)
          .then(() => sendResponse({ ok: true }))
          .catch((error) => {
            console.error("[Folio] Could not process workspace picker result", error);
            sendResponse({ ok: false, error: String(error?.message || error) });
          });
        return true;
      }
      return false;
    });

    document.addEventListener("click", onDocumentClick, true);
    document.addEventListener("keydown", onDocumentKeydown, true);
    document.addEventListener("keydown", onFileExplorerShortcut, true);
    document.addEventListener("keydown", onTechnicalPanelKeydown, true);
    document.addEventListener("click", onGlobalClickForFolioMenu, false);
    window.addEventListener("resize", repositionOpenFolioMenu, { passive: true });
    window.addEventListener("resize", () => fileBrowserGeometry.clampVisiblePanels(), { passive: true });
    document.addEventListener("scroll", repositionOpenFolioMenu, true);

    installUrlWatcher();
    installComposerObserver();
    installTechnicalTurnHider();
    fileBrowserSurfaces.ensureComposerBrowserButton();
    await syncConversationMode();
    ensureComposerControl();
    console.info("[Folio] Content script initialized", {
      url: location.href,
      composerFound: Boolean(findComposerInput()),
      formFound: Boolean(findComposerContainer())
    });
  }

  async function getSettings() {
    try {
      const response = await sendFolioMessage({ type: "FOLIO_GET_SETTINGS" });
      return normalizeClientSettings(response?.settings || {});
    } catch (error) {
      console.warn("[Folio] Could not load settings", error);
      return normalizeClientSettings({});
    }
  }

  async function loadBrowserGeometry() {
    try {
      const response = await sendFolioMessage({ type: "FOLIO_GET_BROWSER_GEOMETRY" });
      if (response?.ok) return response.geometry;
      const stored = await chrome.storage.local.get("settings");
      return stored.settings?.browserGeometry;
    } catch (error) {
      console.warn("[Folio] Could not load file browser geometry", error);
      return null;
    }
  }

  async function saveBrowserGeometry(geometry) {
    const response = await sendFolioMessage({
      type: "FOLIO_SAVE_BROWSER_GEOMETRY",
      geometry
    });
    if (!response?.ok) {
      throw new Error(response?.error || "Folio could not save the file browser geometry.");
    }
  }

  async function sendFolioMessage(message) {
    const types = {
      FOLIO_GET_WORKSPACE_STATUS: "FOLIO_OFFSCREEN_WORKSPACE_STATUS",
      FOLIO_REFRESH_WORKSPACE_HANDLE: "FOLIO_OFFSCREEN_REFRESH_WORKSPACE_HANDLE",
      FOLIO_EXECUTE_TOOL: "FOLIO_OFFSCREEN_EXECUTE_TOOL",
      FOLIO_RESOLVE_TOOL_APPROVAL: "FOLIO_OFFSCREEN_RESOLVE_APPROVAL"
    };
    const lifecycle = {
      FOLIO_RESET_TASK: "FOLIO_OFFSCREEN_RESET_TASK",
      FOLIO_STOP_TASK: "FOLIO_OFFSCREEN_STOP_TASK",
      FOLIO_RELEASE_TASK: "FOLIO_OFFSCREEN_RELEASE_TASK"
    };
    if (lifecycle[message.type]) {
      await localWorkspaceRuntime.handleMessage({ ...message, type: lifecycle[message.type] });
    }
    if (types[message.type] && message.workspaceKey?.startsWith("site-workspace:")) {
      return localWorkspaceRuntime.handleMessage({
        ...message, type: types[message.type], settings: settingsCache
      });
    }
    return chrome.runtime.sendMessage(message);
  }

  async function resolveBrowserWorkspaceStatus() {
    const conversationKey = await getConversationKey();
    const conversationState = conversationKey ? await getConversationState(conversationKey) : null;
    const workspaceKey = conversationState?.workspaceKey
      || currentWorkspaceKey
      || pendingNewChatWorkspace?.workspaceKey
      || null;
    if (!workspaceKey) return { status: "unselected", conversationKey, workspaceKey: null };

    const workspace = await sendFolioMessage({
      type: "FOLIO_GET_WORKSPACE_STATUS",
      conversationKey,
      workspaceKey
    }).catch((error) => {
      console.warn("[Folio] Could not check workspace for file explorer", error);
      return null;
    });
    if (!workspace?.hasWorkspace) {
      currentWorkspaceKey = null;
      return { status: "missing", conversationKey, workspaceKey };
    }
    if (workspace.permission !== "granted") {
      return { status: "permission", conversationKey, workspaceKey, workspace };
    }
    currentWorkspaceKey = workspaceKey;
    return { status: "ready", conversationKey, workspaceKey, workspace };
  }

  function normalizeClientSettings(raw) {
    return {
      enabled: true,
      maxToolCalls: positiveInt(raw.maxToolCalls, 30),
      reminderUserMessages: positiveInt(raw.reminderUserMessages, 8),
      reminderApproxTokens: positiveInt(raw.reminderApproxTokens, 6000),
      hideTechnicalMessages: raw.hideTechnicalMessages !== false
    };
  }

  function positiveInt(value, fallback) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
  }

  function resetDraftSession({ closeBrowser = false } = {}) {
    pendingNewChatWorkspace = null;
    pendingNewChatMode = "active";
    pendingConversationHandoff = false;
    currentWorkspaceKey = null;
    currentConversationMode = "active";
    updateComposerControl();
    if (closeBrowser) closeFileBrowserSurfaces();
  }

  function onDocumentClick(event) {
    if (isNewChatControl(event.target)) {
      resetDraftSession({ closeBrowser: true });
    }
    if (event.target?.closest?.("#folio-composer-menu, #folio-approval-modal")) return;
    if (programmaticSend || currentTask || currentConversationMode !== "active") return;
    const button = findSendButtonControl(event.target);
    if (!button) return;
    const userText = getComposerText();
    if (!userText.trim()) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    startTask(userText).catch(handleTaskError);
  }

  function onDocumentKeydown(event) {
    if (programmaticSend || currentTask || currentConversationMode !== "active") return;
    if (event.key !== "Enter" || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return;
    const composer = getComposer();
    if (!composer || !composer.contains(event.target)) return;
    const userText = getComposerText();
    if (!userText.trim()) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    startTask(userText).catch(handleTaskError);
  }

  function onFileExplorerShortcut(event) {
    if (
      event.key.toLowerCase() !== "f"
      || !event.ctrlKey
      || event.metaKey
      || event.altKey
      || event.shiftKey
    ) return;

    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();

    const visiblePanel = document.querySelector(
      '#folio-standalone-browser .folio-technical-panel:not([hidden]), '
      + '.folio-technical-expander[data-expanded="true"] .folio-technical-panel:not([hidden])'
    );
    if (visiblePanel) {
      if (!visiblePanel.hasAttribute("tabindex")) visiblePanel.setAttribute("tabindex", "-1");
      visiblePanel.focus();
      return;
    }

    const button = fileBrowserSurfaces.ensureComposerBrowserButton();
    if (button) {
      button.click();
      return;
    }
    fileBrowserSurfaces.openStandaloneBrowser().catch((error) => {
      console.error("[Folio] Could not open file explorer with Ctrl+F", error);
    });
  }

  async function toggleChatWorkMode() {
    const state = getChatWorkMode();
    if (!state.available) return;
    const target = state.mode === "work" ? state.chatButton : state.workButton;
    target.click();
    await waitUntil(
      () => getChatWorkMode().mode !== state.mode,
      3000
    ).catch((error) => {
      console.warn("[Folio] ChatGPT did not switch Chat/Work mode", error);
    });
    updateToolbarControls();
    updateFolioMenu();
  }

  function onTechnicalPanelKeydown(event) {
    if (event.key !== "Escape") return;
    if (fileBrowserSurfaces.isStandaloneVisible()) {
      event.preventDefault();
      event.stopPropagation();
      fileBrowserSurfaces.hideStandaloneBrowser();
      return;
    }
    const expander = document.querySelector('.folio-technical-expander[data-expanded="true"]');
    if (!expander) return;
    event.preventDefault();
    event.stopPropagation();
    fileBrowserSurfaces.minimizeExpander(expander);
  }

  function createTaskError(task, message) {
    const error = new DOMException(message, "AbortError");
    error.taskId = task?.id || null;
    return error;
  }

  function createTaskFailure(task, message) {
    const error = new Error(message);
    error.taskId = task?.id || null;
    return error;
  }

  function assertTaskActive(task = currentTask) {
    if (!task || currentTask !== task || task.stopped || task.controller?.signal.aborted) {
      throw createTaskError(task, "Folio task was stopped.");
    }
  }

  function handleTaskError(error) {
    if (error?.name === "AbortError") {
      engineStatusUi.remove();
      setComposerControlState(currentConversationMode);
      return;
    }
    if (error?.taskId && error.taskId !== currentTask?.id) {
      console.warn("[Folio] Ignoring an error from a completed task", error);
      return;
    }
    console.error("[Folio] Task failed", error);
    currentTask?.controller?.abort();
    currentTask = null;
    engineStatusUi.remove();
    setComposerControlState("error");
  }

  async function startTask(userText) {
    const taskId = crypto.randomUUID();
    const controller = new AbortController();
    const task = {
      id: taskId,
      stopped: false,
      toolCalls: 0,
      protocolTurns: 0,
      finalizationRequested: false,
      controller
    };
    currentTask = task;
    setComposerControlState("running");
    try {
      await sendFolioMessage({ type: "FOLIO_RESET_TASK", taskId });
      const instructionPlan = await buildInstructionPlan(userText);
      const assistantBaseline = takeAssistantSnapshot();
      pendingConversationHandoff = !instructionPlan.key;
      assertTaskActive(task);
      await sendTextToChat(instructionPlan.prompt, controller.signal);
      assertTaskActive(task);
      engineStatusUi.show();
      await recordInstructionPlan(instructionPlan);
      assertTaskActive(task);
      await runLoop(assistantBaseline);
      await syncConversationMode();
    } catch (error) {
      if (!error.taskId) error.taskId = task.id;
      throw error;
    } finally {
      pendingConversationHandoff = false;
      sendFolioMessage({ type: "FOLIO_RELEASE_TASK", taskId }).catch((error) => {
        console.warn("[Folio] Could not release task state", error);
      });
    }
  }

  async function runLoop(assistantBaseline) {
    while (currentTask && !currentTask.stopped) {
      const task = currentTask;
      assertTaskActive(task);
      task.protocolTurns += 1;
      const hardTurnLimit = Math.max(12, settingsCache.maxToolCalls * 3 + 6);
      if (task.protocolTurns > hardTurnLimit) {
        throw createTaskFailure(task, `Folio exceeded its protocol turn safety limit (${hardTurnLimit}).`);
      }
      console.info("[Folio] Waiting for assistant response", { baselineSize: assistantBaseline.size });
      const assistantText = await waitForAssistantCompletion(assistantBaseline, task);
      if (!currentTask || currentTask.stopped) return;

      const call = parseToolCall(assistantText);
      console.info("[Folio] Assistant response received", {
        characters: assistantText.length,
        toolCall: call?.tool || null
      });
      if (!call) {
        currentTask = null;
        engineStatusUi.remove();
        setComposerControlState(currentConversationMode);
        return;
      }

      if (currentTask.toolCalls >= settingsCache.maxToolCalls) {
        if (currentTask.finalizationRequested) {
          throw createTaskFailure(currentTask, "The model requested another tool after Folio's finalization request.");
        }
        currentTask.finalizationRequested = true;
        assistantBaseline = takeAssistantSnapshot();
        await sendTextToChat(formatSystemNotice({
          status: "stopped",
          reason: "max_tool_calls_reached",
          message: `Folio reached the configured tool call limit (${settingsCache.maxToolCalls}). Respond to the user with what you can conclude so far, without calling another tool.`
        }), currentTask.controller.signal);
        continue;
      }

      currentTask.toolCalls += 1;
      let result = await executeToolWithApproval(call);
      console.info("[Folio] Tool call completed", { tool: call.tool, status: result?.status });
      if (!currentTask || currentTask.stopped) return;

      if (result?.status === "attach_ready" && result.attachment) {
        result = await attachFileToChatAndBuildResult(result);
      }

      assistantBaseline = takeAssistantSnapshot();
      console.info("[Folio] Sending tool result", { baselineSize: assistantBaseline.size });
      await sendTextToChat(formatToolResult(result), currentTask.controller.signal);
      console.info("[Folio] Tool result submitted");
    }
  }

  async function executeToolWithApproval(call) {
    const task = currentTask;
    assertTaskActive(task);
    const workspaceContext = await getWorkspaceExecutionContext();
    assertTaskActive(task);
    const conversationState = workspaceContext.conversationKey
      ? await getConversationState(workspaceContext.conversationKey)
      : null;
    assertTaskActive(task);
    const autoApproveSensitiveRead = call.tool === "read_file"
      && conversationState?.allowSensitiveFullReads === true;
    const first = await sendFolioMessage({
      type: "FOLIO_EXECUTE_TOOL",
      taskId: task.id,
      call,
      conversationKey: workspaceContext.conversationKey,
      workspaceKey: workspaceContext.workspaceKey
    });
    assertTaskActive(task);
    if (!first?.ok) return { tool: call.tool, path: call.path || ".", status: "error", message: first?.error || "Tool execution failed." };
    if (!first.approvalRequired) return first.result;
    if (!first.approvalChallengeId) {
      return { tool: call.tool, path: call.path || ".", status: "error", message: "Folio received an invalid approval challenge." };
    }

    let decision = autoApproveSensitiveRead ? "full" : await approvalUi.askToolApproval(first);
    assertTaskActive(task);
    if (first.approvalKind === "sensitive_text" && decision === "always") {
      await saveConversationState(workspaceContext.conversationKey, {
        allowSensitiveFullReads: true
      });
      decision = "full";
      updateFolioMenu();
    }
    const second = await sendFolioMessage({
      type: "FOLIO_RESOLVE_TOOL_APPROVAL",
      taskId: task.id,
      challengeId: first.approvalChallengeId,
      decision,
      conversationKey: workspaceContext.conversationKey,
      workspaceKey: workspaceContext.workspaceKey
    });
    assertTaskActive(task);

    if (!second?.ok) return { tool: call.tool, path: call.path || ".", status: "error", message: second?.error || "Tool execution failed after approval." };
    return second.result;
  }

  async function getWorkspaceExecutionContext() {
    const conversationKey = await getConversationKey();
    const conversationState = conversationKey ? await getConversationState(conversationKey) : null;
    return {
      conversationKey,
      workspaceKey: conversationState?.workspaceKey
        || currentWorkspaceKey
        || pendingNewChatWorkspace?.workspaceKey
        || null
    };
  }

  async function attachFileToChatAndBuildResult(result) {
    try {
      await attachFileToChat(result.attachment);
      return {
        tool: result.tool,
        path: result.path,
        status: "success",
        content: `File attached to ChatGPT as an upload: ${result.attachment.name} (${result.attachment.type || "unknown"}, ${formatBytes(result.attachment.size || 0)}).`
      };
    } catch (error) {
      return { tool: result.tool, path: result.path, status: "error", message: `Could not attach file to ChatGPT: ${error?.message || error}` };
    }
  }

  async function attachFileToChat(attachment) {
    const input = await waitUntil(findComposerUploadInput, 10000, currentTask?.controller?.signal);
    if (!input) throw new Error("ChatGPT file input was not found.");

    const file = createFileFromBase64Attachment(attachment);
    const baselineIndicators = countVisibleAttachmentIndicators(file.name);
    attachFileToComposerInput(input, file);

    await waitUntil(
      () => countVisibleAttachmentIndicators(file.name) > baselineIndicators,
      15000,
      currentTask?.controller?.signal
    ).catch((error) => {
      if (error?.name === "AbortError") throw error;
      throw new Error(`ChatGPT did not confirm that ${file.name} was attached.`);
    });
  }

  async function sendTextToChat(text, signal) {
    const composer = await waitForComposer(20000, signal);
    await waitUntil(() => !findVisibleStopButton(), 60000, signal).catch((error) => {
      if (error?.name === "AbortError") throw error;
    });
    setComposerText(composer, text);
    await waitUntil(() => getComposerText().trim(), 5000, signal);
    const sendButton = await waitForSendButton(10000, signal).catch((error) => {
      if (error?.name === "AbortError") throw error;
      return null;
    });

    programmaticSend = true;
    try {
      console.info("[Folio] Submitting composer content", {
        usedSendButton: Boolean(sendButton),
        textLength: text.length
      });
      if (sendButton) submitComposerWithButton(sendButton);
      else submitComposerWithKeyboard(composer);
      await delay(350, signal);

      if (getComposerText().trim()) {
        if (sendButton) dispatchSyntheticClick(sendButton);
        else submitComposerWithKeyboard(composer);
        await delay(350, signal);
      }
    } finally {
      programmaticSend = false;
    }

    const submitted = await waitUntil(() => (
      !getComposerText().trim() || Boolean(findVisibleStopButton())
    ), 10000, signal).catch((error) => {
      if (error?.name === "AbortError") throw error;
      return false;
    });
    if (!submitted) {
      throw new Error("[Folio] ChatGPT did not accept the composer submission.");
    }
    console.info("[Folio] Composer content submitted", { textLength: text.length });
  }

  function waitForSendButton(timeoutMs, signal) {
    return waitUntil(() => {
      const button = findComposerSendButton();
      if (!button || button.disabled || button.getAttribute("aria-disabled") === "true") return null;
      return button;
    }, timeoutMs, signal);
  }

  async function waitForAssistantCompletion(baseline, task) {
    const signal = task.controller.signal;
    const timeoutMs = 180000;
    const started = Date.now();
    let lastText = "";
    let stableSince = Date.now();
    let sawNewAssistant = false;

    while (Date.now() - started < timeoutMs) {
      if (signal.aborted || currentTask !== task || task.stopped) throw createTaskError(task, "Folio task was stopped.");
      const turns = getAssistantTurns();
      const lastTurn = turns[turns.length - 1];
      if (lastTurn) {
        const text = extractAssistantText(lastTurn).trim();
        const baselineText = baseline.get(lastTurn);
        const isNewOrChanged = !baseline.has(lastTurn) || text !== String(baselineText || "").trim();
        if (!isNewOrChanged) {
          await delay(250, signal);
          continue;
        }

        sawNewAssistant = true;
        if (text !== lastText) { lastText = text; stableSince = Date.now(); }
        const isGenerating = Boolean(findVisibleStopButton());
        const stableEnough = Date.now() - stableSince > 1400;
        if (text && !isGenerating && stableEnough) return text;
      }
      if (signal.aborted || currentTask !== task || task.stopped) throw createTaskError(task, "Folio task was stopped.");
      await delay(sawNewAssistant ? 250 : 400, signal);
    }
    throw createTaskFailure(task, "Timed out waiting for ChatGPT response.");
  }






  async function buildInstructionPlan(userText) {
    const key = await getConversationKey();
    const state = key ? await getConversationState(key) : null;
    const bootstrapped = Boolean(state?.bootstrapped || state?.hasBootstrap);
    const protocolVersion = Number(state?.protocolVersion || 0);

    if (!bootstrapped || protocolVersion !== 2) {
      return { type: "bootstrap", key, prompt: buildBootstrapPrompt(userText), userText };
    }

    const messagesSinceInstruction = positiveInt(state?.userMessagesSinceInstruction, 0);
    const tokensSinceInstruction = positiveInt(state?.approxTokensSinceInstruction, 0);
    if (messagesSinceInstruction >= settingsCache.reminderUserMessages || tokensSinceInstruction >= settingsCache.reminderApproxTokens) {
      return { type: "reminder", key, prompt: buildReminderPrompt(userText), userText };
    }

    return { type: "none", key, prompt: userText, userText };
  }

  async function recordInstructionPlan(plan) {
    const key = plan.key || await waitForConversationKey(12000);
    if (!key) return;

    if (plan.type === "bootstrap" || plan.type === "reminder") {
      await saveConversationState(key, {
        mode: "active",
        ...consumePendingWorkspacePatch(),
        bootstrapped: true,
        hasBootstrap: true,
        bootstrapVersion: 2,
        protocolVersion: 2,
        lastInstructionType: plan.type,
        userMessagesSinceInstruction: 0,
        approxTokensSinceInstruction: 0
      });
      await syncConversationMode();
      return;
    }

    const state = await getConversationState(key);
    await saveConversationState(key, {
      mode: "active",
      ...consumePendingWorkspacePatch(),
      bootstrapped: Boolean(state?.bootstrapped || state?.hasBootstrap),
      bootstrapVersion: state?.bootstrapVersion || 2,
      protocolVersion: state?.protocolVersion || 2,
      userMessagesSinceInstruction: positiveInt(state?.userMessagesSinceInstruction, 0) + 1,
      approxTokensSinceInstruction: positiveInt(state?.approxTokensSinceInstruction, 0) + approxTokenCount(plan.userText)
    });
    await syncConversationMode();
  }

  async function getConversationState(key) {
    if (!key || !isExtensionContextValid()) return null;
    try { return (await sendFolioMessage({ type: "FOLIO_GET_CONVERSATION_STATE", key }))?.state || null; }
    catch (error) { console.warn("[Folio] Could not load conversation state", error); return null; }
  }

  async function saveConversationState(key, patch) {
    if (!key || !isExtensionContextValid()) return null;
    try { return (await sendFolioMessage({ type: "FOLIO_SAVE_CONVERSATION_STATE", key, patch }))?.state || null; }
    catch (error) { console.warn("[Folio] Could not save conversation state", error); return null; }
  }

  function isExtensionContextValid() {
    if (extensionContextInvalidated) return false;
    if (chrome.runtime?.id) return true;
    extensionContextInvalidated = true;
    composerObserver?.disconnect();
    return false;
  }

  function consumePendingWorkspacePatch() {
    if (!pendingNewChatWorkspace?.workspaceKey) return {};
    const workspace = pendingNewChatWorkspace;
    pendingNewChatWorkspace = null;
    return {
      workspaceKey: workspace.workspaceKey,
      workspaceName: workspace.name || "Selected folder",
      workspacePermission: workspace.permission || "granted",
      workspaceUpdatedAt: Date.now()
    };
  }

  function getPendingWorkspacePatch() {
    if (!pendingNewChatWorkspace?.workspaceKey) return {};
    return {
      workspaceKey: pendingNewChatWorkspace.workspaceKey,
      workspaceName: pendingNewChatWorkspace.name || "Selected folder",
      workspacePermission: pendingNewChatWorkspace.permission || "granted",
      workspaceUpdatedAt: Date.now()
    };
  }

  function clearPendingWorkspaceIfSaved(patch) {
    if (patch?.workspaceKey && pendingNewChatWorkspace?.workspaceKey === patch.workspaceKey) {
      pendingNewChatWorkspace = null;
    }
  }

  async function getConversationKey() {
    const canonicalUrl = getCanonicalConversationUrl();
    if (!canonicalUrl) return null;
    return sha256Hex(canonicalUrl);
  }

  function getCanonicalConversationUrl() {
    try {
      const url = new URL(location.href);
      // A blank ChatGPT composer does not yet identify a durable conversation.
      // Every new chat starts Enabled unless the user pauses it.
      if (url.hostname === "chatgpt.com" && !/^\/c\/[^/?#]+/.test(url.pathname)) return null;
      // Hash the full canonical URL without the fragment. Keeping search params
      // makes the scheme reusable for other AI sites later.
      return `${url.origin}${url.pathname}${url.search}`;
    } catch {
      return null;
    }
  }

  async function waitForConversationKey(timeoutMs) {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      const key = await getConversationKey();
      if (key) return key;
      await delay(250);
    }
    return null;
  }

  async function sha256Hex(value) {
    const bytes = new TextEncoder().encode(String(value || ""));
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  function approxTokenCount(text) { return Math.ceil(String(text || "").length / 4); }

  function stopCurrentTask() {
    if (currentTask) {
      currentTask.stopped = true;
      currentTask.controller?.abort();
      sendFolioMessage({ type: "FOLIO_STOP_TASK", taskId: currentTask.id }).catch(() => {});
    }
    approvalUi.cancelPendingApproval();
    findVisibleStopButton()?.click();
    currentTask = null;
    engineStatusUi.remove();
    setComposerControlState(currentConversationMode);
  }

  function installUrlWatcher() {
    const notify = () => setTimeout(syncConversationMode, 50);
    for (const method of ["pushState", "replaceState"]) {
      const original = history[method];
      if (original.__folioPatched) continue;
      const patched = function (...args) {
        const value = original.apply(this, args);
        notify();
        return value;
      };
      patched.__folioPatched = true;
      history[method] = patched;
    }
    window.addEventListener("popstate", notify);
    setInterval(() => {
      const canonical = getCanonicalConversationUrl();
      if (canonical !== lastKnownCanonicalUrl) syncConversationMode();
      ensureComposerControl();
    }, 1000);
  }

  function installComposerObserver() {
    if (composerObserver) return;
    composerObserver = new MutationObserver((records) => {
      const hasRelevantMutation = records.some((record) => (
        record.type === "childList"
        && Array.from(record.addedNodes).concat(Array.from(record.removedNodes))
          .some((node) => node.nodeType === Node.ELEMENT_NODE)
      ));
      if (!hasRelevantMutation) return;

      clearTimeout(installComposerObserver.timer);
      installComposerObserver.timer = setTimeout(() => {
        ensureComposerControl();
        hideFolioTechnicalTurns();
        if (currentTask) placeFolioEngineStatus();
      }, 100);
    });
    composerObserver.observe(document.documentElement, { childList: true, subtree: true });
  }

  async function syncConversationMode() {
    const canonical = getCanonicalConversationUrl();
    const previousCanonical = lastKnownCanonicalUrl;
    const sessionChanged = canonical !== previousCanonical;
    lastKnownCanonicalUrl = canonical;
    const key = await getConversationKey();
    currentConversationKey = key;

    if (!key) {
      if (sessionChanged && previousCanonical) {
        pendingNewChatWorkspace = null;
        pendingNewChatMode = "active";
      }
      currentWorkspaceKey = pendingNewChatWorkspace?.workspaceKey || null;
      currentConversationMode = pendingNewChatMode;
      updateComposerControl();
      if (sessionChanged) closeFileBrowserSurfaces();
      return;
    }

    if (sessionChanged && previousCanonical === null && !pendingConversationHandoff) {
      // Keep the draft folder until ChatGPT assigns its permanent conversation URL.
      pendingNewChatMode = "active";
    }
    let state = await getConversationState(key);
    const pendingWorkspacePatch = getPendingWorkspacePatch();
    if ((!state?.mode && pendingNewChatMode === "active") || pendingWorkspacePatch.workspaceKey) {
      const patch = {
        ...pendingWorkspacePatch
      };
      if (!state?.mode && pendingNewChatMode === "active") {
        patch.mode = "active";
        patch.bootstrapped = false;
        patch.protocolVersion = 2;
      }
      state = await saveConversationState(key, patch);
      clearPendingWorkspaceIfSaved(pendingWorkspacePatch);
    }

    currentConversationMode = state?.mode === "paused" ? "paused" : "active";
    currentWorkspaceKey = state?.workspaceKey || null;
    pendingNewChatMode = "active";
    updateComposerControl();
    if (sessionChanged) closeFileBrowserSurfaces();
  }

  async function setConversationMode(mode) {
    const normalized = mode === "active" ? "active" : "paused";
    const key = await getConversationKey();

    if (!key) {
      pendingNewChatMode = normalized;
      currentConversationMode = normalized;
      updateComposerControl();
      return;
    }

    const state = await getConversationState(key);
    await saveConversationState(key, {
      mode: normalized,
      bootstrapped: Boolean(state?.bootstrapped || state?.hasBootstrap),
      bootstrapVersion: state?.bootstrapVersion,
      protocolVersion: state?.protocolVersion || 2
    });
    currentConversationMode = normalized;
    currentConversationKey = key;
    currentWorkspaceKey = state?.workspaceKey || currentWorkspaceKey;
    updateComposerControl();
  }

  async function toggleChatActivity() {
    const next = currentConversationMode === "active" ? "paused" : "active";
    if (next === "paused" && currentTask) stopCurrentTask();
    await setConversationMode(next);
    updateToolbarControls();
  }

  function ensureComposerControl() {
    document.querySelectorAll("#folio-composer-control").forEach((control) => control.remove());
    fileBrowserSurfaces.ensureComposerBrowserButton();
    updateComposerControl();
    return null;
  }

  function updateComposerPlaceholder() {
    const composer = findComposerInput();
    if (!composer) return;
    const hasWorkspace = Boolean(currentWorkspaceKey || pendingNewChatWorkspace?.workspaceKey);
    const label = !hasWorkspace
      ? "Folio w/ no workspace"
      : currentConversationMode === "active"
        ? "Folio Actived"
        : "Folio Deactived";
    if (composer.getAttribute("aria-label") !== label) composer.setAttribute("aria-label", label);
    if (composer.matches("textarea, input")) {
      if (composer.getAttribute("placeholder") !== label) composer.setAttribute("placeholder", label);
      return;
    }
    composer.setAttribute("data-folio-composer", "");
    const placeholderValue = JSON.stringify(label);
    if (composer.style.getPropertyValue("--folio-placeholder") !== placeholderValue) {
      composer.style.setProperty("--folio-placeholder", placeholderValue);
    }
  }

  function updateComposerControl() {
    const button = document.getElementById("folio-composer-button");
    const label = document.getElementById("folio-composer-label");
    if (button && label) {
      const state = currentTask ? "running" : currentConversationMode;
      button.dataset.folioState = state;
      label.textContent = state === "running" ? "Folio Running" : state === "active" ? "Folio Actived" : state === "error" ? "Folio Error" : "Folio Deactived";
    }
    updateFolioMenu();
  }

  function setComposerControlState(state) {
    if (state === "running" || state === "error") {
      const button = document.getElementById("folio-composer-button");
      const label = document.getElementById("folio-composer-label");
      if (button && label) {
        button.dataset.folioState = state;
        label.textContent = state === "running" ? "Folio Running" : "Folio Error";
      }
      updateFolioMenu();
      return;
    }
    updateComposerControl();
  }

  function toggleFolioMenu(anchor = document.querySelector(".folio-browser-menu-button")) {
    let menu = document.getElementById("folio-composer-menu");
    if (!menu) menu = buildFolioMenu();
    if (!menu.hidden) {
      closeFolioMenu();
      return;
    }
    folioMenuAnchor = anchor?.isConnected ? anchor : document.querySelector(".folio-browser-menu-button");
    if (!folioMenuAnchor) return;
    positionFolioMenu(menu, folioMenuAnchor);
    menu.hidden = false;
    folioMenuAnchor?.setAttribute("aria-expanded", "true");
    updateFolioMenu();
  }

  function closeFolioMenu() {
    const menu = document.getElementById("folio-composer-menu");
    if (menu) menu.hidden = true;
    document.querySelectorAll(".folio-browser-menu-button")
      .forEach((button) => button.setAttribute("aria-expanded", "false"));
    folioMenuAnchor = null;
  }

  function repositionOpenFolioMenu() {
    const menu = document.getElementById("folio-composer-menu");
    if (!menu || menu.hidden) return;
    clearTimeout(repositionOpenFolioMenu.timer);
    repositionOpenFolioMenu.timer = setTimeout(() => {
      const anchor = folioMenuAnchor?.isConnected ? folioMenuAnchor : document.querySelector(".folio-browser-menu-button");
      if (!anchor) {
        closeFolioMenu();
        return;
      }
      folioMenuAnchor = anchor;
      positionFolioMenu(menu, anchor);
    }, 40);
  }

  function onGlobalClickForFolioMenu(event) {
    if (event.target?.closest?.("#folio-composer-menu, .folio-browser-menu-button")) return;
    closeFolioMenu();
  }

  function buildFolioMenu() {
    const menu = document.createElement("div");
    menu.id = "folio-composer-menu";
    menu.hidden = true;
    menu.setAttribute("role", "menu");
    menu.innerHTML = `
      <div class="folio-menu-label">Status</div>
      <div class="folio-menu-muted" id="folio-menu-status">Loading…</div>
      <div class="folio-menu-separator"></div>
      <button type="button" class="folio-menu-item" data-folio-action="toggle-technical"><span data-folio-technical-label>Show technical messages</span><span></span></button>
      <button type="button" class="folio-menu-item" data-folio-action="toggle-sensitive-reads"><span data-folio-sensitive-reads-label>Ask before sensitive reads</span><span class="folio-check" data-check="sensitive-reads"></span></button>
      <button type="button" class="folio-menu-item" data-folio-action="select-folder"><span data-folio-folder-label>Select folder for this chat</span><span></span></button>
      <button type="button" class="folio-menu-item" data-folio-action="reauthorize-folder" hidden><span>Grant folder access</span><span></span></button>
      <button type="button" class="folio-menu-item" data-folio-action="stop"><span>Stop current agent</span><span></span></button>
      <button type="button" class="folio-menu-item" data-folio-action="settings"><span>Open settings</span><span></span></button>`;
    menu.addEventListener("click", async (event) => {
      const item = event.target.closest("[data-folio-action]");
      if (!item) return;
      event.preventDefault();
      event.stopPropagation();
      const action = item.dataset.folioAction;
      try {
        if (action === "stop") {
          stopCurrentTask();
          closeFolioMenu();
          return;
        }
        if (action === "settings") {
          await openFolioSettings();
          closeFolioMenu();
          return;
        }
        if (action === "toggle-technical") {
          await toggleTechnicalMessagesVisibility();
          closeFolioMenu();
          return;
        }
        if (action === "toggle-sensitive-reads") {
          await toggleSensitiveReadsTrust();
          closeFolioMenu();
          return;
        }
        if (action === "select-folder") {
          await selectWorkspaceFromComposer();
          return;
        }
        if (action === "reauthorize-folder") {
          await reauthorizeWorkspaceFromComposer();
          return;
        }
      } catch (error) {
        console.warn("[Folio] Menu action failed", error);
      }
    });
    document.documentElement.appendChild(menu);
    return menu;
  }

  function positionFolioMenu(menu, button = folioMenuAnchor || document.querySelector(".folio-browser-menu-button")) {
    if (!button || !menu) return;

    const margin = 12;
    const gap = 8;
    const rect = button.getBoundingClientRect();
    const viewportWidth = Math.max(document.documentElement.clientWidth || 0, window.innerWidth || 0);
    const viewportHeight = Math.max(document.documentElement.clientHeight || 0, window.innerHeight || 0);
    const maxAllowedWidth = Math.max(160, viewportWidth - margin * 2);

    const wasHidden = menu.hidden;
    const previousVisibility = menu.style.visibility;
    const previousWidth = menu.style.width;
    const previousMaxHeight = menu.style.maxHeight;
    const previousOverflowY = menu.style.overflowY;

    if (wasHidden) menu.hidden = false;
    menu.style.visibility = "hidden";
    menu.style.width = "auto";
    menu.style.maxHeight = "none";
    menu.style.overflowY = "visible";
    menu.style.left = "0px";
    menu.style.top = "0px";

    const measuredWidth = Math.ceil(menu.getBoundingClientRect().width || 230);
    const width = Math.min(maxAllowedWidth, Math.max(230, Math.min(300, measuredWidth)));
    menu.style.width = `${width}px`;

    const naturalHeight = Math.ceil(menu.getBoundingClientRect().height || 0);
    const spaceBelow = Math.max(0, viewportHeight - rect.bottom - gap - margin);
    const spaceAbove = Math.max(0, rect.top - gap - margin);

    let opensUp = false;
    let availableHeight = spaceBelow;
    if (naturalHeight <= spaceBelow) {
      opensUp = false;
      availableHeight = spaceBelow;
    } else if (naturalHeight <= spaceAbove) {
      opensUp = true;
      availableHeight = spaceAbove;
    } else {
      opensUp = spaceAbove > spaceBelow;
      availableHeight = opensUp ? spaceAbove : spaceBelow;
    }

    const left = Math.max(margin, Math.min(viewportWidth - width - margin, rect.right - width));
    const usableHeight = Math.max(0, Math.floor(availableHeight));
    const renderedHeight = Math.min(naturalHeight, usableHeight);
    let top = opensUp ? rect.top - gap - renderedHeight : rect.bottom + gap;
    top = Math.max(margin, Math.min(viewportHeight - renderedHeight - margin, top));

    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
    menu.style.width = `${Math.round(width)}px`;
    menu.style.maxHeight = `${usableHeight}px`;
    menu.style.overflowY = naturalHeight > usableHeight ? "auto" : "visible";
    menu.dataset.side = opensUp ? "top" : "bottom";

    menu.style.visibility = previousVisibility || "";
    if (wasHidden) menu.hidden = true;

    // Keep deterministic layout properties even when the menu was measured while hidden.
    if (!menu.style.width) menu.style.width = previousWidth;
    if (!menu.style.maxHeight) menu.style.maxHeight = previousMaxHeight;
    if (!menu.style.overflowY) menu.style.overflowY = previousOverflowY;
  }

  async function selectWorkspaceFromComposer() {
    const workspaceKey = `site-workspace:${crypto.randomUUID()}`;
    selectWorkspaceFromComposer.pendingWorkspaceKey = workspaceKey;
    await openWorkspacePicker({
      workspaceKey,
      mode: "select",
      openingMessage: "Opening folder picker for this chat…"
    });
  }

  async function unselectWorkspaceFromBrowser(expander) {
    const key = await getConversationKey();
    if (key) {
      await saveConversationState(key, {
        workspaceKey: null,
        workspaceName: null,
        workspacePermission: null,
        workspaceUpdatedAt: Date.now()
      });
    } else {
      pendingNewChatWorkspace = null;
    }
    currentWorkspaceKey = null;
    selectWorkspaceFromComposer.pendingWorkspaceKey = null;
    fileBrowserSurfaces.clearPendingWorkspaceSetup();
    resetBrowserState(expander);
    showWorkspaceSetup(expander, {
      title: "No folder selected",
      description: "Choose a local workspace to browse files directly from Chrome.",
      action: "Choose workspace folder",
      mode: "select"
    });
    updateToolbarControls();
    await updateFolioMenu();
  }

  async function reauthorizeWorkspaceFromComposer() {
    const workspaceKey = currentWorkspaceKey || pendingNewChatWorkspace?.workspaceKey || null;
    if (!workspaceKey) {
      await selectWorkspaceFromComposer();
      return;
    }

    await openWorkspacePicker({
      workspaceKey,
      mode: "reauthorize",
      openingMessage: "Opening folder authorization…"
    });
  }

  async function openWorkspacePicker({ workspaceKey, mode, openingMessage }) {
    const status = document.querySelector("#folio-menu-status");
    try {
      if (status) {
        status.textContent = `Workspace: ${openingMessage}`;
        status.style.whiteSpace = "pre-line";
      }

      workspacePickerRequestId = crypto.randomUUID();
      showWorkspacePickerBackdrop();
      if (mode === "select" || workspaceKey.startsWith("site-workspace:")) {
        // Invoke before any await: the native dialog requires the button's activation.
        const handle = await window.showDirectoryPicker({ mode: "read", id: "folio-workspace" });
        localWorkspaceRuntime.setHandle(workspaceKey, handle);
        await saveWorkspaceHandle(handle, workspaceKey);
        let permission = await handle.queryPermission({ mode: "read" });
        if (permission !== "granted") {
          permission = await handle.requestPermission({ mode: "read" });
        }
        if (permission !== "granted") {
          throw new DOMException("Folder read permission was not granted.", "NotAllowedError");
        }
        await handleWorkspacePickerResult({
          ok: true, requestId: workspacePickerRequestId, workspaceKey,
          name: handle.name, permission
        });
      } else {
        const response = await sendFolioMessage({
          type: "FOLIO_OPEN_WORKSPACE_PICKER", requestId: workspacePickerRequestId,
          workspaceKey, mode, openerOrigin: location.origin
        });
        if (!response?.ok) throw new Error(response?.error || "Could not open folder authorization.");
      }
    } catch (error) {
      if (error?.name === "AbortError") {
        await handleWorkspacePickerResult({ requestId: workspacePickerRequestId, ok: false, cancelled: true });
        return;
      }
      closeWorkspacePickerBackdrop();
      fileBrowserSurfaces.clearPendingWorkspaceSetup();
      workspacePickerRequestId = null;
      console.warn("[Folio] Could not open the secure workspace picker", error);
      if (status) {
        status.textContent = `Workspace: Could not set up folder. ${error?.message || error}`;
        status.style.whiteSpace = "pre-line";
      }
    }
  }

  function showWorkspacePickerBackdrop() {
    installFolioStyles();
    closeWorkspacePickerBackdrop();
    const backdrop = document.createElement("div");
    backdrop.id = "folio-workspace-picker-backdrop";
    backdrop.setAttribute("aria-hidden", "true");
    document.documentElement.appendChild(backdrop);
  }

  function closeWorkspacePickerBackdrop() {
    document.getElementById("folio-workspace-picker-backdrop")?.remove();
  }

  async function handleWorkspacePickerResult(message) {
    if (!isExtensionContextValid()) return;
    if (workspacePickerRequestId && message.requestId && message.requestId !== workspacePickerRequestId) return;

    workspacePickerRequestId = null;
    closeWorkspacePickerBackdrop();

    const status = document.querySelector("#folio-menu-status");
    if (!message.ok) {
      if (message.cancelled) {
        selectWorkspaceFromComposer.pendingWorkspaceKey = null;
        fileBrowserSurfaces.clearPendingWorkspaceSetup();
        updateFolioMenu();
        return;
      }

      console.warn("[Folio] Workspace picker returned an error", message.error);
      fileBrowserSurfaces.clearPendingWorkspaceSetup();
      if (status) {
        status.textContent = `Workspace: Could not connect folder. ${message.error || "Unknown error."}`;
        status.style.whiteSpace = "pre-line";
      }
      return;
    }

    const workspaceKey = message.workspaceKey || selectWorkspaceFromComposer.pendingWorkspaceKey || null;
    const name = message.name || "Selected folder";
    const permission = message.permission || "granted";
    selectWorkspaceFromComposer.pendingWorkspaceKey = null;

    try {
      const key = await getConversationKey();
      if (key) {
        await saveConversationState(key, {
          workspaceKey,
          workspaceName: name,
          workspacePermission: permission,
          workspaceUpdatedAt: Date.now()
        });
        currentConversationKey = key;
      } else {
        pendingNewChatWorkspace = { workspaceKey, name, permission };
      }
      currentWorkspaceKey = workspaceKey;
    } catch (error) {
      console.warn("[Folio] Could not save workspace for this chat", error);
      pendingNewChatWorkspace = { workspaceKey, name, permission };
      currentWorkspaceKey = workspaceKey;
    }

    await fileBrowserSurfaces.completeWorkspaceSetup();
    await updateFolioMenu();
  }

  async function updateFolioMenu() {
    if (!isExtensionContextValid()) return;
    updateComposerPlaceholder();
    const menuState = currentTask ? "running" : currentConversationMode === "active" ? "active" : "paused";
    const menuStateLabel = menuState === "running" ? "Running" : menuState === "active" ? "Active" : "Paused";
    document.querySelectorAll(".folio-browser-menu-button").forEach((button) => {
      button.dataset.folioState = menuState;
      button.setAttribute("aria-label", `Folio menu, ${menuStateLabel}`);
      button.title = `Folio menu · ${menuStateLabel}`;
    });
    updateToolbarControls();
    const menu = document.getElementById("folio-composer-menu");
    if (!menu) return;
    const status = menu.querySelector("#folio-menu-status");
    if (status) {
      const key = await getConversationKey();
      const state = key ? await getConversationState(key) : null;
      const workspaceKey = key ? state?.workspaceKey || null : pendingNewChatWorkspace?.workspaceKey || null;
      if (workspaceKey) currentWorkspaceKey = workspaceKey;
      else if (key) currentWorkspaceKey = null;
      const workspace = workspaceKey
        ? await sendFolioMessage({ type: "FOLIO_GET_WORKSPACE_STATUS", conversationKey: key, workspaceKey }).catch((error) => {
            console.warn("[Folio] Could not read workspace status", error);
            return null;
          })
        : { ok: true, hasWorkspace: false, name: null, permission: "missing" };
      const savedName = key ? state?.workspaceName : pendingNewChatWorkspace?.name;
      const workspaceText = workspace?.hasWorkspace ? workspace.name : savedName || "No workspace selected for this chat";
      const permissionText = workspace?.hasWorkspace ? workspace.permission : workspaceKey ? "missing" : "none";
      const urlText = key ? "Saved for this URL" : "New chat · not saved yet";
      const folderLabel = menu.querySelector("[data-folio-folder-label]");
      if (folderLabel) folderLabel.textContent = workspaceKey ? "Change folder for this chat" : "Select folder for this chat";
      const reauthorizeButton = menu.querySelector('[data-folio-action="reauthorize-folder"]');
      if (reauthorizeButton) {
        reauthorizeButton.hidden = !workspaceKey || permissionText === "granted";
        reauthorizeButton.title = workspaceKey ? `Grant read access to ${workspaceText}` : "";
      }
      const technicalLabel = menu.querySelector("[data-folio-technical-label]");
      if (technicalLabel) technicalLabel.textContent = settingsCache.hideTechnicalMessages ? "Show technical messages" : "Hide technical messages";
      const sensitiveLabel = menu.querySelector("[data-folio-sensitive-reads-label]");
      if (sensitiveLabel) {
        sensitiveLabel.textContent = state?.allowSensitiveFullReads
          ? "Sensitive reads: always allowed"
          : "Ask before sensitive reads";
      }
      const sensitiveCheck = menu.querySelector('[data-check="sensitive-reads"]');
      if (sensitiveCheck) sensitiveCheck.textContent = state?.allowSensitiveFullReads ? "✓" : "";
      status.textContent = `Workspace: ${workspaceText}
Permission: ${permissionText}
Mode: ${currentConversationMode === "active" ? "Active" : "Paused"}
${urlText}`;
      status.style.whiteSpace = "pre-line";
    }
    if (!menu.hidden) positionFolioMenu(menu);
    updateToolbarControls();
  }

  async function openFolioSettings() {
    await sendFolioMessage({ type: "FOLIO_OPEN_POPUP" }).catch(() => null);
  }

  function installTechnicalTurnHider() {
    installFolioStyles();
    hideFolioTechnicalTurns();
  }

  function hideFolioTechnicalTurns() {
    const turns = getConversationMessageContainers();
    const activeExpanders = new Set();
    for (const turn of turns) {
      const text = turn.textContent || turn.innerText || "";
      const isTechnical = containsTechnicalTurnBlock(text);
      if (!isTechnical) continue;

      turn.dataset.folioHiddenTechnical = "true";
      if (settingsCache?.hideTechnicalMessages !== false) {
        const expander = ensureTechnicalTurnExpander(turn);
        if (!expander) {
          setTechnicalTurnCollapsed(turn, true);
          continue;
        }
        activeExpanders.add(expander);
        expander.hidden = false;
        setTechnicalTurnCollapsed(turn, true);
        if (expander.dataset.minimized === "true") {
          fileBrowserSurfaces.ensureComposerBrowserButton();
        }
      } else {
        setTechnicalTurnCollapsed(turn, false);
        if (turn.__folioTechnicalExpander) turn.__folioTechnicalExpander.hidden = true;
      }
    }

    for (const expander of document.querySelectorAll(".folio-technical-expander")) {
      if (!activeExpanders.has(expander) || !expander.__folioTechnicalTurn?.isConnected) {
        fileBrowserSurfaces.releaseMinimizedExpander(expander);
        expander.remove();
      }
    }
    fileBrowserSurfaces.ensureComposerBrowserButton();
  }

  function showFolioTechnicalTurns() {
    for (const turn of document.querySelectorAll('[data-folio-hidden-technical="true"]')) {
      setTechnicalTurnCollapsed(turn, false);
      const expander = turn.__folioTechnicalExpander;
      if (expander) {
        fileBrowserSurfaces.releaseMinimizedExpander(expander);
        expander.hidden = true;
        expander.dataset.expanded = "false";
        expander.querySelector(".folio-technical-toggle")?.setAttribute("aria-expanded", "false");
      }
    }
  }

  function ensureTechnicalTurnExpander(turn) {
    let expander = turn.__folioTechnicalExpander;
    if (expander?.isConnected) {
      updateTechnicalTurnExpanderLabel(expander, turn);
      ensureTechnicalExpanderContent(expander, turn);
      return expander;
    }

    const container = getTechnicalTurnDisplayContainer(turn);
    if (!container?.parentElement) return null;

    expander = document.createElement("div");
    expander.className = "folio-technical-expander";
    expander.dataset.expanded = "false";
    expander.__folioTechnicalTurn = turn;
    expander.innerHTML = `
      <button type="button" class="folio-technical-toggle" aria-expanded="false">
        <span class="folio-technical-toggle-label"></span>
        <span class="folio-technical-toggle-right">
          <span class="folio-technical-meta"></span>
          <span class="folio-technical-chevron" aria-hidden="true"></span>
        </span>
      </button>
      <div class="folio-technical-panel" hidden aria-hidden="true"></div>`;
    updateTechnicalTurnExpanderLabel(expander, turn);
    ensureTechnicalExpanderContent(expander, turn);
    expander.querySelector(".folio-technical-panel").addEventListener("click", (event) => {
      onTechnicalExpanderContentClick(event, expander);
    });
    expander.querySelector(".folio-technical-toggle").addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const expanded = expander.dataset.expanded !== "true";
      setTechnicalExpanderOpen(expander, expanded);
    });

    container.parentElement.insertBefore(expander, container);
    turn.__folioTechnicalExpander = expander;
    return expander;
  }

  function setTechnicalExpanderOpen(expander, expanded) {
    const turn = expander.__folioTechnicalTurn;
    if (!turn) return;
    if (expanded) {
      for (const other of document.querySelectorAll('.folio-technical-expander[data-expanded="true"]')) {
        if (other !== expander) setTechnicalExpanderOpen(other, false);
      }
      fileBrowserSurfaces.releaseMinimizedExpander();
    }
    expander.dataset.expanded = String(expanded);
    expander.dataset.minimized = "false";
    const button = expander.querySelector(".folio-technical-toggle");
    button?.setAttribute("aria-expanded", String(expanded));
    const panel = expander.querySelector(".folio-technical-panel");
    if (panel) {
      panel.hidden = !expanded;
      if (expanded) fileBrowserGeometry.apply(panel);
      panel.setAttribute("aria-hidden", String(!expanded));
    }
    if (!expanded) fileBrowserSurfaces.releaseMinimizedExpander(expander);
    fileBrowserSurfaces.ensureComposerBrowserButton();
    if (expanded) fileBrowserSurfaces.hideStandaloneBrowser();
    setTechnicalTurnCollapsed(turn, true);
  }

  function closeFileBrowserSurfaces() {
    closeFolioMenu();
    fileBrowserSurfaces.closeAll();
    document.querySelectorAll('.folio-technical-expander[data-expanded="true"]').forEach((expander) => {
      setTechnicalExpanderOpen(expander, false);
    });
  }

  function updateTechnicalTurnExpanderLabel(expander, turn) {
    const text = turn.textContent || turn.innerText || "";
    const technical = parseTechnicalTurnBlock(text);
    const isFolderResult = technical?.type === "result"
      && technical.tool === "list_files"
      && technical.status === "success";
    const kind = isFolderResult
      ? "Browse files"
      : technical?.type === "call"
        ? `Tool call${technical.tool ? `: ${technical.tool}` : ""}`
        : technical?.type === "result"
          ? `Tool result${technical.tool ? `: ${technical.tool}` : ""}`
          : "System notice";
    const role = getConversationRole(turn);
    const label = expander.querySelector(".folio-technical-toggle-label");
    if (label) label.textContent = `Folio · ${kind}`;
    const toggle = expander.querySelector(".folio-technical-toggle");
    if (toggle) toggle.setAttribute("aria-label", `Folio ${kind}, ${role}${technical?.path ? `, ${technical.path}` : ""}`);
    const meta = expander.querySelector(".folio-technical-meta");
    if (meta) {
      const path = technical?.path === "." ? "workspace" : technical?.path;
      meta.textContent = [role, path].filter(Boolean).join(" · ");
    }
  }


function ensureTechnicalExpanderContent(expander, turn) {
  const panel = expander.querySelector(".folio-technical-panel");
  if (!panel) return;
  const source = turn.textContent || turn.innerText || "";
  if (expander.__folioTechnicalSource === source) return;
  expander.__folioTechnicalSource = source;
  panel.replaceChildren();
  expander.__folioBrowserState = null;

  const technical = parseTechnicalTurnBlock(source);
  if (technical?.type === "result"
    && technical.tool === "list_files"
    && technical.status === "success"
    && technical.content) {
    buildFolderBrowser(expander, panel, technical);
    return;
  }

  const summary = document.createElement("div");
  summary.className = "folio-technical-metadata";
  const title = technical?.tool || (technical?.type === "notice" ? "Folio notice" : "Folio technical message");
  const details = [
    title,
    technical?.path && `Path: ${technical.path}`,
    technical?.status && `Status: ${technical.status}`,
    technical?.content
  ].filter(Boolean);
  summary.textContent = details.join("\n");
  panel.appendChild(summary);
}

  async function executeFolioUiTool(call) {
    const taskId = `folio-ui-${crypto.randomUUID()}`;
    await sendFolioMessage({ type: "FOLIO_RESET_TASK", taskId });
    try {
      const workspaceContext = await getWorkspaceExecutionContext();
      const response = await sendFolioMessage({
        type: "FOLIO_EXECUTE_TOOL",
        taskId,
        call,
        conversationKey: workspaceContext.conversationKey,
        workspaceKey: workspaceContext.workspaceKey
      });
      if (!response?.ok) throw new Error(response?.error || "Folio could not read this folder.");
      if (response.approvalRequired) throw new Error("This item requires an explicit approval from the main Folio flow.");
      if (!response.result) throw new Error("Folio returned no result.");
      return response.result;
    } finally {
      sendFolioMessage({ type: "FOLIO_RELEASE_TASK", taskId }).catch((error) => {
        console.warn("[Folio] Could not release file-browser task", error);
      });
    }
  }

  function setTechnicalTurnCollapsed(turn, collapsed) {
    const container = getTechnicalTurnDisplayContainer(turn);
    turn.classList.toggle("folio-hidden-technical-turn", collapsed);
    if (container && container !== turn) {
      if (collapsed) container.setAttribute("data-folio-hidden-technical-container", "true");
      else container.removeAttribute("data-folio-hidden-technical-container");
    }
    const actionContainer = findTechnicalActionContainer(container || turn);
    if (actionContainer) {
      if (collapsed) actionContainer.setAttribute("data-folio-hidden-technical-actions", "true");
      else actionContainer.removeAttribute("data-folio-hidden-technical-actions");
    }
  }

  async function toggleTechnicalMessagesVisibility() {
    const next = !(settingsCache?.hideTechnicalMessages !== false);
    settingsCache = { ...(settingsCache || normalizeClientSettings({})), hideTechnicalMessages: next };
    await sendFolioMessage({
      type: "FOLIO_UPDATE_SETTINGS",
      patch: { hideTechnicalMessages: next }
    }).catch((error) => {
      console.warn("[Folio] Could not save technical message visibility setting", error);
    });
    if (next) hideFolioTechnicalTurns();
    else showFolioTechnicalTurns();
    updateFolioMenu();
  }

  async function toggleSensitiveReadsTrust() {
    const key = await getConversationKey();
    if (!key) {
      console.warn("[Folio] Sensitive-read trust requires a saved conversation.");
      return;
    }
    const state = await getConversationState(key);
    await saveConversationState(key, {
      allowSensitiveFullReads: !state?.allowSensitiveFullReads
    });
    await updateFolioMenu();
  }

})();
