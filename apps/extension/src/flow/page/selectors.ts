/** Everything tabgate looks for in the Flow page. Seen in Flow on 2026-12-23. */
export const SELECTORS = {
  addIngredients: 'button[aria-label="Add ingredients to the prompt box"]',
  /** The list of the project's pictures that the button above opens. */
  addToPrompt: "flow-add-menu-popover-content .detail-add-to-prompt-btn",
  aspectRatio: 'button[aria-label^="Aspect ratio"]',
  /** On an opened picture. Seen on 2026-12-28. */
  back: 'button[aria-label="Back button to go to previous page"]',
  asset: "flow-add-menu-asset-item",
  assetKind: "flow-add-menu-side-nav .side-nav-list-item-title",
  assetList: "flow-add-menu-asset-list",
  assetName: ".asset-title",
  assetPreview: "flow-add-menu-popover-content img",
  assetSearch: 'input[aria-label="Search assets"]',
  clearPrompt: 'button[aria-label="Clear prompt"]',
  composerOverlay: '[role="dialog"], .cdk-overlay-pane',
  flowAgent: 'button[aria-label="Flow Agent"]',
  generate: 'button[aria-label="Start generation"]',
  notice: '[role="alert"], [role="status"], [role="alertdialog"], mat-snack-bar-container',
  openPane: ".cdk-overlay-pane",
  promptBox: '[role="textbox"][contenteditable="true"]',
  ratioOption: '[role="menuitemradio"]',
  reference: 'img[alt="Ingredient image"]',
  settingChoice: '[role="radio"]',
  settings: 'button[aria-label="Settings trigger"]',
  /** The settings popover, in both modes. This and the video entries were seen on 2027-01-01. */
  settingsPanel: "flow-prompt-box-settings",
  modeChoice: 'flow-toggles[aria-label="Mode"] [role="radio"]',
  videoTypeChoice: 'flow-toggles[aria-label="Video type"] [role="radio"]',
  videoRatioChoice: 'flow-toggles[aria-label="Aspect ratio"] [role="radio"]',
  modelMenu: "flow-prompt-box-settings button.mat-mdc-menu-trigger",
  modelOption: '[role="menu"] [role="menuitem"]',
  pendingTile: "flow-pending-tile",
  errorTile: "flow-error-tile",
  /** Holds the message of an error tile, beside its icon and its Retry button. */
  errorText: "flow-error-tile span",
  videoThumbnail: "flow-video-tile img",
  /** The video of an opened tile. */
  editorVideo: "flow-scene-editor-canvas video",
  toast: "mat-snack-bar-container",
  /** Icons and buttons, whose names are not part of a message. */
  decoration: "button, mat-icon",
  /** On the home page. Reported on 2026-12-29. */
  tab: '[role="tab"]',
  tile: "flow-grid-tile-container",
  tilePicture: 'img[src*="/asb/"]',
} as const;

export const TEXTS = {
  allAssets: "All",
  arrowIcon: /\barrow_forward\b|\bsend\b|\bnorth_east\b/i,
  backToProjects: /Back to projects$/,
  cost: /Generating will use (\d+) credits?/i,
  failed: /not been charged/i,
  generateButton: /start generation|generate|create|submit|send/i,
  model: "Nano Banana 3",
  noAssets: "No assets found",
  newProject: /New project$/,
  nonGenerateButton:
    /clear|close|remove|delete|cancel|stop|add ingredients|attach|upload|settings|aspect ratio|flow agent|retry|dismiss|back|expand|collapse|microphone|mic|audio|mute/i,
  /** The home page tab with that button. An icon's name may come before the label. */
  projectsTab: /^(?:[a-z0-9_]+\s*)?Projects$/,
  retry: /retry/i,
  /** Where Flow serves the mp4 of a video. */
  videoHost: "flow-content.google",
} as const;
