/* eslint-disable no-undef -- run in the browser, not in Node */
/**
 * What keeps a page from somebody without a mouse, without good eyes or without steady hands, found from the page as it is drawn now with
 * what the browser knows itself: no checker is bundled. Each function runs in the page (access.ts).
 */

/** Everything that can be read from the page itself. `viewers`: what viewers see, whose colours are the streamer's own. */
export function wrongOnThePage(viewers) {
  const out = [];
  const seen = new Set();
  const add = (rule, what, why) => {
    const key = `${rule}|${what}|${why}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ rule, what, why });
  };
  const say = (el) => {
    const cls = typeof el.className === "string" ? el.className.trim().split(/\s+/).slice(0, 3).join(".") : "";
    const text = (el.getAttribute("aria-label") ?? el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
    return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${cls ? `.${cls}` : ""}${text ? ` '${text}'` : ""}`;
  };
  // An open dialog makes the rest of the page inert: only it is looked at.
  const modal = [...document.querySelectorAll("dialog:modal")].at(-1);
  const root = modal ?? document.body;
  const visible = (el) => el.checkVisibility({ visibilityProperty: true }) && el.getClientRects().length > 0;
  const all = [...root.querySelectorAll("*")].filter(visible);
  // ---------- ids and what points at them ----------
  const ids = new Map();
  for (const el of document.querySelectorAll("[id]")) if (!el.closest("svg")) ids.set(el.id, (ids.get(el.id) ?? 0) + 1);
  for (const [id, n] of ids) if (n > 1) add("id", `#${id}`, `${n} elements have this id`);
  for (const attr of ["aria-labelledby", "aria-describedby", "aria-controls", "aria-owns", "aria-activedescendant", "aria-errormessage", "for"]) {
    for (const el of root.querySelectorAll(`[${attr}]`)) {
      // A label names one id, which may hold a space; the others are lists.
      const named = el.getAttribute(attr) ?? "";
      for (const id of (attr === "for" ? [named] : named.split(/\s+/)).filter(Boolean)) {
        if (document.getElementById(id)) continue;
        // What a closed menu or fold would open may not be there until it is open.
        if (attr === "aria-controls" && (el.getAttribute("aria-expanded") === "false" || el.getAttribute("aria-selected") === "false")) continue;
        add("ref", say(el), `${attr} names "${id}", which isn't on the page`);
      }
    }
  }
  // ---------- headings ----------
  const heads = all.filter((el) => el.matches("[role=heading], :is(h1, h2, h3, h4, h5, h6):not([role])") && !el.closest("[aria-hidden=true]"));
  // aria-level is what a screen reader is told, whatever size the heading is drawn in.
  const level = (el) => Number(el.getAttribute("aria-level") ?? (/^H[1-6]$/.test(el.tagName) ? el.tagName[1] : 2));
  const ones = heads.filter((el) => level(el) === 1);
  if (!modal && ones.length !== 1) add("headings", ones.map(say).join(" + ") || "the page", `${ones.length} main headings (h1)`);
  // A menu or a small window over the page starts afresh; and what comes before the main heading (a banner's) may be an h2.
  let before = 1;
  for (const el of heads.filter((h) => !h.closest("[popover], .menu, [role=menu], [role=dialog]:not(:modal)"))) {
    if (level(el) > before + 1) add("headings", say(el), `h${level(el)} comes after h${before}`);
    before = level(el);
  }
  // ---------- the keyboard ----------
  const CONTROL =
    "a[href], button, input, select, textarea, summary, label, [tabindex], [role=button], [role=option], [role=menuitem], [role=menuitemradio], [role=menuitemcheckbox], [role=tab], [role=switch], [role=checkbox], [role=radio], [role=slider], [contenteditable=true], [contenteditable=plaintext-only]";
  const propsOf = (el) => {
    const key = Object.keys(el).find((k) => k.startsWith("__reactProps$"));
    return key ? el[key] : undefined;
  };
  for (const el of all) {
    const props = propsOf(el);
    const presses = props && typeof props.onClick === "function";
    if (presses && !el.closest(CONTROL) && el.tagName !== "DIALOG" && !el.querySelector(CONTROL)) add("keyboard", say(el), "can be clicked and never focused");
    // Only where the hand starts: what is inside a card that is pressed has it from the card.
    const hand = getComputedStyle(el).cursor === "pointer" && (!el.parentElement || getComputedStyle(el.parentElement).cursor !== "pointer");
    if (!presses && hand && !el.closest(CONTROL) && !el.closest(viewers) && !el.querySelector(CONTROL))
      add("keyboard", say(el), "looks pressable (a hand pointer) and can't be focused");
    const tab = el.getAttribute("tabindex");
    if (tab !== null && Number(tab) > 0) add("keyboard", say(el), `tabindex ${tab} takes it out of the page's order`);
    if (el.matches("a:not([href])[role=button]:not([tabindex])")) add("keyboard", say(el), "a button that can't be focused");
    const role = el.getAttribute("role");
    if (role && /^(button|switch|checkbox|slider|link|menuitem|option|tab|radio)$/.test(role) && !el.matches(CONTROL.split(", [role")[0])) {
      const owner = el.closest("[aria-activedescendant], [role=listbox], [role=menu], [role=tablist], [role=radiogroup]");
      if (!owner) add("keyboard", say(el), `role ${role} on something that can't be focused`);
    }
  }
  // A control inside another: a screen reader never reaches the inner one.
  for (const el of all)
    if (el.matches("a[href], button, input, select, textarea, [role=button], [role=switch], [role=checkbox]")) {
      const outer = el.parentElement?.closest("a[href], button, [role=button], [role=option], [role=tab], [role=menuitem], [role=checkbox], [role=switch]");
      // A list's row may have buttons for the mouse, out of the Tab order, when the row's own keys do the same (the layers' Space and L).
      if (outer?.matches("[role=option]") && el.tabIndex < 0) continue;
      if (outer && root.contains(outer)) add("nested", say(el), `inside ${say(outer)}`);
    }
  // Hidden from screen readers, and yet Tab stops there.
  for (const el of root.querySelectorAll("[aria-hidden=true]")) {
    if (!visible(el)) continue;
    const stop = [el, ...el.querySelectorAll("*")].find(
      (x) => x.tabIndex >= 0 && visible(x) && !x.closest("[inert]") && !x.disabled && x.matches("a[href], button, input, select, textarea, [tabindex]"),
    );
    if (stop) add("hidden-focus", say(stop), "Tab stops on it, and screen readers are told it isn't there");
  }
  for (const img of all.filter((el) => el.tagName === "IMG" && !el.hasAttribute("alt")))
    add("image", say(img), "no alt text (write an empty one for decoration)");
  const parse = (v) => {
    let m = /^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)$/.exec(v);
    if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
    m = /^color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.e-]+))?\)$/.exec(v);
    return m ? [Number(m[1]) * 255, Number(m[2]) * 255, Number(m[3]) * 255, m[4] === undefined ? 1 : Number(m[4])] : null;
  };
  const over = (top, under, dim = 1) => {
    const a = top[3] * dim;
    return [0, 1, 2].map((i) => top[i] * a + under[i] * (1 - a)).concat(1);
  };
  const lum = (c) => {
    const f = (v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  };
  const ratio = (a, b) => {
    const [x, y] = [lum(a), lum(b)];
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  };
  const hex = (c) =>
    `#${c
      .slice(0, 3)
      .map((v) => Math.round(v).toString(16).padStart(2, "0"))
      .join("")}`;
  /** What is painted behind (and by) an element, one colour for each shade of a gradient; null: a picture. `dim`: how solid it is itself. */
  const behind = (el) => {
    const chain = [];
    for (let p = el; p; p = p.parentElement) chain.unshift(p);
    let dim = 1;
    let shades = [[0, 0, 0, 1]];
    for (const p of chain) {
      const s = getComputedStyle(p);
      dim *= Number(s.opacity);
      const c = parse(s.backgroundColor);
      if (c && c[3] > 0) shades = shades.map((u) => over(c, u, dim));
      // A gradient of a few pixels is a drawing on it (a select's arrow), not what the words are on.
      if (s.backgroundImage !== "none" && !/^\d+(\.\d+)?px/.test(s.backgroundSize)) {
        if (s.backgroundImage.includes("url(")) return null;
        const stops = [...s.backgroundImage.matchAll(/rgba?\([^)]*\)|color\(srgb [^)]*\)/g)].map((m) => parse(m[0])).filter((x) => x !== null);
        if (stops.length > 0) shades = stops.flatMap((t) => shades.map((u) => over(t, u, dim))).slice(0, 12);
      }
    }
    return { shades, dim };
  };
  const off = (el) => !!el.closest(":disabled, [aria-disabled=true], [inert]") || !!el.control?.matches(":disabled");
  const text = (el, colour, what) => {
    const fg = parse(colour);
    const back = behind(el);
    if (!fg || !back || fg[3] === 0 || back.dim === 0) return;
    const s = getComputedStyle(el);
    const size = parseFloat(s.fontSize);
    const need = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700) ? 3 : 4.5;
    const worst = back.shades.map((b) => ({ b, r: ratio(over(fg, b, back.dim), b) })).sort((x, y) => x.r - y.r)[0];
    if (worst.r < need - 0.005) add("contrast", what, `${worst.r.toFixed(2)}:1, ${hex(over(fg, worst.b, back.dim))} on ${hex(worst.b)}, needs ${need}`);
  };
  for (const el of all) {
    if (el.closest(viewers) || off(el) || el.closest(".sr-only") || el.closest("[data-dragging]")) continue;
    const s = getComputedStyle(el);
    if ([...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) text(el, s.color, say(el));
    if (el.matches("input:not([type=checkbox], [type=radio], [type=range], [type=color]), textarea")) {
      const field = el;
      if (field.value) text(el, s.color, say(el));
      else if (field.placeholder) text(el, getComputedStyle(el, "::placeholder").color, `${say(el)} placeholder`);
    }
    // A button that is only a picture: the picture's colour is what says what it is.
    if (el.matches("button, a[href]") && !el.textContent.trim()) {
      const svg = el.querySelector("svg");
      const back = svg && visible(svg) ? behind(el) : null;
      if (back?.dim === 0) continue; // shown by the pointer or the focus
      const fg = svg ? parse(getComputedStyle(svg).color) : null;
      if (back && fg) {
        const worst = Math.min(...back.shades.map((b) => ratio(over(fg, b, back.dim), b)));
        if (worst < 2.995) add("contrast", say(el), `its picture is ${worst.toFixed(2)}:1, needs 3`);
      }
    }
    // The edge of a field, a box, a switch or a slider: its border or its own fill has to be seen against what is round it.
    if (
      el.matches("input:not([type=color], [type=file], [type=range], [type=hidden]), select, textarea, [role=switch], [role=checkbox]:not(button)") &&
      el.parentElement
    ) {
      const round = behind(el.parentElement);
      const own = behind(el);
      if (!round || !own) continue;
      // Shown only once the pointer or the keyboard comes to its row.
      if (own.dim === 0) continue;
      const b = round.shades[0];
      const fill = own.shades[0];
      // A line under it alone is enough to see a box by.
      const sides = [
        ["borderTopColor", "borderTopWidth"],
        ["borderBottomColor", "borderBottomWidth"],
      ].map(([colour, width]) => {
        const edge = parse(s[colour]);
        return edge && parseFloat(s[width]) > 0 ? ratio(over(edge, fill, own.dim), b) : 0;
      });
      const best = Math.max(ratio(fill, b), ...sides);
      const w = el.getBoundingClientRect().width;
      if (best < 2.995 && w > 2) add("edge", say(el), `its edge is ${best.toFixed(2)}:1 on ${hex(b)}, needs 3`);
    }
  }
  // ---------- size, and what runs off the side ----------
  // Not keyframes on a time line: where each stands says when it is, and the inspector and the arrow keys do the same.
  for (const el of all.filter(
    (x) =>
      !x.matches(".key") &&
      x.matches("button, a[href], input:not([type=hidden]), select, [role=button], [role=switch], [role=tab], [role=checkbox], [role=radio]"),
  )) {
    const r = el.getBoundingClientRect();
    if (r.width >= 23.5 && r.height >= 23.5) continue;
    // A see-through ::before over it grows what a pointer hits (`.hit`); a field out of sight behind its label is not what is pressed.
    const grown = getComputedStyle(el, "::before");
    if (grown.position === "absolute" && Math.max(r.width, parseFloat(grown.width)) >= 23.5 && Math.max(r.height, parseFloat(grown.height)) >= 23.5) continue;
    if (el.closest(".sr-only") || r.width <= 1.5) continue;
    const own = getComputedStyle(el);
    if (own.display === "inline" || own.pointerEvents === "none" || own.opacity === "0") continue;
    const label = el.labels?.[0]?.getBoundingClientRect();
    if (label && label.height >= 23.5 && label.width >= 23.5) continue;
    // Room round it counts (WCAG 2.5.8): a 24 px circle on its middle that touches no other control's.
    const mid = { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    const near = all.some((o) => {
      if (o === el || !o.matches("button, a[href], input, select") || o.contains(el) || el.contains(o)) return false;
      const q = o.getBoundingClientRect();
      const dx = Math.max(q.left - mid.x, 0, mid.x - q.right);
      const dy = Math.max(q.top - mid.y, 0, mid.y - q.bottom);
      return Math.hypot(dx, dy) < 12;
    });
    if (near) add("small", say(el), `${Math.round(r.width)} by ${Math.round(r.height)}, and another control within 12 pixels of its middle`);
  }
  const edge = document.documentElement.clientWidth + 1;
  if (document.documentElement.scrollWidth > edge) add("side", "the page", `scrolls sideways (${document.documentElement.scrollWidth} in ${edge - 1})`);
  for (const el of all) {
    const r = el.getBoundingClientRect();
    if (r.right <= edge + 1 || r.width < 2 || el.closest(".sr-only, .toasts") || el.closest(viewers)) continue;
    let lost = true;
    for (let p = el.parentElement; p; p = p.parentElement) {
      const s = getComputedStyle(p);
      const box = p.getBoundingClientRect();
      if (box.right > edge && p !== document.body && p !== document.documentElement) lost = false; // its parent is said instead
      // It can be scrolled to, or it is cut on purpose with "…".
      if (/auto|scroll/.test(s.overflowX) || (s.overflowX !== "visible" && s.textOverflow === "ellipsis")) lost = false;
      if (!lost) break;
    }
    if (lost) add("side", say(el), `runs ${Math.round(r.right - edge + 1)} pixels past the window's side, where nothing scrolls to it`);
  }
  return out;
}

/** Begins going round with Tab. With `within`, only what is in there: what is round it has been gone through on another page. */
export function startsTabbing(within) {
  // Not a <style>: the page's own rules refuse one, and how a control looks was then read before it had changed.
  const still = new CSSStyleSheet();
  still.replaceSync("*, *::before, *::after { transition: none !important; animation: none !important; scroll-behavior: auto !important }");
  document.adoptedStyleSheets.push(still);
  const one = (el, pseudo) => {
    const s = getComputedStyle(el, pseudo);
    return [
      s.outlineStyle === "none" || s.outlineWidth === "0px" ? "none" : s.outline,
      s.boxShadow,
      s.borderColor,
      s.backgroundColor,
      s.backgroundImage,
      s.color,
      s.textDecorationLine,
      s.opacity,
      s.display,
    ].join(";");
  };
  // A question over the page has the keyboard to itself.
  const root = within ? ([...document.querySelectorAll("dialog:modal")].at(-1) ?? document.querySelector(within)) : null;
  if (within && !root) throw new Error(`The page has no ${within}`);
  window.__tab = {
    root,
    seen: new Map(),
    out: [],
    still,
    from: document.activeElement,
    last: null,
    parts: 0,
    // The control, what is beside it (the drawn part of a box out of sight) and what is round it: any of them may show the focus.
    look: (el) => {
      const near = new Set([el, ...(el.parentElement?.children ?? [])].slice(0, 12));
      for (let p = el.parentElement, n = 0; p && n < 4; p = p.parentElement, n++) near.add(p);
      return [...near].map((x) => `${one(x)}|${one(x, "::before")}|${one(x, "::after")}`).join("\n");
    },
    say: (el) => {
      const cls = typeof el.className === "string" ? el.className.trim().split(/\s+/).slice(0, 3).join(".") : "";
      const text = (el.getAttribute("aria-label") ?? el.labels?.[0]?.textContent ?? el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
      return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${cls ? `.${cls}` : ""}${text ? ` '${text}'` : ""}`;
    },
  };
  document.activeElement?.blur();
  if (!root) return;
  // The next Tab goes to the first that is in it.
  const had = root.getAttribute("tabindex");
  root.setAttribute("tabindex", "-1");
  root.focus({ preventScroll: true });
  if (had === null) root.addEventListener("blur", () => root.removeAttribute("tabindex"), { once: true });
}
/** After each Tab: whether that was all. */
export function tabbed() {
  const t = window.__tab;
  const el = document.activeElement;
  if (t.root && !t.root.contains(el)) return true;
  if (!el || el === document.body) {
    // Past the last one: the next Tab starts again at the first.
    const over = t.last === null && t.seen.size > 0;
    t.last = null;
    return over;
  }
  // A date or a time has a stop for each of its parts, and one for its calendar.
  if (el === t.last && el.matches("input:is([type=date], [type=time], [type=datetime-local], [type=month], [type=week])") && t.parts++ < 8) return false;
  if (el === t.last) {
    t.out.push({ rule: "trap", what: t.say(el), why: "Tab doesn't leave it" });
    return true;
  }
  t.last = el;
  t.parts = 0;
  if (t.seen.has(el)) return true;
  t.seen.set(el, t.seen.size);
  if (el.matches("iframe")) return false;
  const on = t.look(el);
  el.blur();
  const off = t.look(el);
  el.focus({ preventScroll: true });
  if (on === off) t.out.push({ rule: "focus", what: t.say(el), why: "looks the same with the focus as without" });
  return document.activeElement !== el;
}
/** What was wrong, with the page as it was before. */
export function stopsTabbing() {
  const t = window.__tab;
  const root = [...document.querySelectorAll("dialog:modal")].at(-1) ?? t.root ?? document.body;
  const groups = new Set([...t.seen.keys()].filter((el) => el.matches("input[type=radio]")).map((el) => el.name));
  for (const el of root.querySelectorAll("a[href], button, input, select, textarea, [tabindex]")) {
    if (t.seen.has(el) || el.tabIndex < 0 || el.matches(":disabled") || el.closest("[inert]") || !el.checkVisibility({ visibilityProperty: true })) continue;
    if (el.matches("input[type=radio]") && groups.has(el.name)) continue;
    t.out.push({ rule: "reach", what: t.say(el), why: "Tab never comes to it" });
  }
  document.adoptedStyleSheets = document.adoptedStyleSheets.filter((one) => one !== t.still);
  if (t.from instanceof HTMLElement && t.from !== document.body) t.from.focus({ preventScroll: true });
  else document.activeElement?.blur();
  delete window.__tab;
  return t.out;
}

/**
 * What moves for longer than a blink, or would once it comes, goes or is pointed at: a movement may be over by the time it is
 * looked for, so what each thing is given is read too.
 */
export function stillMoving() {
  const say = (el, what) => `${el?.tagName.toLowerCase() ?? "?"}.${String(el?.getAttribute("class") ?? "")} ${what}`;
  const times = (list) => list.split(", ").map((time) => parseFloat(time) * (time.endsWith("ms") ? 1 : 1000));
  const found = document
    .getAnimations()
    .filter((a) => a.playState === "running" && Number(a.effect?.getComputedTiming().endTime ?? 0) > 100)
    .map((a) => say(a.effect?.target, a.animationName ?? "a script's"));
  for (const el of document.body.querySelectorAll("*")) {
    if (!el.checkVisibility()) continue;
    for (const part of [undefined, "::before", "::after"]) {
      const style = getComputedStyle(el, part);
      if (part && style.content === "none") continue;
      if (style.animationName !== "none" && Math.max(...times(style.animationDuration)) > 100) found.push(say(el, `${part ?? ""} ${style.animationName}`));
      if (style.transitionProperty !== "none" && Math.max(...times(style.transitionDuration)) > 100) found.push(say(el, `${part ?? ""} goes over`));
    }
  }
  return [...new Set(found)].slice(0, 20);
}
