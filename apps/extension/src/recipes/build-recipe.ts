import {
  MAX_RECIPE_ATTR_COUNT,
  MAX_RECIPE_ATTR_KEY_LENGTH,
  MAX_RECIPE_LANDMARKS,
  MAX_RECIPE_TEXT_LENGTH,
  type RecipeElement,
  type RecipeGoal,
  type RecipeIdentity,
  type RecipePageState,
  type RecipeSite,
  type RelativeSide,
  type RelativeToPrompt,
} from "@packages/protocol/recipes";

export const INTERACTIVE_SELECTOR = [
  "button",
  '[role="button"]',
  '[role="menuitem"]',
  "a[href]",
  '[role="textbox"][contenteditable="true"]',
  "textarea",
  "input",
].join(", ");

const BANNER_TAG = "tabgate-banner";
const MAX_COMPOSER_DEPTH = 6;
const MAX_LANDMARK_DEPTH = 8;

const STABLE_DATA_ATTRS = new Set([
  "data-action",
  "data-aria-label",
  "data-button-type",
  "data-control",
  "data-icon",
  "data-mat-icon-name",
  "data-role",
  "data-state",
  "data-test-id",
  "data-testid",
  "data-tooltip",
]);

const LANDMARK_TAGS = new Set(["dialog", "footer", "form", "header", "main", "nav", "section"]);
const LANDMARK_CLASSES = ["cdk-overlay-pane", "mat-mdc-dialog-container"];
const UNSTABLE_VALUE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-|^[0-9a-f]{12,}$|^\d{4,}$|^[A-Za-z0-9+/=_-]{24,}$/i;

export interface BuildRecipeContext {
  goal: RecipeGoal;
  overlaySelector?: string | undefined;
  pageState: RecipePageState;
  promptBox?: HTMLElement | undefined;
  site: RecipeSite;
}

const cleanText = (value: string | null | undefined, max = MAX_RECIPE_TEXT_LENGTH): string => {
  const collapsed = (value ?? "").trim().replaceAll(/\s+/g, " ");
  if (collapsed === "") {
    return "";
  }
  return collapsed.slice(0, max);
};

const readAttr = (element: Element, name: string): string => {
  if (typeof element.getAttribute === "function") {
    return element.getAttribute(name) ?? "";
  }
  return "";
};

const isInputLike = (element: Element): boolean => {
  const tag = element.tagName.toLowerCase();
  if (tag === "input" || tag === "textarea") {
    return true;
  }
  return (
    readAttr(element, "role").toLowerCase() === "textbox" ||
    readAttr(element, "contenteditable").toLowerCase() === "true"
  );
};

const isStableDataAttr = (name: string, value: string): boolean => {
  if (name.length > MAX_RECIPE_ATTR_KEY_LENGTH || value === "") {
    return false;
  }
  if (!name.startsWith("data-")) {
    return false;
  }
  const clean = cleanText(value);
  if (clean === "" || UNSTABLE_VALUE.test(clean)) {
    return false;
  }
  return STABLE_DATA_ATTRS.has(name) || (!/\d{3,}/.test(clean) && !/\s{2,}/.test(value));
};

const readDataAttrs = (element: Element): Record<string, string> | undefined => {
  const attrs = element.attributes as ArrayLike<Attr> | undefined;
  if (!attrs) {
    return undefined;
  }
  const found: [string, string][] = [];
  for (const attr of Array.from(attrs)) {
    const name = attr.name.toLowerCase();
    if (!isStableDataAttr(name, attr.value)) {
      continue;
    }
    found.push([name, cleanText(attr.value)]);
  }
  if (found.length === 0) {
    return undefined;
  }
  found.sort(([left], [right]) => {
    const leftPref = STABLE_DATA_ATTRS.has(left) ? 0 : 1;
    const rightPref = STABLE_DATA_ATTRS.has(right) ? 0 : 1;
    return leftPref - rightPref || left.localeCompare(right);
  });
  return Object.fromEntries(found.slice(0, MAX_RECIPE_ATTR_COUNT));
};

const readLandmarks = (element: Element): string[] | undefined => {
  const found: string[] = [];
  let current: Element | null = element.parentElement;
  for (let depth = 0; current && depth < MAX_LANDMARK_DEPTH; depth += 1) {
    const tag = current.tagName.toLowerCase();
    if (tag === "body" || tag === "html") {
      break;
    }
    const role = readAttr(current, "role").toLowerCase();
    const label =
      role !== ""
        ? `role:${role}`
        : (LANDMARK_CLASSES.find((name) => current?.classList.contains(name)) ??
          (LANDMARK_TAGS.has(tag) ? tag : ""));
    if (label !== "" && !found.includes(label)) {
      found.push(label.slice(0, MAX_RECIPE_ATTR_KEY_LENGTH));
      if (found.length >= MAX_RECIPE_LANDMARKS) {
        break;
      }
    }
    current = current.parentElement;
  }
  return found.length > 0 ? found : undefined;
};

const shareComposerContainer = (
  element: Element,
  promptBox: HTMLElement,
  overlaySelector: string | undefined,
): boolean => {
  if (overlaySelector && typeof promptBox.closest === "function") {
    const overlay = promptBox.closest(overlaySelector);
    if (overlay !== null) {
      return overlay.contains(element);
    }
  }
  let container: Element | null = promptBox.parentElement;
  for (let depth = 0; container && depth < MAX_COMPOSER_DEPTH; depth += 1) {
    const tag = container.tagName.toLowerCase();
    if (tag === "body" || tag === "html") {
      break;
    }
    if (typeof container.contains === "function" && container.contains(element)) {
      return true;
    }
    container = container.parentElement;
  }
  return false;
};

const relativeSide = (elementRect: DOMRect, promptRect: DOMRect): RelativeSide => {
  const inside =
    elementRect.left >= promptRect.left &&
    elementRect.right <= promptRect.right &&
    elementRect.top >= promptRect.top &&
    elementRect.bottom <= promptRect.bottom;
  if (inside) {
    return "inside";
  }
  const overlaps =
    elementRect.left < promptRect.right &&
    elementRect.right > promptRect.left &&
    elementRect.top < promptRect.bottom &&
    elementRect.bottom > promptRect.top;
  if (overlaps) {
    return "overlap";
  }
  const dx = elementRect.left + elementRect.width / 2 - (promptRect.left + promptRect.width / 2);
  const dy = elementRect.top + elementRect.height / 2 - (promptRect.top + promptRect.height / 2);
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx < 0 ? "left" : "right";
  }
  return dy < 0 ? "above" : "below";
};

const clampOffset = (value: number): number =>
  Math.max(-10_000, Math.min(10_000, Math.round(value)));

export const measureRelativeToPrompt = (
  element: Element,
  promptBox: HTMLElement | undefined,
  overlaySelector?: string,
): RelativeToPrompt | undefined => {
  if (!promptBox) {
    return undefined;
  }
  const elementRect = element.getBoundingClientRect();
  const promptRect = promptBox.getBoundingClientRect();
  if (
    elementRect.width <= 0 ||
    elementRect.height <= 0 ||
    promptRect.width <= 0 ||
    promptRect.height <= 0
  ) {
    return undefined;
  }
  const dx = elementRect.left + elementRect.width / 2 - (promptRect.left + promptRect.width / 2);
  const dy = elementRect.top + elementRect.height / 2 - (promptRect.top + promptRect.height / 2);
  return {
    containerSame: shareComposerContainer(element, promptBox, overlaySelector),
    dx: clampOffset(dx),
    dy: clampOffset(dy),
    side: relativeSide(elementRect, promptRect),
  };
};

/** Walks up from an icon or label inside a button to the interactive element itself. */
export const findInteractiveTarget = (target: EventTarget | null): HTMLElement | undefined => {
  if (!(target instanceof Object) || !("tagName" in target) || typeof target.tagName !== "string") {
    return undefined;
  }
  const element = target as HTMLElement;
  if (typeof element.closest === "function" && element.closest(BANNER_TAG) !== null) {
    return undefined;
  }
  if (typeof element.closest === "function") {
    const interactive = element.closest<HTMLElement>(INTERACTIVE_SELECTOR);
    if (interactive) {
      return interactive;
    }
  }
  return element;
};

export const isInsideBanner = (element: Element): boolean =>
  element.tagName.toLowerCase() === BANNER_TAG ||
  (typeof element.closest === "function" && element.closest(BANNER_TAG) !== null);

const readShortLabelText = (element: Element): string => {
  // Never store user prompt text from editors or inputs.
  if (isInputLike(element)) {
    return "";
  }
  const raw = element.textContent.trim().replaceAll(/\s+/g, " ");
  if (raw === "" || raw.length > MAX_RECIPE_TEXT_LENGTH) {
    return "";
  }
  return raw;
};

/** Builds a compact, privacy-safe description of an element for future matching. */
export const buildRecipeElement = (
  element: HTMLElement,
  { overlaySelector, promptBox }: Pick<BuildRecipeContext, "overlaySelector" | "promptBox"> = {},
): RecipeElement => {
  const tag = element.tagName.toLowerCase().slice(0, 32);
  const role = cleanText(readAttr(element, "role"), 32).toLowerCase();
  const ariaLabel = cleanText(
    readAttr(element, "aria-label") ||
      (typeof element.ariaLabel === "string" ? element.ariaLabel : ""),
  );
  const title = cleanText(
    readAttr(element, "title") || (typeof element.title === "string" ? element.title : ""),
  );
  const text = readShortLabelText(element);
  const type = cleanText(readAttr(element, "type"), 32).toLowerCase();
  const dataAttrs = readDataAttrs(element);
  const landmarks = readLandmarks(element);
  const inOverlay =
    overlaySelector && typeof element.closest === "function"
      ? element.closest(overlaySelector) !== null
      : undefined;
  const relativeToPrompt = measureRelativeToPrompt(element, promptBox, overlaySelector);

  return {
    ...(ariaLabel !== "" && { ariaLabel }),
    ...(dataAttrs !== undefined && { dataAttrs }),
    ...(inOverlay !== undefined && { inOverlay }),
    ...(landmarks !== undefined && { landmarks }),
    ...(relativeToPrompt !== undefined && { relativeToPrompt }),
    ...(role !== "" && { role }),
    tag,
    ...(text !== "" && { text }),
    ...(title !== "" && { title }),
    ...(type !== "" && { type }),
  };
};

/** Builds a full recipe identity ready to send to the bridge when an effect is confirmed. */
export const buildRecipeIdentity = (
  element: HTMLElement,
  context: BuildRecipeContext,
): RecipeIdentity => ({
  element: buildRecipeElement(element, context),
  goal: context.goal,
  pageState: context.pageState,
  site: context.site,
});
