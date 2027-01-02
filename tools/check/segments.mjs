// The segment map: which part of ShowSteward each source folder belongs to, and which plan groups test that part.
// `pnpm check --part` reads it to choose the unit tests, integration tests and plan groups for what a piece of work changed.
//
//   node tools/check/segments.mjs              every segment, with its plan groups
//   node tools/check/segments.mjs <file> ...   the segment each file belongs to
//
// Every source folder belongs to one segment, to WIRING (what joins the segments) or to a place no test looks at.
// segments.unit.test.mjs fails when one belongs to none, when a plan spec has no segment, and when a segment has no
// safety check. A new folder is one more name in the lists below. A name matches a folder, or a file up to its first
// dot; "chat*" matches every name that starts with "chat"; the longest match wins, so "overlay/own-themes" beats "overlay".
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { rustOf } from "./rust.mjs";

/** Where each list's names are looked for. */
const PLACES = {
  core: "packages/core/src",
  protocol: "packages/protocol/src",
  player: "packages/player/src",
  ui: "packages/ui/src",
  desktop: "apps/desktop/src",
  screens: "apps/desktop/src/renderer",
  styles: "apps/desktop/static",
  relay: "apps/relay/src",
  apps: "apps",
};

/**
 * `plan`: the groups that test it, by the start of the spec's name ("39"; "39-web" for one of several 39 files).
 * `everywhere`: names (as "place/name") the whole app leans on. A change to one still runs its own segment's tests only, and is said aloud.
 */
export const SEGMENTS = {
  looks: {
    title: "Widget looks and theme files",
    plan: ["87"],
    core: [
      "widget-looks",
      "alert-looks",
      "look-files",
      "overlay/own-themes*",
      "overlay/theme*",
      "overlay/look*",
      "app/widget-looks",
      "app/alert-looks",
      "app/look-suggestions",
      "app/theme-tools",
      "app/parts/widget-looks",
      "app/testing",
    ],
    protocol: [
      "alert-look*",
      "look-*",
      "needs-look",
      "network-path",
      "widget-look*",
      "theme-page*",
      "overlay-own-themes",
      "theme-facts",
      "theme-fonts",
      "theme-ids",
      "theme-knobs",
      "theme-style",
      "themes",
      "contract/widget-looks",
      "contract/alert-looks",
      "contract/look-suggestions",
      "web-travel",
    ],
    player: ["looks", "look-frame", "theme-page", "themes", "widgets/look"],
    desktop: ["look-preview", "look-suggestion", "bridge/look*", "bridge/theme*"],
    screens: [
      "widget-looks",
      "alert-looks",
      "overlays/alert-look*",
      "overlays/look*",
      "overlays/own-theme*",
      "overlays/theme*",
      "overlays/themes*",
      "overlays/widget-look*",
      "rules/needs-look*",
    ],
    styles: ["app/look*", "app/alert-look*", "app/own-themes", "app/theme-share", "app/widget-looks"],
  },
  mixer: {
    title: "The mixer",
    plan: [],
    core: ["mixer", "mixer-fake", "app/mixer", "app/parts/mixer"],
    protocol: ["mixer", "contract/mixer"],
    player: ["mixer-link"],
    screens: ["mixer"],
    styles: ["app/mixer"],
    apps: ["mixer-engine"],
  },
  overlays: {
    title: "Overlays",
    plan: [],
    core: ["overlay", "overlay-fake", "overlay-server", "on-stream", "layout-demo", "app/game-layouts", "app/parts/game-layouts", "app/parts/layout-demo"],
    protocol: [
      "overlay*",
      "game-layouts",
      "game-file",
      "layout-demo",
      "contract/game-layouts",
      "contract/layout-demo",
      "widget-types",
      "widget-samples",
      "goal-bar",
      "end-credits",
    ],
    player: [
      "browser",
      "events",
      "feed",
      "frames",
      "index",
      "layout",
      "layout-change",
      "mount",
      "page",
      "page-key",
      "page-options",
      "page-reload",
      "player",
      "ports",
      "state",
      "testing",
      "widgets",
    ],
    desktop: ["bridge/game-files*", "bridge/exported-files"],
    screens: ["overlays", "states"],
    styles: ["app/overlay*", "app/widgets", "app/goal*"],
  },
  alerts: {
    title: "Alerts",
    plan: [],
    core: ["alerts", "alerts-ipc", "alert-audio", "scheduler", "catch-up", "queues-ipc"],
    protocol: ["alert*", "catch-up", "queues"],
    player: ["widgets/alert*"],
    screens: ["alerts", "status/alert-queue*", "status/sound-queue*", "studio/queues*", "overlays/alerts-widget*"],
    styles: ["app/alerts", "app/queues"],
  },
  animations: {
    title: "Animations",
    plan: [],
    core: [
      "animations",
      "animations-ipc",
      "animation-history",
      "app/parts/animation-history",
      "theme-alerts",
      "app/theme-alerts",
      "app/parts/theme-alerts",
      "animation-packages",
      "animation-packages-ipc",
    ],
    protocol: ["animation*", "contract/animation-history", "text-icons", "theme-animations", "contract/theme-animations", "package-import-progress"],
    player: ["animation", "animation-packs"],
    desktop: ["bridge/packages*"],
    screens: ["animations"],
    styles: ["app/animation*"],
  },
  media: {
    title: "Media files",
    plan: ["15"],
    core: ["assets", "assets-ipc", "media-convert"],
    protocol: ["asset*", "media-convert"],
    screens: ["assets"],
    styles: ["app/media-library"],
  },
  chat: {
    title: "Chat and moderation",
    plan: [],
    core: ["chat*", "app/chat-caught", "automod", "blocked-terms", "moderation", "shield-mode", "shared-chat", "words"],
    protocol: ["chat*", "automod", "moderation", "shield-mode", "shared-chat"],
    player: ["widgets/chat*"],
    screens: ["chat", "chat-filters", "dashboard/chatters*"],
    styles: ["chat-filters", "app/chat*", "app/blocked-words", "app/shield-shared-chat"],
  },
  commands: {
    title: "Commands and rules",
    plan: [],
    core: [
      "commands",
      "commands-ipc",
      "command-pack*",
      "engine",
      "rules-ipc",
      "starter-rules",
      "counters",
      "counters-ipc",
      "quotes",
      "app/steps",
      "app/step-places",
    ],
    protocol: ["command*", "rule*", "counters", "quotes", "event-catalogue", "feed-event-names", "points-overlay"],
    player: ["widgets/counter"],
    screens: ["commands", "rules", "counters", "quotes", "status/counters*"],
    styles: ["quotes", "app/command*", "app/counters", "app/rules"],
  },
  assistants: {
    title: "Assistants",
    plan: [],
    core: ["assistants", "mcp-bridge"],
    protocol: ["assistant*"],
    screens: ["assistants"],
    styles: ["app/assistants"],
  },
  obs: {
    title: "OBS and scenes",
    plan: [],
    core: ["obs*"],
    protocol: ["obs*"],
    screens: ["connections/obs*", "connections/open-obs", "status/obs*", "rules/obs*", "dashboard/overlay-scene*", "overlays/layout-obs*", "setup/obs*"],
  },
  music: {
    title: "Music",
    plan: ["39"],
    core: ["music*", "plex", "now-playing", "other-apps", "web-player", "app/plex", "app/follow-tracks", "app/parts/music"],
    protocol: ["music*", "now-playing", "web-player", "local-apps", "starter-music", "contract/music"],
    player: ["music", "music-page", "audio", "widgets/now-playing"],
    desktop: ["web-player", "bridge/music*", "bridge/web-player*"],
    screens: [
      "music",
      "web-player-sound",
      "dashboard/music*",
      "states/music*",
      "rules/music*",
      "connections/music*",
      "overlays/now-playing*",
      "setup/music*",
      "setup/leave-music",
      "setup/media*",
    ],
    styles: ["web-player-sound", "setup-media", "app/music*"],
  },
  donations: {
    title: "Donations",
    plan: [],
    core: ["donations", "app/donations*", "app/parts/donations"],
    protocol: ["donation*", "donor*", "wishlist*", "real-money", "credential", "contract/donations"],
    player: ["widgets/goal"],
    screens: ["donations", "overlays/charity*", "overlays/own-goal*", "connections/provider*", "setup/donations*"],
    styles: ["app/donations"],
  },
  viewers: {
    title: "Viewers and games",
    plan: [],
    core: [
      "points",
      "wheels",
      "giveaways",
      "regulars",
      "polls",
      "rewards",
      "app/points",
      "app/giveaways",
      "app/regulars",
      "app/follower-check",
      "app/parts/viewer-games",
    ],
    protocol: ["points*", "wheels", "giveaways", "regulars", "polls", "rewards", "viewer-ref", "contract/viewer-games"],
    player: ["widgets/poll", "widgets/wheel", "widgets/giveaway*", "widgets/heist*", "widgets/hype*", "widgets/leaderboard"],
    screens: [
      "points",
      "wheels",
      "giveaways",
      "giveaways-panel",
      "regulars",
      "rewards",
      "status/polls*",
      "rules/poll*",
      "overlays/points*",
      "overlays/giveaway*",
    ],
    styles: ["giveaways", "giveaways-panel", "app/points", "app/polls", "app/rewards", "app/viewers", "app/wheels"],
  },
  show: {
    title: "Stream and shows",
    plan: [],
    core: [
      "activity",
      "ad-breaks",
      "discord",
      "preshow",
      "raid-welcome",
      "raids",
      "recaps",
      "rehearsal",
      "schedule",
      "shows",
      "stream-info",
      "stream-stats",
      "stream-status",
      "twitch-actions",
      "twitch-events",
      "twitch-manage",
      "warnings",
      "app/discord",
      "app/raid-welcome",
      "app/raids",
      "app/recaps",
      "app/rehearsal",
      "app/shows",
    ],
    protocol: ["activity", "discord", "preshow", "raid*", "recaps", "rehearsal", "schedule", "shows", "stream-*", "twitch-*", "warnings"],
    player: ["widgets/countdown", "widgets/end-credits", "widgets/next-stream", "widgets/stream-tops"],
    screens: [
      "discord",
      "preshow",
      "raid-welcome",
      "raids",
      "recaps",
      "rehearsal",
      "schedule",
      "shows",
      "warnings",
      "status/activity*",
      "status/category*",
      "status/stream*",
      "status/twitch*",
      "status/warnings*",
      "dashboard/ads*",
      "dashboard/back-on-air",
      "dashboard/stream*",
      "rules/discord*",
      "overlays/next-stream*",
      "overlays/end-credits*",
    ],
    styles: ["preshow", "raid-welcome", "raids", "rehearsal", "warnings", "app/recaps", "app/schedule", "app/shows"],
  },
  panic: {
    title: "The panic button",
    plan: [],
    core: ["panic"],
    protocol: ["panic"],
    screens: ["panic", "dashboard/panic*"],
    styles: ["app/panic*"],
  },
  modview: {
    title: "The mod view and the relay",
    plan: [],
    core: ["modview"],
    protocol: ["modview*", "relay"],
    desktop: ["modview-window", "modview-dash", "bridge/modview*"],
    screens: ["modview", "modview-dash", "testing/modview*"],
    styles: ["modview*"],
    relay: ["*"],
    apps: ["relay"],
  },
  decks: {
    title: "Decks and hotkeys",
    plan: [],
    core: ["deck", "hotkeys", "remote-*", "app/parts/remote"],
    protocol: ["deck", "hotkeys", "remote-*", "contract/remote"],
    desktop: ["hotkeys"],
    screens: ["deck", "decks", "hotkeys"],
    styles: ["app/decks", "app/hotkeys"],
    apps: ["streamdeck-plugin", "loupedeck-plugin"],
  },
  lights: {
    title: "Lights and programs",
    plan: [],
    core: ["lights", "hue", "home-assistant", "web-and-programs", "windows-programs", "app/parts/lights"],
    protocol: ["lights", "web-and-programs", "contract/lights"],
    screens: ["lights", "rules/lights*", "rules/web-program*"],
    styles: ["lights"],
  },
  sounds: {
    title: "Sounds and voice",
    plan: [],
    core: ["sounds", "read-aloud"],
    protocol: ["sounds*", "read-aloud"],
    player: ["sounds", "widgets/sounds"],
    desktop: ["listen"],
    screens: ["sounds", "read-aloud", "rules/read-aloud*", "overlays/sounds*"],
    styles: ["sounds", "app/read-aloud"],
  },
  setup: {
    title: "Set-up, import and backups",
    plan: [],
    core: ["setup", "features", "app/parts/features", "app/features", "settings-import", "backups", "profiles", "app-pages"],
    protocol: ["setup", "features", "contract/features", "settings-import", "backups", "profiles"],
    screens: [
      "setup",
      "studio/features*",
      "settings-import",
      "app-pages/profiles*",
      "app-pages/restore*",
      "app-pages/scheduled*",
      "app-pages/transfer*",
      "app-pages/whole-restore",
    ],
    styles: ["setup*", "restore", "scheduled-backups", "app/settings-import", "app/features"],
  },
  shell: {
    title: "The app itself",
    plan: ["02c"],
    core: ["diagnostics", "eventsub", "helix", "ipc", "notifications", "ports", "secrets", "settings", "tray", "twitch-auth", "twitch-fake", "zip"],
    protocol: [
      "app-pages",
      "appearance",
      "dashboard-layout",
      "in-a-sentence",
      "ipc",
      "language",
      "main-icons",
      "not-saved",
      "one-line",
      "put-back",
      "shell-states",
      "trim-ends",
      "twitch",
      "validate",
      "version",
      "window-fault",
    ],
    ui: ["*"],
    desktop: ["app", "bridge", "core-launch", "notices", "studio", "studio-pages", "updates", "window", "window-parts*", "test-control*"],
    screens: [
      "app-pages",
      "appearance",
      "clock",
      "connections",
      "css-scale",
      "dashboard",
      "extra-window",
      "gallery",
      "help",
      "language*",
      "less-motion",
      "light-contrast",
      "motion-css",
      "second-copy",
      "shell",
      "spelling*",
      "status",
      "studio",
      "style-sheets",
      "testing",
    ],
    styles: ["app", "compact", "extra-window", "gallery", "help", "second-copy", "app/*"],
    apps: ["tray-helper"],
    everywhere: [
      "core/eventsub",
      "core/helix",
      "core/ipc",
      "core/ports",
      "core/secrets",
      "core/settings",
      "core/twitch-fake",
      "core/zip",
      "protocol/ipc",
      "protocol/not-saved",
      "protocol/validate",
      "protocol/version",
      "ui/base",
      "ui/components",
      "ui/icons",
      "ui/spelling",
      "ui/tokens",
    ],
  },
};

/**
 * What joins the segments: the Core's start, the lists of requests and events, each window's first file. Nearly every
 * piece of work adds a line here, so it chooses nothing by itself: core-order and core.int run for any change to the Core.
 * When a piece of work changes nothing else, it counts as the app's own segment.
 */
const WIRING = [
  /^packages\/core\/src\/index\./,
  /^packages\/core\/src\/app\/(?:app|areas|closing|core|core-deps|core-order|data-root|handlers|health|index|main|shell|state-topics|test-limits)\./,
  /^packages\/core\/src\/app\/parts\/shared\./,
  /^packages\/protocol\/src\/(?:index|contract|app-contract|events)\./,
  /^packages\/ui\/src\/(?:index|raw-imports|showsteward-ui)\./,
  /^apps\/desktop\/src\/(?:main|preload)\./,
  /^apps\/desktop\/src\/bridge\/(?:api|allow-list|host)\./,
  /^apps\/desktop\/src\/renderer\/(?:app|bridge|main|studio)\./,
  /^apps\/desktop\/static\/(?:index|studio)\.html$/,
  /^packages\/player\/page\//,
];

/** Run by `--part` whenever the Core or the protocol changed: the order everything starts and stops in, and the Core as one program. */
export const ALWAYS_INT = ["packages/core/src/app/core-order.int.test.ts", "packages/core/src/app/core.int.test.ts"];
/** Always run by `--part` (a moment): every file has a segment, or the choice would be too small without saying so. */
export const ALWAYS_UNIT = ["tools/check/segments.unit.test.mjs"];
export const COVERAGE_SPEC = "00-coverage.spec.ts";

/** Shared set-up: no segment's own. The type check, lint and the build read it; every test is for the release (owner, 2026-12-24). */
const SETUP =
  /^(?:\.gitattributes|\.prettierrc\.json|\.prettierignore|eslint\.config\.js|pnpm-lock\.yaml|pnpm-workspace\.yaml|vitest\.config\.ts|tests\/plan\/(?:playwright|alone)\.config\.ts|tools\/(?:build|check)\/.*|tools\/(?:electron-program|made-up-installer)\..*)$|(?:^|\/)(?:package|tsconfig[^/]*)\.json$|^(?:apps|packages)\/[^/]+\/scripts\//;

/** Built or drawn by hand, or words: no test looks at them (docs:check reads the documents every time). */
const UNTESTED =
  /\.(?:md|txt)$|^(?:\.agents|\.claude|\.github|docs|legacy|assets|packaging|spikes|tools\/(?:dev|docs|release|screen-compare|theme-sheet)|tests\/plan\/(?:audit|measure|website))\/|^(?:\.editorconfig|\.gitignore|skills-lock\.json)$|(?:^|\/)(?:LICENSE|\.gitignore)$|^apps\/desktop\/(?:packaging\/|electron-builder)|^apps\/(?:streamdeck-plugin\/(?:packaging|static)|loupedeck-plugin|tray-helper|relay\/wrangler)|^tests\/plan\/write-manual-plan\.ts$/;

/** A bundled file or page outside `src`, and the segment it belongs to. */
const ELSEWHERE = [
  [/^packages\/core\/built-in-assets\/starter-music\//, "music"],
  [/^packages\/core\/built-in-assets\/starter-/, "sounds"],
  [/^packages\/core\/built-in-assets\//, "media"],
  [/^site\/clip\//, "show"],
  [/^site\//, null],
];

/** A changed plan helper runs the specs that use it: this many at most. */
const HELPER_SPECS = 2;

const names = Object.keys(SEGMENTS);
/** @type {{ place: string, name: string, open: boolean, segment: string }[]} */
const entries = names.flatMap((segment) =>
  Object.keys(PLACES).flatMap((place) =>
    (SEGMENTS[segment][place] ?? []).map((name) => ({ place, name: name.replace(/\*$/, ""), open: name.endsWith("*"), segment })),
  ),
);
/** The deepest place a file is in: "apps/desktop/src/renderer" before "apps/desktop/src" before "apps". */
const roots = Object.entries(PLACES).sort((a, b) => b[1].length - a[1].length);

/** Whether `rest` ("overlay/theme-save.ts") is what an entry names. An exact name ends at a "/" or the first dot. */
const names_ = (entry, rest) =>
  rest.startsWith(entry.name) && (entry.open || rest.length === entry.name.length || rest[entry.name.length] === "/" || rest[entry.name.length] === ".");

/** The entry a source file belongs to, and "place/name". */
function entryOf(file) {
  for (const [place, root] of roots) {
    if (!file.startsWith(`${root}/`)) continue;
    const rest = file.slice(root.length + 1);
    const found = entries
      .filter((entry) => entry.place === place && names_(entry, rest))
      .sort((a, b) => b.name.length - a.name.length || Number(a.open) - Number(b.open))[0];
    return found ? { segment: found.segment, key: `${place}/${rest}` } : null;
  }
  return null;
}

export const isUnitTest = (file) => /\.unit\.test\.[cm]?[jt]sx?$/.test(file);
/** The scenarios of one segment (tests/features/<segment>/…): run with the integration tests, as each @core one starts a whole Core. */
const FEATURE = /^tests\/features\/([^/]+)\/.+\.feature$/;
export const isTest = (file) => FEATURE.test(file) || /\.(?:unit|int|e2e)\.test\.[cm]?[jt]sx?$/.test(file);
export const isFeature = (file) => FEATURE.test(file);
/** Tests, and the stand-ins only they use: no copy of the app has them in, so the app tests can't tell. Read aloud's are in a test copy. */
export const neverInTheApp = (file) =>
  /\.test\.[cm]?[jt]sx?$/.test(file) || (/\/testing\.tsx?$/.test(file) && file !== "packages/core/src/read-aloud/testing.ts");
export const isIntTest = (file) => FEATURE.test(file) || /^(?:apps|packages|tools\/check|tests\/plan\/support)\/.*\.int\.test\.(?:tsx?|mjs)$/.test(file);
const SPEC = /^tests\/plan\/specs\/([^/]+\.spec\.ts)$/;

/**
 * What a file is to the checks.
 * @returns {{ kind: "segment", segment: string, everywhere: boolean } | { kind: "wiring" | "setup" | "untested" | "unplaced" }
 *   | { kind: "spec", spec: string } | { kind: "helper" } | { kind: "safety" }}
 */
export function placeOf(file) {
  const spec = SPEC.exec(file);
  if (spec) return { kind: "spec", spec: spec[1] };
  if (file.startsWith("tests/plan/safety/")) return { kind: "safety" };
  // Why a step of the plan has no scenario: read by tests/features/run/check.mjs, and no test depends on it.
  if (/^tests\/features\/left-out\/.+\.json$/.test(file)) return { kind: "untested" };
  if (file.startsWith("tests/plan/support/") || /^tests\/features\/(?:run|steps)\//.test(file)) return { kind: "helper" };
  const feature = FEATURE.exec(file)?.[1];
  // Not "segment": it runs with its segment, but a sentence that changed changes nothing else there.
  if (feature) return Object.hasOwn(SEGMENTS, feature) ? { kind: "scenarios", segment: feature } : { kind: "unplaced" };
  if (SETUP.test(file)) return { kind: "setup" };
  if (WIRING.some((rule) => rule.test(file))) return { kind: "wiring" };
  const elsewhere = ELSEWHERE.find(([rule]) => rule.test(file));
  if (elsewhere && !file.endsWith(".md")) return elsewhere[1] ? { kind: "segment", segment: elsewhere[1], everywhere: false } : { kind: "untested" };
  const found = /\.md$/.test(file) ? null : entryOf(file);
  if (found) {
    const everywhere = (SEGMENTS[found.segment].everywhere ?? []).some((name) => names_({ name, open: false }, found.key));
    return { kind: "segment", segment: found.segment, everywhere };
  }
  return { kind: UNTESTED.test(file) ? "untested" : "unplaced" };
}

/** Whether a plan spec's file name is one of a segment's groups: "39" is 39-web-player, and "3" is not. */
const inGroup = (spec, group) => (/^\d+[a-z]?$/.test(group) ? spec.startsWith(`${group}-`) : spec.startsWith(group));
/** The segments a plan spec tests. */
export const segmentsOfSpec = (spec) => names.filter((name) => SEGMENTS[name].plan.some((group) => inGroup(spec, group)));

/** The specs each plan helper is used by, straight or through another helper. @param {Map<string, string>} sources file -> text */
export function helperUsers(sources) {
  /** @type {Map<string, Set<string>>} */
  const users = new Map();
  for (const [file, text] of sources) {
    for (const match of text.matchAll(/(?:from|import)\s*\(?\s*["'](\.[^"']+)["']/g)) {
      const to = path.posix.join(path.posix.dirname(file), match[1]).replace(/\.js$/, ".ts");
      if (!to.startsWith("tests/plan/support/")) continue;
      if (!users.has(to)) users.set(to, new Set());
      users.get(to).add(file);
    }
  }
  /** @type {Map<string, string[]>} */
  const specs = new Map();
  for (const helper of users.keys()) {
    const seen = new Set([helper]);
    const todo = [helper];
    while (todo.length > 0) for (const user of users.get(todo.pop()) ?? []) if (!seen.has(user)) todo.push((seen.add(user), user));
    specs.set(
      helper,
      [...seen].filter((file) => SPEC.test(file)).map((file) => SPEC.exec(file)[1]),
    );
  }
  return specs;
}

/**
 * The segments some changed files belong to, the most changed first. The lines changed say how much; one file never counts
 * for more than 200, so a long new list doesn't hide the work.
 * @param {readonly { file: string, lines: number }[]} changes
 */
export function segmentsOf(changes) {
  const found = new Map();
  for (const { file, lines } of changes) {
    const place = placeOf(file);
    if (place.kind !== "segment") continue;
    const now = found.get(place.segment) ?? { name: place.segment, files: 0, lines: 0 };
    now.files++;
    now.lines += Math.min(Math.max(lines, 1), 200);
    found.set(place.segment, now);
  }
  return [...found.values()].sort((a, b) => b.lines - a.lines || b.files - a.files);
}

/**
 * What to run for some changed files.
 * @param {{ changes: readonly { file: string, lines: number }[], files: readonly string[], helpers: ReadonlyMap<string, readonly string[]>,
 *   journeys?: readonly string[] }} what `files` is every file there is now, and `journeys` the features with a @journey in them.
 */
export function choose({ changes, files, helpers, journeys = [] }) {
  const placed = changes.map((change) => ({ ...change, place: placeOf(change.file) }));
  const kinds = (...wanted) => placed.filter(({ place }) => wanted.includes(place.kind)).map(({ file }) => file);
  const specs = files.flatMap((file) => SPEC.exec(file)?.[1] ?? []);
  let segments = segmentsOf(changes);
  let inTheApp = segmentsOf(changes.filter(({ file }) => !neverInTheApp(file)));
  const wiring = kinds("wiring");
  if (segments.length === 0 && wiring.length > 0) segments = inTheApp = [{ name: "shell", files: wiring.length, lines: 0 }];

  const touched = new Set(segments.map((segment) => segment.name));
  const changed = new Set(changes.map((change) => change.file));
  // A file's own test sits beside it under the same name, whatever segment it is in.
  const stem = (file) => file.slice(0, file.lastIndexOf("/") + 1) + path.posix.basename(file).split(".")[0];
  const stems = new Set([...changed].map(stem));
  const tools = [...changed].some((file) => file.startsWith("tools/check/"));
  /** What every scenario runs on: all of them, as they are quick. */
  const scenarios = [...changed].some((file) => /^tests\/features\/(?:run|steps)\//.test(file));
  const core = placed.some(({ file, place }) => /^packages\/(?:core|protocol)\//.test(file) && ["segment", "wiring", "setup", "unplaced"].includes(place.kind));
  const affected = (file) => stems.has(stem(file)) || touched.has(placeOf(file).segment) || (tools && file.startsWith("tools/check/"));

  const main = inTheApp.slice(0, 2).map((segment) => segment.name);
  /** @type {Map<string, string>} */
  const plan = new Map();
  for (const name of main) for (const spec of specs) if (SEGMENTS[name].plan.some((group) => inGroup(spec, group))) plan.set(spec, SEGMENTS[name].title);
  for (const { file, place } of placed) {
    if (place.kind === "helper") for (const spec of (helpers.get(file) ?? []).slice(0, HELPER_SPECS)) plan.set(spec, `uses ${path.posix.basename(file)}`);
    if (place.kind === "spec" && specs.includes(place.spec)) plan.set(place.spec, "changed");
  }
  if (plan.size > 0) plan.set(COVERAGE_SPEC, "with any other");
  // As the plan groups: those of what changed most in the app. And all of them with what starts and moves that app.
  const starter = [...changed].some((file) => file.startsWith("tests/features/run/app/"));
  const told = journeys.filter((file) => starter || changed.has(file) || main.includes(placeOf(file).segment));
  const setup = kinds("setup");
  return {
    segments,
    main,
    setup,
    everywhere: placed.filter(({ place }) => place.everywhere).map(({ file }) => file),
    unplaced: kinds("unplaced"),
    unit: files.filter((file) => isUnitTest(file) && (ALWAYS_UNIT.includes(file) || affected(file))),
    int: files.filter((file) => isIntTest(file) && (affected(file) || (scenarios && FEATURE.test(file)) || (core && ALWAYS_INT.includes(file)))),
    journeys: told,
    plan: [...plan].map(([spec, why]) => ({ spec, why })).sort((a, b) => (a.spec < b.spec ? -1 : 1)),
    leftOut: inTheApp.slice(2).map((segment) => segment.name),
    build: plan.size > 0 || told.length > 0 || setup.some((file) => !file.startsWith("tools/check/")),
    safety: kinds("safety").length > 0,
    /** The Rust programs one of the files is built into: their own tests. */
    rust: rustOf([...changed]),
  };
}

export const titleOf = (name) => SEGMENTS[name].title;

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const asked = process.argv.slice(2).map((file) => file.replaceAll("\\", "/"));
  const lines =
    asked.length > 0
      ? asked.map((file) => {
          const place = placeOf(file);
          return `${file}: ${place.kind === "segment" ? `${titleOf(place.segment)}${place.everywhere ? " (used everywhere)" : ""}` : place.kind}`;
        })
      : names.map((name) => `${name}: ${titleOf(name)}; plan groups ${SEGMENTS[name].plan.map((group) => group.replace(/-$/, "")).join(", ")}`);
  process.stdout.write(`${lines.join("\n")}\n`);
}
