export const SELECTORS = {
  button: "button",
  interactiveControl: "button, a",
  interactiveButton: 'button, [role="button"]',
  // ChatGPT's current ProseMirror composer, with older variants as fallbacks.
  composer: [
    'form[data-chatgpt-composer] [data-composer-input] [contenteditable="true"][role="textbox"]',
    'form[data-chatgpt-composer] [contenteditable="true"][role="textbox"]',
    'div#prompt-textarea[contenteditable="true"]',
    'div#prompt-textarea'
  ].join(", "),
  sendButton: [
    'button[data-testid="send-button"]',
    'form[data-chatgpt-composer] button[aria-label="Send"]',
    'button[aria-label="Send"]'
  ].join(", "),
  stopButton: [
    'button[data-testid="stop-button"]',
    'form[data-chatgpt-composer] button[aria-label="Stop"]',
    'button[aria-label="Stop"]'
  ].join(", "),
  uploadFiles: [
    'input[type="file"][aria-label="Attach files"]',
    'input#upload-files[type="file"]'
  ].join(", "),
  uploadPhotos: [
    'input[data-testid="upload-photos-input"]',
    'input#upload-photos',
    'input[type="file"][aria-label="Attach photos or videos"]',
    'input[type="file"][aria-label="Attach photos"]'
  ].join(", "),
  composerForm: [
    'form[data-chatgpt-composer]',
    'form[data-type="unified-composer"]'
  ].join(", "),
  composerInputContainer: "[data-composer-input]",
  composerAddButton: [
    'button[aria-label="Add files and more"]',
    'button[aria-label^="Add files"]',
    'button[aria-label^="Attach"]'
  ].join(", "),
  assistantTurn: [
    '[data-chatgpt-assistant-response]',
    'section[data-turn="assistant"]'
  ].join(", "),
  assistantMessage: [
    '[data-message-author-role="assistant"]'
  ].join(", "),
  assistantRole: '[data-conversation-role="assistant"]',
  conversationTurn: [
    '[data-content-search-turn-key]',
    '[data-turn-id-container]'
  ].join(", "),
  modernConversationTurn: "[data-content-search-turn-key]",
  oldConversationTurn: 'section[data-turn="assistant"], section[data-turn="user"]',
  turnContainer: "[data-turn-id-container]",
  userRole: 'h4[data-conversation-role="user"]',
  attachmentIndicator: 'button, [role="button"], [data-testid], [aria-label]',
  technicalAction: [
    'button[aria-label="Copy"]',
    'button[aria-label="Copy message"]',
    'button[aria-label="Feedback"]',
    'button[aria-label="Read aloud"]',
    'button[aria-label="Share"]',
    'button[aria-label="More actions"]',
    '[data-testid*="turn-action"]'
  ].join(", ")
};
