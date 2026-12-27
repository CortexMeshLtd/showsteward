/**
 * The page's few DOM helpers. Text from outside only ever goes in as text nodes (`h`'s string children, `text`):
 * nothing here sets innerHTML with anything but the constant icon shapes. Styles that vary (a bar's width, a name's
 * colour) are set through the CSSOM, which the page's style-src (a nonce only) allows.
 */
import { ICONS, isIcon } from "./icons.js";

export type Child = Node | string | number | null | undefined | false | Child[];

export interface Props {
  class?: string | undefined;
  /** Kept across redraws: the focus, the caret and the scroll position follow it (render.ts). */
  key?: string | undefined;
  /** Attributes; null or false leaves one out. */
  attrs?: Record<string, string | number | boolean | null | undefined> | undefined;
  /** CSS custom properties and colours: { "--v": "54%", color: "#8ef6ff" }. */
  style?: Record<string, string | null | undefined> | undefined;
  on?: { [K in keyof HTMLElementEventMap]?: (event: HTMLElementEventMap[K]) => void } | undefined;
}

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Props | string | null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  const given: Props = typeof props === "string" ? { class: props } : (props ?? {});
  if (given.class) element.className = given.class;
  if (given.key) element.dataset.key = given.key;
  for (const [name, value] of Object.entries(given.attrs ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    element.setAttribute(name, value === true ? "" : String(value));
  }
  for (const [name, value] of Object.entries(given.style ?? {})) if (value !== null && value !== undefined) element.style.setProperty(name, value);
  for (const [name, listener] of Object.entries(given.on ?? {})) element.addEventListener(name, listener as EventListener);
  append(element, children);
  return element;
}

export function append(parent: Node, children: Child[]): void {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (Array.isArray(child)) append(parent, child);
    else if (child instanceof Node) parent.appendChild(child);
    else parent.appendChild(document.createTextNode(String(child)));
  }
}

const SVG = "http://www.w3.org/2000/svg";
/** An icon: "sm", "lg" or "xl" for its size, as the mock-ups' `class="sm"`. */
export function icon(name: string, size = ""): SVGSVGElement {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", `i ${size}`.trim());
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = ICONS[isIcon(name) ? name : "info"];
  return svg;
}

/** A button; `primary`, `ghost`, `danger`, `sm`, `icon` as the design system's classes. */
export function button(classes: string, label: Child, onClick: (() => void) | null, extra: Props = {}): HTMLButtonElement {
  return h(
    "button",
    {
      ...extra,
      class: `btn ${classes}`.trim(),
      attrs: { type: "button", disabled: onClick === null, ...extra.attrs },
      on: { ...extra.on, ...(onClick === null ? {} : { click: () => onClick() }) },
    },
    label,
  );
}

/** An avatar: a coloured circle with a letter. */
export function avatar(letter: string, colour: string, size = ""): HTMLDivElement {
  return h("div", { class: `avatar ${size}`.trim(), style: { background: colour }, attrs: { "aria-hidden": "true" } }, letter);
}

/** A colour from outside (a chat name's), only when it is one: "#rrggbb". */
export const safeColour = (value: string | null | undefined): string | null => (typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value) ? value : null);

/** The switch the design system draws, as a real control. */
export function toggle(on: boolean, label: string, onChange: ((on: boolean) => void) | null, key?: string): HTMLButtonElement {
  return h("button", {
    class: `switch${on ? " on" : ""}`,
    key,
    attrs: { type: "button", role: "switch", "aria-checked": on ? "true" : "false", "aria-label": label, title: label, disabled: onChange === null },
    on: onChange === null ? {} : { click: () => onChange(!on) },
  });
}

/** A text box whose value lives in a draft (so a redraw keeps what was typed). */
export function input(options: {
  key: string;
  value: string;
  onInput: (value: string) => void;
  placeholder?: string;
  label?: string;
  type?: string;
  max?: number;
  className?: string;
  onEnter?: () => void;
  multiline?: boolean;
}): HTMLInputElement | HTMLTextAreaElement {
  const attrs = {
    placeholder: options.placeholder,
    "aria-label": options.label ?? options.placeholder,
    maxlength: options.max,
    type: options.multiline ? null : (options.type ?? "text"),
    autocomplete: "off",
    spellcheck: options.type === "search" ? "false" : null,
    inputmode: options.type === "number" ? "numeric" : null,
  };
  const on = {
    input: (event: Event) => options.onInput((event.target as HTMLInputElement).value),
    keydown: (event: KeyboardEvent) => {
      if (event.key === "Enter" && !event.shiftKey && options.onEnter) {
        event.preventDefault();
        options.onEnter();
      }
    },
  };
  const element = options.multiline
    ? h("textarea", { class: `input ${options.className ?? ""}`.trim(), key: options.key, attrs, on })
    : h("input", {
        class: `input ${options.className ?? ""}`.trim(),
        key: options.key,
        attrs: { ...attrs, type: options.type === "number" ? "text" : attrs.type },
        on,
      });
  element.value = options.value;
  return element;
}
