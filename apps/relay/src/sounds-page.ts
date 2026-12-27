/**
 * The page that lists a channel's sounds (SP-01), and the one shown when there is none (SP-02). Drawn
 * here on the relay, as plain HTML: everything from ShowSteward goes through `escape`. A small script,
 * allowed by its nonce and nothing else, copies a name and narrows the list as you type. Without it the
 * page still shows the whole list. It asks the relay for nothing: a visitor's browser keeps the list for a
 * day (sounds.ts), so what was true only as it was loaded goes from a kept or long-open copy.
 *
 * Nothing about viewers is here or kept: no names, no counts of plays, no cookies, no counters.
 */
import { SOUNDS_PAGE_PICTURE, type SoundsPageList } from "@showsteward/protocol/relay";

/** Letters as small headings once there are more than this many (SP-01, "How it behaves"). */
const LETTERS_FROM = 40;

const escape = (value: string): string =>
  value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");

const plural = (count: number, one: string, many: string): string => `${count.toLocaleString("en-GB")} ${count === 1 ? one : many}`;

/** "5 minutes ago", by the relay's clock; null for under a minute. */
function agoWords(ms: number): string | null {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  if (minutes < 1) return null;
  if (minutes < 60) return `${plural(minutes, "minute", "minutes")} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${plural(hours, "hour", "hours")} ago`;
  return `${plural(Math.floor(hours / 24), "day", "days")} ago`;
}

/** "Changed 5 minutes ago", by the relay's clock. */
export function changedWords(ms: number): string {
  const ago = agoWords(ms);
  return ago === null ? "Changed just now" : `Changed ${ago}`;
}

const ICONS = {
  video: '<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h8A1.5 1.5 0 0 1 14 6.5v7a1.5 1.5 0 0 1-1.5 1.5h-8A1.5 1.5 0 0 1 3 13.5zM14 9l4-2.5v7L14 11"/>',
  search: '<circle cx="9" cy="9" r="5.5"/><path d="M13 13l4.5 4.5"/>',
  check: '<path d="M4 10.5l4 4 8-9"/>',
  quiet: '<path d="M3 8h3l4-3.5v11L6 12H3zM13.5 8l4 4M17.5 8l-4 4"/>',
  loud: '<path d="M3 8h3l4-3.5v11L6 12H3zM13.5 7.5a3.5 3.5 0 0 1 0 5M15.5 5a7 7 0 0 1 0 10"/>',
  out: '<path d="M8 4H4.5A1.5 1.5 0 0 0 3 5.5v10A1.5 1.5 0 0 0 4.5 17h10a1.5 1.5 0 0 0 1.5-1.5V12M11 3h6v6M17 3l-8 8"/>',
} as const;
const icon = (name: keyof typeof ICONS, size = "i"): string =>
  `<svg class="${size}" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;

const STYLE = `
:root{--bg-0:#0f0d12;--bg-1:#16131a;--bg-2:#1d1a22;--bg-3:#26222d;--bg-4:#312c3a;--line:#332e3c;--line-strong:#463f52;--text:#ece8f1;--text-2:#b4adbf;--text-3:#857e92;--accent:#ff5fa8;--accent-ink:#1a0a12;--info:#6fd8ee;--good:#5fd38d;--good-soft:rgba(95,211,141,.13);--font:"Segoe UI Variable Text","Segoe UI",-apple-system,BlinkMacSystemFont,"SF Pro Text",Inter,system-ui,sans-serif;--mono:"Cascadia Mono","SF Mono",Consolas,monospace;color-scheme:dark}
@media (prefers-color-scheme:light){:root{--bg-0:#e9e5ee;--bg-1:#f5f3f8;--bg-2:#fff;--bg-3:#f1eef5;--bg-4:#e6e1ed;--line:#e0dbe8;--line-strong:#cbc4d6;--text:#1d1823;--text-2:#564e63;--text-3:#867e93;--accent:#d6307d;--accent-ink:#fff;--info:#0b7f99;--good:#1c8a4c;--good-soft:rgba(28,138,76,.1);color-scheme:light}}
*{box-sizing:border-box}html,body{margin:0;min-height:100%}
body{background:var(--bg-1);color:var(--text);font:14px/1.45 var(--font);-webkit-font-smoothing:antialiased;display:flex;flex-direction:column;min-height:100vh}
[hidden]{display:none!important}
a{color:var(--info);text-decoration:none}a:hover{text-decoration:underline}
:focus-visible{outline:2px solid var(--info);outline-offset:2px;border-radius:4px}
h1,h2,p{margin:0}
.i{width:12px;height:12px;flex:none}.sm{width:16px;height:16px;flex:none}.xl{width:40px;height:40px;color:var(--text-3)}
.page{width:min(1040px,100%);margin:0 auto;padding:26px 16px 0;flex:1;display:grid;grid-template-columns:minmax(0,1fr) auto;grid-template-areas:"head twitch" "intro intro" "search search" "body body" "foot foot";align-content:start;column-gap:12px}
.head{grid-area:head;display:flex;gap:12px;align-items:center;padding-bottom:12px;min-width:0}
.avatar{position:relative;overflow:hidden;width:48px;height:48px;border-radius:50%;flex:none;display:grid;place-items:center;background:#7a4bd0;color:#fff;font-weight:700;font-size:20px}
.avatar img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.t{min-width:0;display:flex;flex-direction:column;gap:2px}.t h1{font-size:20px;font-weight:650;overflow-wrap:anywhere}.t span{font-size:12.5px;color:var(--text-3)}
.twitch{grid-area:twitch;align-self:start;margin-top:8px;display:inline-flex;gap:6px;align-items:center;height:36px;padding:0 14px;border-radius:8px;background:var(--bg-3);border:1px solid var(--line);color:var(--text);font-weight:600;white-space:nowrap}
.twitch:hover{background:var(--bg-4);text-decoration:none}
.intro{grid-area:intro;padding-bottom:12px;font-size:13.5px;color:var(--text-2);line-height:1.5}
.mono{font-family:var(--mono);font-size:.92em}
.search{grid-area:search;position:sticky;top:0;z-index:2;background:var(--bg-1);padding-bottom:14px}
.search label{display:flex;align-items:center;gap:8px;max-width:340px;height:36px;padding:0 10px;border-radius:8px;background:var(--bg-3);border:1px solid var(--line);color:var(--text-3)}
.search input{flex:1;min-width:0;background:none;border:0;color:var(--text);font:inherit;outline:none}
.body{grid-area:body;padding-bottom:24px}
.list{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
.letter{grid-column:1/-1;font-size:11.5px;font-weight:700;color:var(--text-3);padding:6px 2px 0}
.sn{display:flex;flex-direction:column;align-items:flex-start;justify-content:center;gap:3px;min-height:58px;padding:10px 12px;border-radius:12px;background:var(--bg-2);border:1px solid var(--line);color:var(--text);cursor:pointer;text-align:left;font:inherit;min-width:0}
.sn:hover{border-color:var(--line-strong);background:var(--bg-3)}
.sn b{font:700 15px var(--mono);max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sn span{font-size:11.5px;color:var(--text-3);display:flex;gap:5px;align-items:center}
.sn .copied{display:none}.sn.done{border-color:var(--good);background:var(--good-soft)}.sn.done .kind{display:none}.sn.done .copied{display:flex;color:var(--good)}
.none{color:var(--text-2);padding:8px 2px}
.msg{display:flex;flex-direction:column;align-items:center;text-align:center;gap:12px;padding:40px 12px}
.msg h2{font-size:17px;font-weight:650}.msg p{color:var(--text-2);max-width:420px}
.gone{display:flex;flex-direction:column}.gone .msg{flex:1;justify-content:center}
.brand{font-weight:700;letter-spacing:.32em;font-size:12px;color:var(--accent)}
.foot{grid-area:foot;margin-top:auto;padding:14px 0 18px;border-top:1px solid var(--line);font-size:11.5px;color:var(--text-3);display:flex;flex-direction:column;gap:6px}
.toast{position:fixed;left:50%;bottom:32px;transform:translateX(-50%);background:var(--bg-4);color:var(--text);border:1px solid var(--line-strong);border-radius:20px;padding:8px 16px;font-size:13px;font-weight:600;display:flex;gap:8px;align-items:center;box-shadow:0 12px 40px rgba(0,0,0,.5);max-width:calc(100% - 32px);z-index:5}
.toast svg{color:var(--good)}
@media (max-width:900px){.list{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media (max-width:600px){.page{padding-top:18px;grid-template-columns:minmax(0,1fr);grid-template-areas:"head" "intro" "search" "body" "twitch" "foot"}.twitch{justify-self:start;margin:0 0 18px}.list{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.search label{max-width:none}}
`;

/**
 * Copies a name, narrows the list, and takes off "Changed 5 minutes ago" once it may no longer be true:
 * at once in a copy the browser had kept (nothing came over the network, or it can't say), and after 5
 * minutes in a page left open. The visitor's clock is never used, as it may be wrong.
 */
const SCRIPT = `(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const find = $("find");
  const said = $("said");
  let hideSaid = 0;
  const say = (words) => {
    said.replaceChildren(document.importNode($("tick").content, true), document.createTextNode(words));
    said.hidden = false;
    clearTimeout(hideSaid);
    hideSaid = setTimeout(() => (said.hidden = true), 3000);
  };
  const names = () => [...document.querySelectorAll("#body .sn")];
  function narrow() {
    const wanted = find.value.trim().toLowerCase().replace(/^#/, "");
    let shown = 0;
    for (const button of names()) {
      const hit = button.dataset.name.includes(wanted);
      button.hidden = !hit;
      if (hit) shown++;
    }
    for (const letter of document.querySelectorAll("#body .letter")) {
      let next = letter.nextElementSibling;
      let any = false;
      while (next && !next.classList.contains("letter")) {
        if (!next.hidden) any = true;
        next = next.nextElementSibling;
      }
      letter.hidden = !any;
    }
    const none = $("none");
    if (none) none.hidden = shown > 0 || names().length === 0;
    $("search").hidden = names().length === 0;
  }
  function hint() {
    const words = $("hint");
    if (!words) return;
    words.textContent = matchMedia("(pointer: coarse)").matches ? " Tap a name to copy it." : " Click a name to copy it.";
    words.hidden = false;
  }
  find.addEventListener("input", narrow);
  document.addEventListener("click", async (event) => {
    const button = event.target instanceof Element ? event.target.closest(".sn") : null;
    if (!button) return;
    const name = "#" + button.dataset.name;
    try {
      await navigator.clipboard.writeText(name);
      for (const other of document.querySelectorAll(".sn.done")) other.classList.remove("done");
      button.classList.add("done");
      setTimeout(() => button.classList.remove("done"), 3000);
      say(name + " copied. Paste it in chat.");
    } catch {
      getSelection()?.selectAllChildren(button.querySelector("b"));
      say(name + " is selected. Copy it, then paste it in chat.");
    }
  });
  const FRESH_MS = 5 * 60000;
  const loaded = performance.getEntriesByType("navigation")[0];
  const kept = !loaded || !(loaded.transferSize > 0);
  function settle() {
    if (!kept && performance.now() < FRESH_MS) return;
    if ($("changed")) $("changed").hidden = true;
  }
  settle();
  setTimeout(settle, FRESH_MS + 1000);
  document.addEventListener("visibilitychange", settle);
  addEventListener("pageshow", settle);
  hint();
  narrow();
})();`;

function frame(title: string, nonce: string, main: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="referrer" content="no-referrer">
<title>${title}</title>
<style nonce="${nonce}">${STYLE}</style>
</head>
<body>
${main}
<div id="said" class="toast" role="status" aria-live="polite" hidden></div>
<template id="tick">${icon("check", "sm")}</template>
<script nonce="${nonce}">${SCRIPT}</script>
</body>
</html>
`;
}

/** "waits 30 s", "waits 1 min", "waits 1 min 30 s", "waits 2 h"; nothing for no wait (SP-01). */
export function waitWords(seconds: number): string | null {
  if (seconds <= 0) return null;
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = seconds % 60;
  const parts = [hours > 0 ? `${hours} h` : "", minutes > 0 ? `${minutes} min` : "", rest > 0 ? `${rest} s` : ""].filter(Boolean);
  return `waits ${parts.join(" ")}`;
}

const MADE_WITH = `<span>Made with <a href="https://showsteward.com/">ShowSteward</a>, free for streamers</span>`;

function tile(sound: SoundsPageList["sounds"][number]): string {
  const name = escape(sound.name);
  const words = [sound.video ? "video" : null, waitWords(sound.waitSeconds)].filter((word) => word !== null).join(" · ");
  const kind = words === "" ? "" : `<span class="kind">${sound.video ? `${icon("video")} ` : ""}${words}</span>`;
  return `<button type="button" class="sn" data-name="${name}"><b>#${name}</b>${kind}<span class="copied" aria-hidden="true">${icon("check")} Copied</span></button>`;
}

interface Tiles {
  html: string;
  count: number;
  /** The first name, A to Z, for "such as #airhorn"; null when there are none. */
  first: string | null;
}

/** A to Z (numbers in order: #s2 before #s10), each name once, with letters as headings when the list is long. */
function tiles(sounds: SoundsPageList["sounds"]): Tiles {
  const seen = new Set<string>();
  const sorted = sounds.filter((sound) => !seen.has(sound.name) && seen.add(sound.name)).sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
  const letters = sorted.length > LETTERS_FROM;
  let last = "";
  const parts: string[] = [];
  for (const sound of sorted) {
    const first = sound.name[0]!.toUpperCase();
    const heading = /[A-Z]/.test(first) ? first : "0 to 9";
    if (letters && heading !== last) parts.push(`<div class="letter">${heading}</div>`);
    last = heading;
    parts.push(tile(sound));
  }
  return { html: parts.join("\n"), count: sorted.length, first: sorted[0]?.name ?? null };
}

/**
 * SP-01: the list as ShowSteward last sent it, or SP-02's "Sounds are off for now" and "No sounds to play
 * from chat yet". `storedAt` and `now` are the relay's clock. The channel's picture shows when Twitch gave
 * one, over its first letter; the letter alone otherwise.
 */
export function listPage(list: SoundsPageList, storedAt: number, now: number, nonce: string): string {
  const shown = escape(list.title.trim() || list.channel);
  const channel = escape(list.channel);
  // Switched off, no name is shown: typing one would not play it.
  const drawn = tiles(list.on ? list.sounds : []);
  const letter = escape(Array.from(list.title.trim() || list.channel)[0]!.toUpperCase());
  // Checked again here: only ever an address on Twitch's own picture server, which is all the page's CSP lets load.
  const picture = typeof list.picture === "string" && SOUNDS_PAGE_PICTURE.test(list.picture) ? list.picture : null;
  const avatar = picture === null ? letter : `${letter}<img src="${escape(picture)}" alt="" width="48" height="48" referrerpolicy="no-referrer">`;
  const changed = changedWords(now - storedAt);
  const line = drawn.count === 0 ? "" : `<span>${plural(drawn.count, "sound", "sounds")} anyone in chat can play<span id="changed"> · ${changed}</span></span>`;
  const body = !list.on
    ? `<div id="body" class="body"><div class="msg">${icon("quiet", "xl")}<h2>Sounds are off for now</h2><p>${shown} has switched sounds off, so typing one in chat won't play it. The list comes back when they're on again.</p></div></div>`
    : drawn.count === 0
      ? `<div id="body" class="body"><div class="msg">${icon("loud", "xl")}<h2>No sounds to play from chat yet</h2><p>${shown}'s sounds are played with channel points or Coins for now. Check back later.</p></div></div>`
      : `<div id="body" class="body"><div class="list">\n${drawn.html}\n</div><p id="none" class="none" hidden>No sound has that in its name.</p></div>`;
  const example = drawn.first === null ? "" : `, such as <span class="mono">#${escape(drawn.first)}</span>`;
  const main = `<main class="page">
<header id="head" class="head"><div class="avatar" aria-hidden="true">${avatar}</div><div class="t"><h1>${shown}'s sounds</h1>${line}</div></header>
<a class="twitch" href="https://www.twitch.tv/${channel}" rel="noreferrer">${shown} on Twitch ${icon("out", "sm")}</a>
<p id="intro" class="intro"${drawn.count === 0 ? " hidden" : ""}>Type one at the start of a message in ${shown}'s chat on Twitch to play it${example}. Each one waits a while between plays.<span id="hint" hidden></span></p>
<div id="search" class="search" hidden><label>${icon("search", "sm")}<input id="find" type="search" placeholder="${drawn.count > LETTERS_FROM ? `Find one of ${drawn.count.toLocaleString("en-GB")} sounds` : "Find a sound"}" aria-label="Find a sound" autocomplete="off" spellcheck="false"></label></div>
${body}
<footer class="foot"><span>This page shows only the names of ${shown}'s sounds. It keeps nothing about you, and nothing plays here.</span>${MADE_WITH}</footer>
</main>`;
  return frame(`${shown}'s sounds`, nonce, main);
}

/** A page with only a message on it. */
function messagePage(nonce: string, title: string, words: string): string {
  const main = `<main class="page gone">
<div class="msg"><span class="brand">SHOWSTEWARD</span>${icon("quiet", "xl")}<h2>${title}</h2><p>${words}</p></div>
<footer class="foot">${MADE_WITH}</footer>
</main>
<input id="find" type="hidden"><div id="search" hidden></div>`;
  return frame(title, nonce, main);
}

/**
 * SP-02: the same words whether the channel never had a list, switched it off, or does not exist, so
 * the page never says whether a channel uses ShowSteward.
 */
export const notAvailablePage = (nonce: string): string => messagePage(nonce, "This list isn't available right now", "Try again later, or ask in chat.");

/** One address asked for more lists in a minute than a few people would (SOUNDS_READ_LIMIT). */
export const tooManyPage = (nonce: string): string => messagePage(nonce, "Too many lists were opened from here", "Try again in a minute.");
