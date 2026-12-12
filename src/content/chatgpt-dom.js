import { SELECTORS } from "./selectors.js";

export function findComposerInput() {
  return findFirstVisible(SELECTORS.composer);
}

export function findComposerContainer() {
  const input = findComposerInput();
  const inputForm = input?.closest(SELECTORS.composerForm) || null;
  const forms = Array.from(document.querySelectorAll(SELECTORS.composerForm));
  return (inputForm && isElementVisible(inputForm) ? inputForm : null)
    || forms.find(isElementVisible)
    || inputForm
    || forms[0]
    || input?.closest(SELECTORS.composerInputContainer)?.parentElement
    || null;
}

export function findFirstVisible(selector) {
  const elements = Array.from(document.querySelectorAll(selector));
  return elements.find(isElementVisible) || elements[0] || null;
}

export function findComposerScopedElement(selector) {
  const form = findComposerContainer();
  return form?.querySelector(selector) || document.querySelector(selector);
}

export function findComposerInsertionPoint() {
  const form = findComposerContainer();
  const addButton = (
    form
      ? Array.from(form.querySelectorAll(SELECTORS.composerAddButton)).find(isElementVisible)
      : null
  ) || findFirstVisible(SELECTORS.composerAddButton);
  if (addButton?.parentElement) return { anchor: addButton, position: "after" };
  return null;
}

export function isElementVisible(element) {
  if (!element?.isConnected || element.closest?.('[aria-hidden="true"], [inert]')) return false;
  const rects = element.getClientRects();
  if (!rects.length) return false;
  const style = getComputedStyle(element);
  return style.display !== "none"
    && style.visibility !== "hidden"
    && style.opacity !== "0"
    && Array.from(rects).some((rect) => rect.width > 0 && rect.height > 0);
}

export function getComposer() {
  return findComposerInput();
}

export function getComposerText() {
  return getComposer()?.innerText || "";
}

export function findComposerSendButton() {
  const form = findComposerContainer();
  return Array.from(document.querySelectorAll(SELECTORS.sendButton)).find((button) => (
    (!form || form.contains(button))
    && isElementVisible(button)
    && !button.disabled
    && button.getAttribute("aria-disabled") !== "true"
  )) || null;
}

export function findSendButtonControl(target) {
  return target?.closest?.(SELECTORS.sendButton) || null;
}

export function findComposerUploadInput() {
  return findComposerScopedElement(SELECTORS.uploadFiles)
    || findComposerScopedElement(SELECTORS.uploadPhotos);
}

export function findVisibleStopButton() {
  return findFirstVisible(SELECTORS.stopButton);
}

export function setComposerText(composer, text) {
  composer.focus();
  const selection = window.getSelection();
  const range = document.createRange();
  range.selectNodeContents(composer);
  selection.removeAllRanges();
  selection.addRange(range);
  document.execCommand("delete", false);
  document.execCommand("insertText", false, text);
  composer.dispatchEvent(new InputEvent("input", {
    bubbles: true,
    inputType: "insertText",
    data: text
  }));
}

export function submitComposerWithButton(button) {
  button.focus({ preventScroll: true });
  button.click();
}

export function dispatchSyntheticClick(button) {
  const rect = button.getBoundingClientRect();
  const options = {
    bubbles: true,
    cancelable: true,
    composed: true,
    view: window,
    clientX: rect.left + rect.width / 2,
    clientY: rect.top + rect.height / 2,
    button: 0
  };
  button.dispatchEvent(new PointerEvent("pointerdown", options));
  button.dispatchEvent(new MouseEvent("mousedown", options));
  button.dispatchEvent(new PointerEvent("pointerup", options));
  button.dispatchEvent(new MouseEvent("mouseup", options));
  button.dispatchEvent(new MouseEvent("click", options));
}

export function submitComposerWithKeyboard(composer) {
  composer.focus();
  for (const type of ["keydown", "keypress", "keyup"]) {
    composer.dispatchEvent(new KeyboardEvent(type, {
      key: "Enter",
      code: "Enter",
      keyCode: 13,
      which: 13,
      bubbles: true,
      cancelable: true
    }));
  }
}

export function createFileFromBase64Attachment(attachment) {
  const binary = atob(attachment?.base64 || "");
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new File(
    [bytes],
    attachment?.name || "folio-file",
    { type: attachment?.type || "application/octet-stream" }
  );
}

export function attachFileToComposerInput(input, file) {
  const transfer = new DataTransfer();
  transfer.items.add(file);
  input.files = transfer.files;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

export function countVisibleAttachmentIndicators(fileName) {
  const expected = String(fileName || "").toLowerCase();
  if (!expected) return 0;
  return Array.from(document.querySelectorAll(SELECTORS.attachmentIndicator))
    .filter(isElementVisible)
    .filter((element) => {
      const values = [
        element.getAttribute("aria-label"),
        element.getAttribute("title"),
        element.getAttribute("data-testid"),
        element.innerText
      ];
      return values.some((value) => String(value || "").toLowerCase().includes(expected));
    }).length;
}

export function isNewChatControl(target) {
  const control = target?.closest?.(SELECTORS.interactiveControl);
  if (!control) return false;
  const label = String(control.getAttribute("aria-label") || "").trim();
  const text = String(control.innerText || control.textContent || "").replace(/\s+/g, " ").trim();
  return label === "New chat" || text === "New chat";
}

export function getChatWorkMode() {
  const buttons = Array.from(document.querySelectorAll(SELECTORS.button))
    .filter(isElementVisible)
    .filter((button) => ["chat", "work"].includes(getElementText(button).toLowerCase()));
  const chatButton = buttons.find((button) => getElementText(button).toLowerCase() === "chat");
  const workButton = buttons.find((button) => getElementText(button).toLowerCase() === "work");
  if (!chatButton || !workButton) return { available: false, mode: null };
  const chatPressed = chatButton.getAttribute("aria-pressed") === "true";
  const workPressed = workButton.getAttribute("aria-pressed") === "true";
  return {
    available: true,
    mode: workPressed && !chatPressed ? "work" : "chat",
    chatButton,
    workButton
  };
}

export function takeAssistantSnapshot() {
  return new Map(getAssistantTurns().map((turn) => [turn, extractAssistantText(turn)]));
}

export function getAssistantTurns() {
  const turns = Array.from(document.querySelectorAll(SELECTORS.assistantTurn));
  const conversationRoot = getCurrentConversationMessageRoot();
  return conversationRoot ? turns.filter((turn) => conversationRoot.contains(turn)) : turns;
}

export function extractAssistantText(turn) {
  const message = turn.matches?.(SELECTORS.assistantMessage)
    ? turn
    : turn.querySelector(SELECTORS.assistantMessage);
  return message?.textContent || message?.innerText || turn.textContent || turn.innerText || "";
}

export function getConversationMessageContainers() {
  const modernAssistantTurns = Array.from(document.querySelectorAll(SELECTORS.assistantTurn));
  const oldTurns = Array.from(document.querySelectorAll(SELECTORS.oldConversationTurn));
  const modernUserTurns = Array.from(document.querySelectorAll(SELECTORS.userRole))
    .map((heading) => heading.parentElement)
    .filter(Boolean);
  return Array.from(new Set([...modernAssistantTurns, ...oldTurns, ...modernUserTurns]));
}

export function getCurrentConversationMessageRoot() {
  const visibleTurns = Array.from(document.querySelectorAll(SELECTORS.modernConversationTurn))
    .filter(isElementVisible);
  if (!visibleTurns.length) return null;

  let root = visibleTurns[0].parentElement;
  while (root && !visibleTurns.every((turn) => root.contains(turn))) {
    root = root.parentElement;
  }
  return root;
}

export function getTechnicalTurnDisplayContainer(turn) {
  return turn.matches(SELECTORS.oldConversationTurn)
    ? turn.closest(SELECTORS.turnContainer) || turn
    : turn;
}

export function findTechnicalActionContainer(displayContainer) {
  let scope = displayContainer;
  for (let level = 0; level < 3 && scope; level += 1) {
    let sibling = scope.nextElementSibling;
    while (sibling) {
      const action = sibling.matches?.(SELECTORS.technicalAction)
        ? sibling
        : sibling.querySelector?.(SELECTORS.technicalAction);
      if (action) {
        let candidate = action.parentElement;
        while (candidate && candidate !== sibling.parentElement) {
          if (candidate.contains(displayContainer)) break;
          const controls = candidate.querySelectorAll(SELECTORS.interactiveButton).length;
          const visibleText = String(candidate.innerText || "").trim();
          if (controls >= 2 && visibleText.length <= 80) return candidate;
          candidate = candidate.parentElement;
        }
      }
      sibling = sibling.nextElementSibling;
    }
    scope = scope.parentElement;
  }
  return null;
}

export function getConversationRole(turn) {
  if (
    turn.matches?.(SELECTORS.assistantTurn)
    || turn.querySelector?.(SELECTORS.assistantRole)
  ) {
    return "ChatGPT";
  }
  if (turn.querySelector?.(SELECTORS.userRole)) return "You";
  return "Folio";
}

function getElementText(element) {
  return String(element.innerText || element.textContent || "").replace(/\s+/g, " ").trim();
}
