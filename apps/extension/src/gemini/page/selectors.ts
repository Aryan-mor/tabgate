/**
 * Everything tabgate looks for in the Gemini page. Gemini has two layouts, and an account can have
 * either: one marks its parts with test ids (seen on 2026-12-24), the other names them only by
 * their tags and labels (seen on 2026-12-29).
 */
export const SELECTORS = {
  code: '[data-testid="code-content"], code-block code',
  composer: "input-area-v2, input-container, .input-area, .input-area-container, form",
  /** Shown under an answer once it is complete. */
  copyAnswer: '[data-testid="response-copy-button"], message-actions button[aria-label="Copy"]',
  notice: '[role="alert"], [role="status"], [role="alertdialog"], mat-snack-bar-container',
  promptBox: [
    '[role="textbox"][contenteditable="true"]',
    'rich-textarea [contenteditable="true"]',
    '.ql-editor[contenteditable="true"]',
  ].join(", "),
  query: '[data-test-id="user-query"], user-query',
  response: '[data-test-id="model-response"], model-response',
  send: [
    'button[aria-label="Send message"]',
    'button[aria-label="Send prompt"]',
    'button[aria-label="Send"]',
    'button[aria-label="Submit"]',
    'button[aria-label="Submit message"]',
    "button.send-button",
    "send-button button",
    'button[data-test-id="send-button"]',
    'button[data-testid="send-button"]',
  ].join(", "),
  signIn: '[data-test-id="sign-in-button"]',
  stop: 'button[aria-label="Stop response"], button[aria-label="Stop generating"], button[aria-label="Stop"]',
  tab: '[role="tab"], gem-segmented-button button',
} as const;

export const TEXTS = {
  /** Gemini shows JSON as a tree, and its text only on this tab. */
  codeTab: "Code",
  nonSendButton:
    /feedback|stop|cancel|close|clear|remove|delete|attach|upload|add\s+(?:files?|images?|photos?)|camera|video|mic(?:rophone)?|voice|audio|live|listen|read\s+aloud|copy|edit|retry|regenerate|thumb|like|dislike|share|export|docs|draft|menu|more|setting|tool|research|canvas|model|expand|collapse|new\s+chat|sidebar|history|search|back|dismiss|scroll|jump|info|help|undo|redo/i,
  sendButton: /\bsend(?:\s+(?:message|prompt))?\b|\bsubmit(?:\s+(?:message|prompt))?\b/i,
  sendIcon: /\bsend\b|\barrow_upward\b|\barrow_forward\b|\bnorth_east\b/i,
} as const;
