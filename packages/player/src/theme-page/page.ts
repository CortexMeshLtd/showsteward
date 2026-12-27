/**
 * The page a theme is exported as (decision 73, S-O50). scripts/theme-page.mjs builds this into one web
 * page with its styles and two fonts; the Core puts a theme in it (overlay/theme-page.ts).
 *
 * The theme arrives as text in the page's marked blocks and is read with the same reader as
 * ShowSteward's Import, so a mistake has the same words here. It only ever becomes text and checked
 * values: nothing in this file writes HTML. The page asks nothing of the network. A theme's widget looks are
 * the one thing drawn from HTML and CSS: checked, built again and shut in frames (widget-looks.ts).
 */
import type { OwnThemeFont } from "@showsteward/protocol";
import {
  keptInBlock,
  LOOK_TEXT_LIMITS,
  lookBlockOf,
  lookFileProblem,
  lookNames,
  lookProblemWords,
  readLookTexts,
  type LookReading,
} from "@showsteward/protocol/look-text";
import {
  FONT_BLOCK,
  fontNameOf,
  linesOf,
  lineTitle,
  LOOK_BLOCK,
  PICTURE_BLOCK,
  readThemeLines,
  THEME_BLOCK,
  THEME_PAGE_REFUSALS,
  themePageFileName,
  type ThemePageReading,
  type ThemePageRefusalKind,
  type ThemePageRules,
} from "@showsteward/protocol/theme-page";
import { alertCardNow, type LookItem } from "@showsteward/protocol/widget-look-rules";
import { ink } from "./colours.js";
import { createGame } from "./game.js";
import { coloursIn, createLook, FONT_STACK } from "./look.js";
import { sampleEvent, sampleSecond } from "./look-samples.js";
import { createPageLooks } from "./widget-looks.js";

/** What each line may hold, put in by scripts/theme-page.mjs from the settings' own schema. */
declare const __SHOWSTEWARD_THEME_PAGE_RULES__: ThemePageRules;
const RULES = __SHOWSTEWARD_THEME_PAGE_RULES__;

const root = document.documentElement;
/** The page as it was opened, for "Save a copy": taken before anything on it changes. A copy, so nothing in it runs or loads. */
const PAGE = root.cloneNode(true) as HTMLElement;

const all = (q: string, from: ParentNode = document): HTMLElement[] => [...from.querySelectorAll<HTMLElement>(q)];
const one = <E extends HTMLElement = HTMLElement>(q: string): E => document.querySelector<E>(q)!;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, name = "", words?: string): HTMLElementTagNameMap[K] {
  const made = document.createElement(tag);
  if (name) made.className = name;
  if (words !== undefined) made.textContent = words;
  return made;
}

/** "#still=1": the small still picture of the page in ShowSteward's Export (S-O43). */
const asked = new URLSearchParams(location.hash.slice(1));
const lessMotion = matchMedia("(prefers-reduced-motion: reduce)");
const calm = (): boolean => lessMotion.matches || asked.has("still");
const setCalm = (): void => void root.classList.toggle("calm", calm());
setCalm();

// ---------------------------------------------------------------- the theme's blocks

const blockOf = (id: string): string => document.getElementById(id)?.textContent ?? "";
const themeBlock = document.getElementById(THEME_BLOCK.id);
const lookBlocksIn = (page: ParentNode): HTMLElement[] => all("script[type]", page).filter((s) => s.getAttribute("type")!.toLowerCase() === LOOK_BLOCK.type);
const lookBlocks = lookBlocksIn(document).slice(0, LOOK_TEXT_LIMITS.looks);
const pictureText = blockOf(PICTURE_BLOCK.id).trim();
const fontText = blockOf(FONT_BLOCK.id).trim();

const bytesOf = (base64: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
const LOOK_FILE_TYPES: Readonly<Record<string, string>> = {
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  svg: "image/svg+xml",
  ttf: "font/ttf",
  otf: "font/otf",
  woff2: "font/woff2",
};
/** A look's own pictures and fonts, which are blocks at the end of the file, each given an address on this page. */
function filesOf(look: HTMLElement): Map<string, string> {
  const files = new Map<string, string>();
  const number = lookBlockOf(look.id)?.number;
  if (number === undefined) return files;
  for (const block of all('script[type="text/plain"]')) {
    const place = lookBlockOf(block.id);
    if (place?.number !== number || place.file === null || files.has(place.file)) continue;
    let bytes: Uint8Array<ArrayBuffer>;
    try {
      bytes = bytesOf(block.textContent);
    } catch {
      // Not base64: no picture, which checkFiles then says.
      bytes = new Uint8Array();
    }
    files.set(place.file, URL.createObjectURL(new Blob([bytes], { type: LOOK_FILE_TYPES[place.file.split(".").pop()!] ?? "" })));
  }
  return files;
}

/** The number, in the file, of the line this block opens on. What a browser's add-on puts in the page is not counted. */
function lineOf(block: Element | null): number {
  let line = 2;
  const within = (parent: Node): boolean => {
    for (const node of parent.childNodes) {
      if (node === block) return true;
      if (node instanceof Element) {
        const { type } = node as { type?: unknown };
        const foreign = node instanceof HTMLStyleElement ? node.attributes.length > 0 : node instanceof HTMLScriptElement && !String(type).startsWith("text/");
        if (!foreign && within(node)) return true;
      } else line += linesOf(node.nodeValue ?? "").length - 1;
    }
    return false;
  };
  within(root);
  return line;
}
/** What the box can change: the theme's lines, then each widget look's. Without the line break after a block's opening, and the one before its end. */
interface Part {
  readonly opened: string;
  /** The number, in the file, of the first line the box shows. */
  readonly line: number;
  /** The pictures and fonts of a look's own, and their addresses here. */
  readonly files: ReadonlyMap<string, string>;
}
const partOf = (block: Element | null, opened: string, files: Part["files"] = new Map()): Part => ({
  opened,
  line: lineOf(block) + (block?.textContent.startsWith("\n") ? 1 : 0),
  files,
});
const parts: readonly Part[] = [
  partOf(themeBlock, blockOf(THEME_BLOCK.id).replace(/^\n/, "").trimEnd()),
  ...lookBlocks.map((block) => partOf(block, block.textContent.replace(/^\n/, "").replace(/\n$/, ""), filesOf(block))),
];

/** What is wrong with the file as a whole, in Import's words; null when only its lines may be. Blocks further down the file count too, once they are read. */
function refusal(): ThemePageRefusalKind | null {
  const own = all("script[type]")
    .map((s) => s.getAttribute("type")!.toLowerCase())
    .filter((type) => type.startsWith("text/showsteward-"));
  const themes = own.filter((type) => type === THEME_BLOCK.type).length;
  const looks = own.filter((type) => type === LOOK_BLOCK.type).length;
  if (themes + looks < own.length || looks > LOOK_TEXT_LIMITS.looks) return "newer";
  return themes > 1 ? "two-themes" : themes === 0 ? "not-theme" : null;
}

/** A picture or font that can't be used. As in Import, told of once the lines are right. */
let badFile: "picture" | "font" | null = null;

// ---------------------------------------------------------------- fonts and the picture

/** Files of looks that can't be used, by their address. */
const badLookFiles = new Set<string>();
const checkFiles = (): Promise<unknown> =>
  Promise.all(
    parts.flatMap(({ files }) =>
      [...files].map(async ([name, address]) => {
        try {
          if (/\.(?:ttf|otf|woff2)$/.test(name)) return await new FontFace("a-look's", `url("${address}")`).load();
          const picture = new Image();
          picture.src = address;
          return await picture.decode();
        } catch {
          return badLookFiles.add(address);
        }
      }),
    ),
  );

async function loadFont(family: string, from: Promise<ArrayBuffer> | ArrayBuffer): Promise<boolean> {
  try {
    const bytes = await from;
    const weight = family === "page-nunito" ? "200 1000" : "normal";
    document.fonts.add(await new FontFace(family, bytes, { weight }).load());
    widgetLooks.addFont({ family, bytes, weight });
    return true;
  } catch {
    return false;
  }
}

/** ShowSteward's own two fonts are packed; the page still works, in the computer's fonts, where they can't be unpacked. */
async function pageFont(name: string): Promise<void> {
  try {
    const packed = new Blob([bytesOf(blockOf(`page-font-${name}`).trim())]);
    await loadFont(`page-${name}`, new Response(packed.stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
  } catch {
    // An older browser: the next font in the list is used.
  }
}

const KINDS = [
  ["iVBORw0KGgo", "image/png"],
  ["/9j/", "image/jpeg"],
  ["UklGR", "image/webp"],
] as const;

/** The picture's address on this page; "" when there is none, or it isn't one a theme can use. */
async function loadPicture(): Promise<string> {
  const kind = KINDS.find(([start]) => pictureText.startsWith(start));
  if (!kind) return "";
  try {
    const picture = new Blob([bytesOf(pictureText)], { type: kind[1] });
    (await createImageBitmap(picture)).close();
    return URL.createObjectURL(picture);
  } catch {
    return "";
  }
}

// ---------------------------------------------------------------- the telly

const widgetLooks = createPageLooks({
  calm,
  paused: () => root.classList.contains("paused"),
  goal: one("#ov-goal"),
  chat: one("#ov-chat-look"),
  alert: one("#ov-alert-look"),
  playing: one("#ov-np-look"),
  more: one("#ov-more"),
  spots: one(".spots"),
  stick,
});
lessMotion.addEventListener("change", () => {
  setCalm();
  widgetLooks.mood();
});

let read: ThemePageReading;
let looks: LookReading[] = [];
/** The words of each part as they are now, and the one the box shows. */
let texts = parts.map((p) => p.opened);
let part = 0;
const trying = (): boolean => texts.some((text, i) => text !== parts[i]!.opened);
let picture = "";

/** A look is told when the goal is reached, and has a moment to enjoy it before the count starts again. */
let count = 0;
let full: ReturnType<typeof setTimeout> | undefined;
function tellGoal(n: number): void {
  const say = (amount: number): void =>
    widgetLooks.say("goal", {
      texts: { amount: String(amount), left: String(100 - amount) },
      vars: { "--percent": amount },
      classes: amount === 100 ? ["reached"] : [],
    });
  if (n < count) {
    clearTimeout(full);
    full = setTimeout(() => {
      full = undefined;
      say(count);
    }, 4600);
    say(100);
  }
  count = n;
  if (full === undefined) say(n);
}
const goalOf = (n: number): void => {
  tellGoal(n);
  root.style.setProperty("--goal", String(n));
  all(".k-widgets .num").forEach((num) => (num.textContent = `${n} of 100`));
  if (calm()) return;
  const bar = one("#ov-goal");
  bar.classList.remove("bump");
  void bar.offsetWidth;
  bar.classList.add("bump");
};
const jump = (): void => {
  game.jump();
  widgetLooks.say("counter", { texts: { amount: String(Number(widgetLooks.textOf("counter", "amount")) + 1) } }, true);
};
const game = createGame(one<HTMLCanvasElement>("#game"), { calm, coins: goalOf, goal: () => alertOf("goal") });

const PEOPLE = ["mossy_owl", "alexplays", "DeeDeeBricks", "PixelWarden"] as const;
let who = 0;
const person = (): string => one<HTMLInputElement>("#yours").value.trim() || PEOPLE[who++ % PEOPLE.length]!;
const ALERTS = {
  follow: () => ["New follower", person(), ""],
  sub: () => ["New subscriber", person(), "Three months in the front row"],
  tip: () => ["£10 donation", person(), "Buy the poor thing a hat"],
  raid: () => ["Raid", person(), "Brought 42 friends and no biscuits"],
  goal: () => ["Goal reached", "A new hat!", "Pip is overjoyed"],
} as const;
type AlertKind = keyof typeof ALERTS;
/** The same alerts as ShowSteward's, with what a look for alerts is given of each. */
const LOOK_ALERTS = {
  follow: ["follow", {}],
  sub: ["resub", { months: "3", tier: "Tier 1", message: "Three months in the front row" }],
  tip: ["donation", { amount: "£10", currency: "GBP", message: "Buy the poor thing a hat", service: "Ko-fi" }],
  raid: ["raid", { viewers: "42" }],
  goal: [null, {}],
} as const;
/** How long the telly's own way in and out takes (theme-page.css). */
const TELLY_WAYS = { inMs: 550, outMs: 400 } as const;
const waiting: AlertKind[] = [];
let alerting = false;

function alertOf(kind: AlertKind): void {
  if (!alerting) showAlert(kind);
  else if (waiting.length < 3) waiting.push(kind);
}

function showAlert(kind: AlertKind): void {
  alerting = true;
  const [label, title, message] = ALERTS[kind]() as [string, string, string];
  const card = el("div", "part k-alerts");
  const name = el("div", "f ttl", title);
  card.append(el("div", "f lab", label), name);
  if (message) card.append(el("div", "f msg", message));
  const slot = one("#ov-alert");
  slot.replaceChildren(card);
  const stands = waiting.length > 0 ? 1800 : 4600;
  const [alert, values] = LOOK_ALERTS[kind];
  const own = widgetLooks.alert(
    alertCardNow({ alert, values: alert ? { user: title, ...values } : {} }, { title, main: label, second: message }),
    stands + (calm() ? 0 : TELLY_WAYS.outMs),
    TELLY_WAYS,
  );
  const place = one("#ov-alert-look");
  slot.className = `ov in${own ? " away" : ""}`;
  place.className = `ov${own ? (own.ownWay ? "" : " in") : " away"}`;
  const over = name.scrollWidth / name.clientWidth;
  if (over > 1.001) name.style.setProperty("--px", String((78 / over) * 0.985));
  one("#say-alert").textContent = [label, title, message].filter(Boolean).join(". ");
  if (kind === "follow") widgetLooks.say("latest-follower", { texts: { name: title } }, true);
  sampleEvent(widgetLooks, kind, title);
  if (kind === "tip") widgetLooks.say("latest-donation", { texts: { name: title, amount: "£10" } }, true);
  if (kind === "raid") game.raid();
  if (kind === "tip") game.rain();
  if (!calm()) confetti();
  setTimeout(() => {
    const next = waiting.shift();
    if (next) return showAlert(next);
    alerting = false;
    if (calm()) return;
    slot.className = `ov out${own ? " away" : ""}`;
    if (own && !own.ownWay) place.className = "ov out";
    setTimeout(() => {
      if (alerting) return;
      slot.replaceChildren();
      widgetLooks.alertOver();
    }, 420);
  }, stands);
}

function confetti(): void {
  const colours = coloursIn(read.values.parts);
  for (let i = 0; i < 22; i++) {
    const bit = el("i", "bit");
    const turn = (i / 22) * 2 * Math.PI;
    bit.style.setProperty("--k", colours[i % colours.length]!);
    bit.style.setProperty("--bx", `${Math.cos(turn) * (18 + (i % 5) * 4)}cqw`);
    bit.style.setProperty("--by", `${Math.sin(turn) * 12 + 20}cqw`);
    bit.style.setProperty("--br", `${120 + i * 31}deg`);
    bit.onanimationend = () => bit.remove();
    one(".screen").append(bit);
  }
}

const TALK = [
  ["alexplays", "ooh the new look is lovely"],
  ["DeeDeeBricks", "mind the crate"],
  ["PixelWarden", "he did not mind the crate"],
  ["mossy_owl", "hat fund! hat fund!"],
  ["alexplays", "how is he running in those shoes"],
  ["DeeDeeBricks", "I came for the game, I stayed for the goal bar"],
  ["mossy_owl", "press Jump, it's good for him"],
  ["PixelWarden", "welcome in everyone"],
] as const;
const REPLIES = ["well said", "couldn't agree more", "Pip, did you see that?", "somebody frame this"] as const;
let talked = 0;

/** Who they are, for a chat look: their class and badge on a message, and their colour. Whoever types here is the host. */
const WHO: Readonly<Record<string, { readonly role?: readonly ["host" | "mod" | "vip" | "sub", string]; readonly colour: string }>> = {
  mossy_owl: { colour: "#7fd06a" },
  alexplays: { role: ["vip", "VIP"], colour: "#ffb84d" },
  DeeDeeBricks: { role: ["sub", "Sub"], colour: "#ff7ab8" },
  PixelWarden: { role: ["mod", "Mod"], colour: "#6fb8ff" },
  you: { role: ["host", "Host"], colour: "#ffd23f" },
};
let heard: LookItem[] = [];
let lines = 0;

function chat([from, words]: readonly [string, string], fresh = true): void {
  const { role, colour = "#ffd23f" } = WHO[from] ?? {};
  const item: LookItem = {
    key: String(++lines),
    texts: { name: from, message: words },
    ...(role ? { pieces: { name: [{ text: role[1], badge: true }, from] } } : {}),
    vars: {},
    colours: { "--name-colour": colour },
    classes: role ? [role[0]] : [],
    pulse: [],
    turn: lines,
  };
  heard = [...heard, item].slice(-12);
  widgetLooks.say("chat", { lists: { message: heard } });
  const box = one("#ov-chat");
  const line = el("div", `part k-chat${fresh ? " new" : ""}`);
  const text = el("div", "f");
  text.append(el("b", "", from), words);
  line.append(text);
  box.append(line);
  fitChat();
}

/** At most five lines, and never up over the camera, however big the theme makes them. */
function fitChat(): void {
  const box = one("#ov-chat");
  const under = one("#ov-cam .k-tags").getBoundingClientRect().bottom;
  while (box.children.length > 5 || (box.children.length > 1 && box.firstElementChild!.getBoundingClientRect().top < under)) box.firstElementChild!.remove();
}

// ---------------------------------------------------------------- putting the theme on

const wear = createLook(
  [...document.styleSheets].find((s) => s.ownerNode instanceof HTMLStyleElement && s.ownerNode.textContent.includes(".k-alerts"))!,
  root,
  all(".key"),
);

const BUILT_IN_FONTS: Readonly<Record<Exclude<OwnThemeFont, "own">, string>> = {
  nunito: "Nunito",
  bungee: "Bungee",
  system: "System",
  rounded: "Rounded",
  condensed: "Condensed",
  typewriter: "Typewriter",
};
const fontName = (font: OwnThemeFont): string =>
  font === "own" ? read.values.fontFamily || fontNameOf(read.values.font) || "its own font" : BUILT_IN_FONTS[font];
const SHADOWS = { none: "no shadow", soft: "soft shadow", glow: "glow", hard: "hard shadow" } as const;

/** The theme's name standing on the telly, as big as fits. */
function sign(): void {
  const box = one(".letters");
  box.replaceChildren();
  let i = 0;
  for (const word of read.values.name.trim().split(/\s+/)) {
    const letters = el("span", "w");
    for (const letter of word) {
      const l = el("span", "l", letter);
      l.style.setProperty("--i", String(i));
      l.style.setProperty("--tilt", `${[-3, 2, -1, 3, -2, 1][i++ % 6]}deg`);
      letters.append(l);
    }
    box.append(letters);
  }
  box.style.fontSize = "100px";
  box.style.flexWrap = "nowrap";
  const wide = all(".w", box).reduce((sum, w) => sum + w.offsetWidth + 32, 0);
  const oneLine = Math.min(innerWidth < 561 ? 58 : 104, (100 * box.clientWidth) / wide);
  box.style.flexWrap = "wrap";
  box.style.fontSize = `${oneLine >= 44 ? oneLine * 0.985 : Math.min(48, oneLine * 1.7)}px`;
}

function drawTheme(): void {
  const { values } = read;
  const { parts } = values;
  wear(values, picture);
  document.title = `${values.name}: a ShowSteward theme`;
  one("#name").textContent = values.name;
  all("[data-name]").forEach((n) => (n.textContent = values.name));
  one("#from").textContent = values.madeFrom ? `Made from ${values.madeFrom}` : "Made from scratch";
  sign();
  fitChat();
  const colours = coloursIn(parts);
  for (const stripes of all(".stripes")) {
    stripes.replaceChildren(
      ...colours.slice(0, 7).map((colour) => {
        const stripe = el("i");
        stripe.style.setProperty("--k", colour);
        return stripe;
      }),
    );
  }
  const said = all(".spot p");
  RULES.parts.forEach(({ id }, i) => {
    const s = parts[id];
    const corners = s.corners === 0 ? "square" : s.corners < 21 ? "small round" : s.corners < 46 ? "round" : "very round";
    const border = s.borderWidth > 0 ? `${s.borderWidth} px border` : "no border";
    said[i]!.textContent = [fontName(s.font), `${corners} corners`, border, SHADOWS[s.shadow]].join(" · ");
  });
  const heights = [92, 60, 78, 48, 86, 54, 70, 44, 82, 58, 66, 50];
  one(".drips").replaceChildren(
    ...colours.slice(0, heights.length).map((colour, i) => {
      const drip = el("button", "drip");
      drip.type = "button";
      drip.style.setProperty("--k", colour);
      drip.style.setProperty("--h", `${heights[i]! - 12}%`);
      drip.style.setProperty("--kf", ink(colour));
      drip.append(el("span", "", colour));
      drip.setAttribute("aria-label", `Copy the colour ${colour}`);
      drip.onclick = () => void copy(colour);
      return drip;
    }),
  );
  one(".fonts").replaceChildren(
    ...[...new Set(RULES.parts.map(({ id }) => parts[id].font))].map((font) => {
      const users = RULES.parts.filter(({ id }) => parts[id].font === font).map((p) => p.heading);
      const label = el("span", "", `${fontName(font)}: ${users.join(", ")}`);
      label.style.fontFamily = FONT_STACK[font];
      return label;
    }),
  );
  game.paint(parts.alerts.accent, parts.widgets.accent);
}

function drawLooks(): void {
  widgetLooks.draw(
    looks.map((look, i) => ({ read: look, files: parts[i + 1]!.files })),
    read.values,
  );
  one("#ov-goal .part").hidden = looks.some((l) => l.type === "goal" && l.ok);
  for (const [type, place] of [
    ["chat", "#ov-chat"],
    ["now-playing", "#ov-np"],
  ] as const)
    one(place).classList.toggle(
      "away",
      looks.some((l) => l.type === type && l.ok),
    );
}

/** Mistakes, by line, as ShowSteward's Import says them. */
function report(): void {
  const changed = trying();
  const inLooks = looks.map((l) => l.problems.filter((p) => p.severity === "error"));
  const words = [
    ...read.problems.map((p) => `Line ${p.line}: ${p.words}.`),
    ...inLooks.flatMap((list, i) => list.map((p) => lookProblemWords(looks[i]!.name, p))),
  ];
  const lines = [read.problems, ...inLooks].map((list) => new Set(list.map((p) => p.line)));
  const problemCount = looks.reduce((sum, l) => sum + l.errors, read.problemCount);
  const whole = refusal() ?? (read.newer ? "newer" : read.problemCount === 0 ? badFile : null);
  const box = one("#oops");
  box.replaceChildren();
  // What is typed into the box further down is answered beside it.
  box.hidden = whole === null && (problemCount === 0 || changed);
  if (whole !== null) box.append(el("b", "", THEME_PAGE_REFUSALS[whole].title), THEME_PAGE_REFUSALS[whole].text);
  else if (!box.hidden) {
    const list = el("ul");
    list.append(...words.slice(0, 4).map((w) => el("li", "", w)));
    box.append(
      el("b", "", problemCount === 1 ? lineTitle([...lines.flatMap((l) => [...l])][0]!) : `${problemCount} lines in this file need putting right`),
      read.problemCount > 0
        ? "The rest of the theme is drawn. ShowSteward won't add it until this is done."
        : "HTML with a mistake isn't used, so the built-in one is drawn. ShowSteward can still add the rest of the theme.",
      list,
    );
  }
  one("#ed-said").textContent = read.newer
    ? `${THEME_PAGE_REFUSALS.newer.title}.`
    : problemCount > 0
      ? words[0]! + (problemCount > 1 ? ` And ${problemCount - 1} more.` : "")
      : changed
        ? "It works. Save a copy to keep it."
        : "Change something and watch the page.";
  one<HTMLButtonElement>("#save").disabled = problemCount > 0 || whole !== null;
  one<HTMLButtonElement>("#back").disabled = !changed;
  const { line } = parts[part]!;
  one(".ed pre").replaceChildren(...linesOf(texts[part]!).map((_, i) => el("span", lines[part]!.has(i + line) ? "e" : "", `${i + line}\n`)));

  // "What to change": only for a theme with looks in it.
  const tabs = one("#parts");
  tabs.hidden = parts.length < 2;
  if (tabs.children.length !== parts.length)
    tabs.replaceChildren(
      ...parts.map((_, i) => {
        const tab = el("button");
        tab.type = "button";
        tab.onclick = () => turnTo(i);
        return tab;
      }),
    );
  [...tabs.children].forEach((tab, i) => {
    const bad = lines[i]!.size > 0;
    tab.textContent = i === 0 ? "The theme" : looks[i - 1]!.name || "HTML with no name";
    if (bad) tab.append(el("span", "sr", ", to put right"));
    tab.classList.toggle("bad", bad);
    tab.setAttribute("aria-pressed", String(i === part));
  });
}

function show(next: readonly string[]): void {
  texts = [...next];
  read = readThemeLines(texts[0]!, RULES, parts[0]!.line, { picture: pictureText !== "", font: fontText !== "" });
  looks = readLookTexts(parts.slice(1).map(({ line, files }, i) => ({ text: `${texts[i + 1]!}\n`, line, files: [...files.keys()] }))).map((look, i) => {
    const bad = [...parts[i + 1]!.files].filter(([name, address]) => badLookFiles.has(address) && lookNames(look, name));
    if (bad.length === 0) return look;
    const wrong = bad.map(([name]) => lookFileProblem(look, name, "A file can't be used", `${name} is damaged, so it can't be used. Ask for the file again.`));
    return { ...look, ok: false, problems: [...wrong, ...look.problems].sort((a, b) => a.line - b.line), errors: look.errors + wrong.length };
  });
  drawTheme();
  drawLooks();
  report();
}

// ---------------------------------------------------------------- buttons

let toldFor: ReturnType<typeof setTimeout> | undefined;
function tell(words: string): void {
  const told = one("#told");
  told.textContent = words;
  told.hidden = false;
  clearTimeout(toldFor);
  toldFor = setTimeout(() => (told.hidden = true), 2200);
}

async function copy(colour: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(colour);
    tell(`${colour.toUpperCase()} copied`);
  } catch {
    // A page opened from a file may not be let near the clipboard: the colour is there to type.
    tell(`It is ${colour.toUpperCase()}`);
  }
}

all(".key").forEach((key) => (key.onclick = () => alertOf(key.dataset.k as AlertKind)));
one("#jump").onclick = jump;
one(".screen").onpointerdown = jump;
let turn = -50;
one("#dial").onclick = () => {
  const scene = game.channel();
  turn = scene === "Day" ? -50 : turn + 50;
  root.style.setProperty("--turn", `${turn}deg`);
  one("#channel").textContent = scene;
};
one("#pause").onclick = () => {
  const on = !game.paused;
  game.pause(on);
  root.classList.toggle("paused", on);
  widgetLooks.mood();
  one("#pause").textContent = on ? "Play" : "Pause";
};
one<HTMLFormElement>("#say").onsubmit = (event) => {
  event.preventDefault();
  const input = one<HTMLInputElement>("#say input");
  const words = input.value.trim();
  if (!words) return input.focus();
  chat(["you", words]);
  input.value = "";
  setTimeout(() => chat([PEOPLE[talked % PEOPLE.length]!, REPLIES[talked++ % REPLIES.length]!]), calm() ? 0 : 1100);
};
one("#yours").onchange = () => {
  if (one<HTMLInputElement>("#yours").value.trim() === "") return;
  alertOf("follow");
  tell("Your name is on the next alert");
};

// Stickers: drag them, or move them with the arrow keys.
const putBack: (() => void)[] = [];
let pile = 50;
function stick(sticker: HTMLElement): void {
  let dx = 0;
  let dy = 0;
  let from: { x: number; y: number } | null = null;
  const move = (x: number, y: number): void => {
    dx = x;
    dy = y;
    const moved = dx !== 0 || dy !== 0;
    sticker.style.setProperty("--dx", `${dx}px`);
    sticker.style.setProperty("--dy", `${dy}px`);
    sticker.classList.toggle("moved", moved);
    sticker.style.zIndex = moved ? String(++pile) : "";
  };
  const letGo = (): void => {
    from = null;
    sticker.classList.remove("held");
  };
  sticker.onpointerdown = (event) => {
    from = { x: event.pageX - dx, y: event.pageY - dy };
    sticker.setPointerCapture(event.pointerId);
    sticker.classList.add("held");
  };
  sticker.onpointermove = (event) => {
    if (!from) return;
    const at = sticker.getBoundingClientRect();
    move(dx + Math.max(-at.left, Math.min(root.clientWidth - at.right, event.pageX - from.x - dx)), event.pageY - from.y);
  };
  sticker.onpointerup = letGo;
  sticker.onpointercancel = letGo;
  sticker.onkeydown = (event) => {
    const by = ({ ArrowLeft: [-24, 0], ArrowRight: [24, 0], ArrowUp: [0, -24], ArrowDown: [0, 24] } as Record<string, [number, number]>)[event.key];
    if (!by) return;
    event.preventDefault();
    move(dx + by[0], dy + by[1]);
  };
  putBack.push(() => move(0, 0));
}
all(".sticker").forEach(stick);
one("#tidy").onclick = () => {
  putBack.forEach((back) => back());
  tell("All back on the sheet");
};

// ---------------------------------------------------------------- trying a change, and keeping it

const area = one<HTMLTextAreaElement>("#ed");
const fitArea = (): void => void (area.rows = linesOf(area.value).length + 1);
area.oninput = () => {
  fitArea();
  show(texts.map((text, i) => (i === part ? area.value : text)));
};
/** Puts another part's words in the box. */
function turnTo(next: number): void {
  part = next;
  area.value = texts[part]!;
  fitArea();
  one(".ed").scrollTop = 0;
  report();
}
one("#back").onclick = () => {
  show(parts.map((p) => p.opened));
  turnTo(part);
  area.focus();
};

/** The page as it was opened, with the words from the box in their places. The pictures and fonts stay as they are. */
function copyOfPage(): string {
  const [theme, ...ownLooks] = texts as [string, ...string[]];
  // Only the ones that were changed: the others stay letter for letter.
  const put = (block: Element | null, i: number, text: string): void => {
    if (block && texts[i] !== parts[i]!.opened) block.textContent = `\n${text}\n`;
  };
  put(PAGE.querySelector(`[id="${THEME_BLOCK.id}"]`), 0, theme.trim().replaceAll("<", "\\u003c"));
  const blocks = lookBlocksIn(PAGE);
  ownLooks.forEach((text, i) => put(blocks[i] ?? null, i + 1, keptInBlock(text)));
  return `<!DOCTYPE html>\n${PAGE.outerHTML}\n`;
}
one("#save").onclick = () => {
  const link = el("a");
  link.href = URL.createObjectURL(new Blob([copyOfPage()], { type: "text/html" }));
  link.download = themePageFileName(read.values.name);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
  tell("Saved to your Downloads folder");
};

// ---------------------------------------------------------------- go

for (let i = 0; i < 4; i++) chat(TALK[talked++]!, false);
if (lookBlocks.length > 0) {
  one("#where").textContent = `Change a value under "CHANGE THESE", near the top. The widgets' HTML comes soon after it.`;
  one(".safe").textContent =
    "ShowSteward reads the theme's values, picture, font and widgets' HTML, and leaves this page behind. It never runs it. It shows you all the HTML before it is added. ShowSteward is free, at showsteward.com.";
}
show(texts);
turnTo(0);
if (calm()) {
  chat(TALK[talked++]!, false);
  alertOf("follow");
} else {
  one(".letters").classList.add("drop");
  one(".slot").classList.add("swap");
}

let beat = 0;
setInterval(() => {
  if (calm() || game.paused || document.hidden) return;
  beat++;
  sampleSecond(widgetLooks, beat);
  if (beat % 3 === 0) chat(TALK[talked++ % TALK.length]!);
  if (beat % 11 === 2 && !alerting) alertOf((["follow", "sub", "tip", "raid"] as const)[Math.floor(beat / 11) % 4]!);
}, 1000);

addEventListener(
  "pointermove",
  (event) => {
    if (calm()) return;
    const face = document.getElementById("pip")!.getBoundingClientRect();
    const dx = event.clientX - face.left - face.width / 2;
    const dy = event.clientY - face.top - face.height / 2;
    const far = Math.hypot(dx, dy) || 1;
    const look = Math.min(1, far / 200);
    document.getElementById("eyes")!.setAttribute("transform", `translate(${(dx / far) * 5 * look} ${(dy / far) * 4 * look})`);
  },
  { passive: true },
);

let width = innerWidth;
addEventListener("resize", () => {
  if (innerWidth === width) return;
  width = innerWidth;
  sign();
});

void (async () => {
  const ownFont = fontText === "" ? Promise.resolve(true) : (async () => loadFont("theme-own", bytesOf(fontText).buffer))().catch(() => false);
  const wholeFile = new Promise<void>((done) => document.addEventListener("DOMContentLoaded", () => done(), { once: true }));
  const [found, fontWorks] = await Promise.all([loadPicture(), ownFont, pageFont("bungee"), pageFont("nunito"), wholeFile, checkFiles()]);
  picture = found;
  if (pictureText !== "" && picture === "") badFile = "picture";
  else if (!fontWorks) badFile = "font";
  show(texts);
  await widgetLooks.ready();
  // For ShowSteward's still picture of the page: everything it is made of is there.
  root.dataset.ready = "yes";
})();
