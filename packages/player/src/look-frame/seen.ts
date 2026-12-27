/**
 * Whether anybody would see the words of the alert a look is drawing (decision 72): a look may hide them in one kind of
 * alert only, by mistake or not, and then the built-in card has to say them. It looks for the ways of being out of sight
 * that a browser can tell cheaply and surely: not displayed, hidden, see-through, no size, out of the frame, or cut away by
 * what is round them. Where it can't be sure, they count as seen: a look that works is never taken away for this.
 *
 * What something else covers, or says that isn't so, no program can judge. That is what the import screen is for.
 */
import { LOOK_LIMITS } from "@showsteward/protocol/widget-look-rules";
import { cutOff, painted } from "./cut-off.js";

/** A place in the look where a value goes. */
export interface Word {
  readonly name: string;
  readonly node: Text;
}

interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}
/** Who it is for and what they did. Where a look has any of these, one of them has to be seen. */
const FIRST: ReadonlySet<string> = new Set(["title", "user", "main"]);
/** Fainter than this, or smaller, is out of sight. */
const FAINTEST = 0.1;
const SMALLEST_PX = 6;
/** Of a line of words: this much across, or this share of a short one, and half its height. */
const ACROSS = { px: 24, share: 0.3 } as const;

const within = (a: Box, b: Box): Box => ({
  left: Math.max(a.left, b.left),
  top: Math.max(a.top, b.top),
  right: Math.min(a.right, b.right),
  bottom: Math.min(a.bottom, b.bottom),
});
/** See-through, or as good as: "rgba(0, 0, 0, 0.01)" and "color(srgb 0 0 0 / 0.01)", which is all a browser writes. */
const clear = (colour: string): boolean => {
  const [, alpha] = /^rgba\((?:[^,]+,){3}\s*([0-9.e-]+)\)$/.exec(colour) ?? /\/\s*([0-9.e-]+)\s*\)$/.exec(colour) ?? [];
  return colour === "transparent" || (alpha !== undefined && Number(alpha) < FAINTEST);
};

/** What a simple clip-path leaves of a box; the whole of it for any other. */
function clipped(path: string, box: Box): Box {
  const [, shape, inside] = /^(inset|circle|polygon)\((.*)\)/.exec(path) ?? [];
  if (shape === undefined || inside === undefined) return box;
  const [width, height] = [box.right - box.left, box.bottom - box.top];
  const px = (value: string | undefined, whole: number): number => {
    const [, number, unit] = /^(-?[0-9.]+(?:e-?[0-9]+)?)(px|%)?$/.exec(value ?? "") ?? [];
    return number === undefined ? NaN : unit === "%" ? (Number(number) / 100) * whole : Number(number);
  };
  if (shape === "circle") return px(inside.split(" ")[0], width) < 1 ? { ...box, right: box.left } : box;
  if (shape === "inset") {
    const sides = inside.split(" round ")[0]!.trim().split(/\s+/);
    const top = px(sides[0], height);
    const right = px(sides[1] ?? sides[0], width);
    const bottom = px(sides[2] ?? sides[0], height);
    const left = px(sides[3] ?? sides[1] ?? sides[0], width);
    const now = { left: box.left + left, top: box.top + top, right: box.right - right, bottom: box.bottom - bottom };
    return Object.values(now).some(Number.isNaN) ? box : within(box, now);
  }
  const points = inside.split(",").map((point) => point.trim().split(/\s+/));
  const xs = points.map((p) => px(p[0], width));
  const ys = points.map((p) => px(p[1], height));
  if ([...xs, ...ys].some(Number.isNaN)) return box;
  return within(box, {
    left: box.left + Math.min(...xs),
    top: box.top + Math.min(...ys),
    right: box.left + Math.max(...xs),
    bottom: box.top + Math.max(...ys),
  });
}

/** What is left to see of these words, once everything round them has had its cut. Null: nothing, whatever their place. */
function roomFor(node: Text, win: Window): Box | null {
  const first = node.parentElement;
  if (!first) return null;
  const style = win.getComputedStyle(first);
  const svg = first.namespaceURI === "http://www.w3.org/2000/svg";
  if (style.visibility !== "visible") return null;
  if ((style.getPropertyValue("-webkit-text-security") || "none") !== "none") return null;
  const stroked = parseFloat(style.getPropertyValue("-webkit-text-stroke-width")) > 0;
  if (svg) {
    if ((style.fill === "none" || clear(style.fill) || Number(style.fillOpacity) < FAINTEST) && style.stroke === "none") return null;
  } else if (clear(style.getPropertyValue("-webkit-text-fill-color") || style.color) && style.textShadow === "none" && !stroked) {
    // See-through words with the background showing in their shape are a way to colour them.
    let at: Element | null = first;
    while (at && !/text/.test(win.getComputedStyle(at).getPropertyValue("-webkit-background-clip"))) at = at.parentElement;
    if (!at) return null;
  }

  let room: Box = { left: 0, top: 0, right: win.innerWidth, bottom: win.innerHeight };
  let opacity = 1;
  /** Which of the elements round it can cut it: one that is placed by an element further out isn't cut by those between. */
  let placed = "static";
  const root = node.ownerDocument.documentElement;
  for (let at: Element | null = first; at; at = at.parentElement) {
    const s = at === first ? style : win.getComputedStyle(at);
    if (s.display === "none" || (at !== first && s.getPropertyValue("content-visibility") === "hidden")) return null;
    opacity *= Number(s.opacity) * Number(/\bopacity\(([0-9.]+)\)/.exec(s.filter)?.[1] ?? 1);
    if (opacity < FAINTEST) return null;
    if (s.clipPath !== "none") room = within(room, clipped(s.clipPath, at.getBoundingClientRect()));
    const old = /^rect\(([0-9.]+)px,? ([0-9.]+)px,? ([0-9.]+)px,? ([0-9.]+)px\)$/.exec(s.getPropertyValue("clip"));
    if (old && (s.position === "absolute" || s.position === "fixed") && (Number(old[3]) - Number(old[1]) < 1 || Number(old[2]) - Number(old[4]) < 1))
      return null;
    if (at === root) break; // its overflow is the window's
    const holds = s.transform !== "none" || s.filter !== "none" || s.perspective !== "none" || !/^(?:none|)$/.test(s.contain);
    const cuts =
      at === first || placed === "static" || placed === "relative" || placed === "sticky" || holds || (placed === "absolute" && s.position !== "static");
    if (!cuts) continue;
    // An element's own words are cut by it wherever it is placed; from here on it is its own place that counts.
    if (s.display !== "inline" && (s.overflowX !== "visible" || s.overflowY !== "visible")) {
      const box = at.getBoundingClientRect();
      room = within(room, {
        left: s.overflowX === "visible" ? -Infinity : box.left,
        right: s.overflowX === "visible" ? Infinity : box.right,
        top: s.overflowY === "visible" ? -Infinity : box.top,
        bottom: s.overflowY === "visible" ? Infinity : box.bottom,
      });
    }
    placed = s.position;
  }
  return room;
}

function wordSeen(node: Text, win: Window): boolean {
  const range = node.ownerDocument.createRange();
  range.selectNodeContents(node);
  const lines = [...range.getClientRects()].filter((line) => line.height >= SMALLEST_PX && line.width >= 1);
  if (lines.length === 0) return false;
  const room = roomFor(node, win);
  if (!room) return false;
  return lines.some((line) => {
    const left = within(line, room);
    return left.right - left.left >= Math.min(ACROSS.px, line.width * ACROSS.share) && left.bottom - left.top >= line.height / 2;
  });
}

/** Whether the words can be seen as things stand. A look that says none of them only has to show something. */
export function alertSeen(body: HTMLElement, win: Window, words: readonly Word[]): boolean {
  // Its size comes with the next picture of the page round it. Until then everything is outside.
  if (win.innerWidth === 0 || win.innerHeight === 0) return true;
  const said = words.filter(({ node }) => node.data.trim() !== "" && node.isConnected);
  const first = said.filter(({ name }) => FIRST.has(name));
  if (said.length > 0) return (first.length > 0 ? first : said).some(({ node }) => wordSeen(node, win));
  if (!cutOff(body, win).blank) return true;
  // A colour over the whole of it is something too.
  const own = win.getComputedStyle(body);
  if (own.display !== "none" && own.visibility === "visible" && Number(own.opacity) >= FAINTEST && painted(body, own)) return true;
  return [body, ...body.querySelectorAll("*")].some((element) =>
    ["::before", "::after"].some((pseudo) => !/^(?:none|normal)?$/.test(win.getComputedStyle(element, pseudo).content)),
  );
}

export interface SeenWatch {
  /** An alert of this length began `at` ms ago, and its look is in after `inMs`. */
  begin(times: { readonly lengthMs: number; readonly inMs: number }, at: number): void;
  stop(): void;
}

/**
 * Looks for the words of an alert while it is on show, a few times a second and only until they have been there for a
 * moment. While anything in the look still moves they may be on their way in, so nothing is said before half-way through.
 */
export function watchSeen(
  win: Pick<Window, "setTimeout" | "clearTimeout" | "performance">,
  doc: Pick<Document, "getAnimations" | "timeline">,
  seen: () => boolean,
  unseen: () => void,
): SeenWatch {
  const { seenEveryMs, seenMs, seenByMs } = LOOK_LIMITS.alerts;
  let timer = 0;
  const stop = (): void => win.clearTimeout(timer);
  return {
    stop,
    begin({ lengthMs, inMs }, at) {
      stop();
      const now = (): number => win.performance.now();
      const began = now() - at;
      const latest = Math.max(inMs, Math.min(lengthMs / 2, seenByMs));
      let had = 0;
      let missed = 0;
      let last = now();
      let drawnAt = Number(doc.timeline.currentTime ?? 0);
      const look = (): void => {
        const passed = now() - last;
        const drawn = Number(doc.timeline.currentTime ?? 0) - drawnAt;
        last += passed;
        drawnAt += drawn;
        if (seen()) {
          missed = 0;
          had += passed;
          if (had >= seenMs) return;
        }
        // Nobody can see the page either: its animations stand still, so this says nothing of the look.
        else if (drawn < passed / 4) missed = 0;
        else if (now() - began < latest && doc.getAnimations().some((a) => a.playState === "running")) missed = 0;
        else if (++missed >= 2) return unseen();
        if (now() - began < lengthMs - seenEveryMs) timer = win.setTimeout(look, seenEveryMs);
      };
      timer = win.setTimeout(look, Math.max(80, inMs + 80 - at));
    },
  };
}
