/**
 * The Studio window's routes, title and sidebar (mock-ups S-01 and S-A01). Pure, so it is tested alone.
 *
 * Routes (the location hash; in-page, so the window never navigates):
 *   #home            Home (S-01), the calm overview the Studio opens on
 *   #features        Features (S-65, decision 85): which pages are in the sidebar. Add features, at its foot, opens it
 *   #appearance      Appearance (S-19): how ShowSteward looks on this screen
 *   #alerts...       the Alerts screens (S-09, S-10, S-11), as in the dashboard
 *   #commands...     the Commands screens (S-12, S-13; #commands/built-in/<id> the built-in settings, S-29)
 *   #sounds...       Sounds (S-56 to S-59, decision record 66): #sounds the list, #sounds/settings its settings,
 *                    #sounds/new and #sounds/<id> the sound editor (S-57)
 *   #automation      Automation (S-16)
 *   #twitch          Twitch account and permissions (S-03)
 *   #obs             OBS connection (S-04) and ShowSteward's sources in OBS (S-05)
 *   #integrations    Integrations (S-06); #integrations/kofi Ko-fi (S-08), and #integrations/tiltify, /donordrive and
 *                    /twitch-charity the charity services (S-07)
 *   #decks           Decks (S-21): the web deck, pairing by QR, paired devices; #decks/layout the deck layout editor (S-22)
 *   #mod-view        Mod view (S-55, decision record 64): the mods who may help from a page at showsteward.com, and what each may use
 *   #assistants      AI assistants (S-26); #assistants/suggestion/<id> with HTML one suggests over it (S-O36)
 *   #counters...     Counters (S-27) and the counter editor (S-28): #counters/new, #counters/<id>
 *   #quotes          Quotes (S-52): the quote book, its chat commands and what they say (decision record 63)
 *   #queues          Queues and scheduling (S-18)
 *   #read-aloud      Read aloud (S-31); #read-aloud/make Make your own voice (S-32)
 *   #chat-filters    Chat filters (S-34); #chat-filters/links, /swearing, /capitals and /emotes one filter's settings (S-35),
 *                    #chat-filters/blocked-words Twitch's blocked words (S-36)
 *   #running-order   Running order (S-37); #running-order/<show> one show, #running-order/<show>/<part> one part (S-38),
 *                    #running-order/check the pre-show check's settings (S-39)
 *   #schedule        Schedule, the one on Twitch (S-40)
 *   #warnings        Warnings (S-42): what the streamer is told about while live, and how (decision record 58)
 *   #raid-welcome    Raid welcome (S-43)
 *   #wheels          Wheels (S-44); #wheels/<id> one wheel
 *   #recaps          Recaps (S-45); #recaps/<id> one stream's recap
 *   #regulars        Viewers (S-46; was Regulars, and the route keeps that name so saved places still open it)
 *   #viewer-points   Viewer points (S-50): earning, the chat commands and everyone's balances (decision record 60)
 *   #games           Games (S-51): slots, the heist, the duel and the Coins raffle; #games/slots, /heist, /duel and /raffle open that game
 *   #giveaways       Giveaways (S-62, decision 68): #giveaways/history and #giveaways/settings its other tabs;
 *                    #giveaways/new and #giveaways/<id> a giveaway's settings (S-63)
 *   Discord is #integrations/discord (S-47), and the ad break scene a card on #twitch (S-48).
 *   #panic-button    Panic button (S-33); #panic-button/<step id> the page at that step
 *   #rewards         Channel rewards (S-14, or X-12 for a channel without channel points); #rewards/new and
 *                    #rewards/<id> the reward editor (S-15)
 *   #overlay-themes  Overlay themes (S-O01); #widgets/<id> one widget's settings (S-O03), #widgets/<layout>/<id> in one layout
 *   #overlay-themes/<id>        the theme editor for a theme of the streamer's own (S-O06), the whole window
 *   #overlay-themes/<id>/files  its picture and font (S-O07)
 *   #overlay-themes/<id>/<place>  one kind of widget in it, `goal`, or one widget or alert, `goal/widget/<id>`,
 *                    `alert/<id>` and `alert/<id>/<variation>` (S-O75); then /style, /html or /versions; `tags` its name tags
 *   #animations      Animation Studio's library (S-A01), in Animation Studio's own frame (a slim rail)
 *   #general         General (S-02); #general/backups restores a backup (X-14), #general/restore-whole a whole backup (X-21)
 *   #hotkeys         Hotkeys (S-20)
 *   #diagnostics     Diagnostics (S-23)
 *   #import-export   Import and export (S-25); #import-export/firebot and #import-export/v1 bring settings across from
 *                    another app (S-30, decision record 39), #import-export/last what came across last time,
 *                    #import-export/profile/<id> with one of S-02's profiles chosen to export
 *   #about           About and support (S-24); #about/notices the licences and notices (X-15)
 *   #overlay-layout  Overlay layouts (S-O02); #overlay-layout/<layout>/<widget> one of them, with a widget selected
 *   #game-layouts    Game layouts (S-O80, decision 77): each game with its layouts and its theme
 *                    (layouts-format.ts). #views, from before layouts (decision record 47), opens it too
 *   #overlay-preview the whole-overlay preview with sample events (S-O04); #overlay-preview/<layout> one layout
 *   #mixer           Mixer (S-64, decision 81): the optional mixer for the microphone, games, other apps, alerts and music
 *   #music...        the music library (S-M01 to S-M17) in its own frame: its sidebar and the player bar
 *                    (music/music-app.tsx; its pages are MUSIC_PAGES in music/music-format.ts)
 * Anything else opens Home.
 */
import { spell, type Crumb, type IconName } from "@showsteward/ui";
import { editorScreenTitle } from "../animations/editor/editor-registry.js";
import { assignRouteOf } from "../animations/editor/triggers/triggers-format.js";
import { packageTitle } from "../animations/package-format.js";
import { setRouteOf } from "../animations/sets-format.js";
import { serviceOf } from "../donations/donations-format.js";
import { chatFiltersPageOf, FILTERS } from "../chat-filters/chat-filters-format.js";
import { themeEditorRouteOf } from "../overlays/look-routes.js";
import { DONATION_PROVIDER_WORDS } from "@showsteward/protocol";

export type StudioRoute =
  | "home"
  | "features"
  | "appearance"
  | "alerts"
  | "commands"
  | "sounds"
  | "automation"
  | "animations"
  | "assistants"
  | "counters"
  | "quotes"
  | "queues"
  | "read-aloud"
  | "chat-filters"
  | "panic-button"
  | "running-order"
  | "schedule"
  | "warnings"
  | "raid-welcome"
  | "wheels"
  | "recaps"
  | "regulars"
  | "viewer-points"
  | "games"
  | "giveaways"
  | "rewards"
  | "twitch"
  | "obs"
  | "integrations"
  | "decks"
  | "mod-view"
  | "mixer"
  | "music"
  | AppRoute
  | OverlayRoute;

/**
 * The Look group's overlay pages: S-O01 themes, S-O02 layouts, S-O80 game layouts, S-O03 widget settings and S-O04 preview.
 */
export type OverlayRoute = "overlay-themes" | "widgets" | "overlay-layout" | "game-layouts" | "overlay-preview";
export const OVERLAY_ROUTES: readonly OverlayRoute[] = ["overlay-themes", "widgets", "overlay-layout", "game-layouts", "overlay-preview"];

/** The App group's pages (S-02, S-20, S-23, S-25, S-24). */
export type AppRoute = "general" | "hotkeys" | "diagnostics" | "import-export" | "about";
const APP_ROUTES: readonly AppRoute[] = ["general", "hotkeys", "diagnostics", "import-export", "about"];

export const LATER = "comes in a later version";

export function studioRouteOf(hash: string): StudioRoute {
  // Views became layouts (decision record 47): a link or a window remembered from before opens them.
  if (hash === "#views" || hash.startsWith("#views/")) return "overlay-layout";
  for (const route of [
    "home",
    "features",
    "appearance",
    "alerts",
    "commands",
    "sounds",
    "automation",
    "animations",
    "assistants",
    "counters",
    "quotes",
    "queues",
    "read-aloud",
    "chat-filters",
    "panic-button",
    "running-order",
    "schedule",
    "warnings",
    "raid-welcome",
    "wheels",
    "recaps",
    "regulars",
    "viewer-points",
    "games",
    "giveaways",
    "rewards",
    "twitch",
    "obs",
    "integrations",
    "decks",
    "mod-view",
    "mixer",
    "music",
    ...OVERLAY_ROUTES,
    ...APP_ROUTES,
  ] as const) {
    if (hash === `#${route}` || hash.startsWith(`#${route}/`)) return route;
  }
  return "home";
}

/**
 * Animation Studio's screens under #animations:
 *   #animations               the library (S-A01)
 *   #animations/new           New animation, start from a template (S-A02)
 *   #animations/assets        the asset browser (S-A03)
 *   #animations/assets/add    the asset importer (S-A04)
 *   #animations/new-set       New alert set (S-A15)
 *   #animations/set/<id>      an alert set of the streamer's own (S-A16)
 *   #animations/<id>          an animation in the editor (S-A05)
 */
export type AnimationsPage = "library" | "new" | "assets" | "assets-add" | "new-set" | "set" | "editor";

export function animationsPageOf(hash: string): AnimationsPage {
  const parts = hash.split("/").slice(1);
  if (parts.length === 0 || parts[0] === "") return "library";
  if (parts[0] === "new" && parts.length === 1) return "new";
  if (parts[0] === "assets") return parts[1] === "add" ? "assets-add" : "assets";
  if (parts[0] === "new-set" && parts.length === 1) return "new-set";
  if (parts[0] === "set" && parts.length === 2 && parts[1]) return "set";
  return "editor";
}

const ANIMATIONS_TITLES: Readonly<Record<Exclude<AnimationsPage, "editor" | "set">, string>> = {
  library: "Studio · Animations",
  new: "Studio · New animation",
  assets: "Studio · Assets",
  "assets-add": "Studio · Add files",
  "new-set": "Studio · New alert set",
};

/** What the title bar names, from the route and the names of the things on show. */
export interface TitleLookups {
  /** "Cheer" for an alert's id, if it is known. */
  alertLabel: (id: string) => string | undefined;
  /** "hype" for a command's id, if it is known. */
  commandName: (id: string) => string | undefined;
  /** "Marquee · Follow (mine)" for an animation's id, if it is known. */
  animationName?: (id: string) => string | undefined;
  /** "Pixel Party" for one of the streamer's own sets, if it is known. */
  setName?: (id: string) => string | undefined;
  /** "Hydrate!" for a channel point reward's id (S-15), if it is known. */
  rewardName?: (id: string) => string | undefined;
  /** "Big donation thank-you" for the rule open in the rule editor (S-17), if it is known. */
  ruleName?: (id: string) => string | undefined;
  /** "airhorn" for a sound open in the sound editor (S-57), if it is known. */
  soundName?: (id: string) => string | undefined;
  /** "Deaths" for a counter open in the counter editor (S-28), if it is known. */
  counterName?: (id: string) => string | undefined;
  /** "Starting soon" for one part of a running order (S-38), if it is known. */
  partName?: (show: string, part: string) => string | undefined;
}

/** The animation an editor route opens (#animations/<id>...), or null for the library and its other pages. */
export function editorRouteOf(hash: string): string | null {
  const parts = hash.split("/");
  if (parts[0] !== "#animations" || !parts[1]) return null;
  if (animationsPageOf(hash) !== "editor" || packageTitle(hash)) return null;
  return decode(parts[1]);
}

const decode = (part: string): string => {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
};

export const LIBRARY_ROUTE = "#animations";

/**
 * Where the editor's Done goes for one animation: the route it was opened from, as the window's
 * route changes (the editor's routes stay as they are; nothing is added to them). `mine` opens the
 * library on Mine, where a copy or a new animation went.
 */
export interface EditorReturn {
  /** The animation it is for; Done in another animation's editor goes to the library. */
  forId: string;
  /** The library (#animations), a set of the streamer's own (#animations/set/<id>), or an alert or command editor (#alerts/..., #commands/...). */
  to: string;
  mine?: true;
}

const isLibrary = (hash: string): boolean => hash === LIBRARY_ROUTE || hash === `${LIBRARY_ROUTE}/`;
const isRuleEditor = (hash: string): boolean => /^#(alerts|commands|automation)(\/|$)/.test(hash);

/**
 * The editor's way back after the route goes from `from` to `next` (pure, tested alone):
 *
 * - into the editor from a set of the streamer's own (S-A16): back to that set;
 * - from an alert's or command's "Edit in Animation Studio" in this window: back to that editor;
 * - from the library, or from another window ("Edit in Animation Studio" in the dashboard; `from`
 *   is null): the library, on the tab it was on;
 * - from New animation (S-A02), "Duplicate" in the editor, or a copy made on S-A11: the library on Mine;
 * - from S-A11 (#animations/<id>/use): wherever S-A11 itself goes back to (`useFrom`);
 * - between the editor's own screens, and back from a page it opened for the same animation
 *   (assets, export): unchanged.
 */
export function editorReturnAfter(current: EditorReturn | null, from: string | null, next: string, useFrom: string | null): EditorReturn | null {
  const id = editorRouteOf(next);
  if (id === null) return current;
  if (from === null) return { forId: id, to: LIBRARY_ROUTE };
  const kept = current?.forId === id ? current : { forId: id, to: LIBRARY_ROUTE };
  const using = assignRouteOf(from);
  if (using !== null) {
    if (using !== id) return { forId: id, to: LIBRARY_ROUTE, mine: true };
    // S-A11's Cancel and Save have already let go of where it came from: it came from this editor.
    if (useFrom === null) return kept;
    from = useFrom;
  }
  const was = editorRouteOf(from);
  if (was !== null) return was === id ? kept : { forId: id, to: LIBRARY_ROUTE, mine: true };
  if (setRouteOf(from) !== null || isRuleEditor(from)) return { forId: id, to: from };
  if (isLibrary(from)) return { forId: id, to: LIBRARY_ROUTE };
  if (animationsPageOf(from) === "new") return { forId: id, to: LIBRARY_ROUTE, mine: true };
  return kept;
}

/** Where Done in the editor of `id` goes: where it was opened from, or the library if that set has gone since. */
export function editorDoneRoute(back: EditorReturn | null, id: string, setExists: (set: string) => boolean): string {
  if (!back || back.forId !== id) return LIBRARY_ROUTE;
  const set = setRouteOf(back.to);
  return set !== null && !setExists(set) ? LIBRARY_ROUTE : back.to;
}

/**
 * What the title bar names: "Studio · " and the page, every Studio page (decision 62, UX-032), with a path below
 * a sidebar entry: "Studio · Alerts · Cheer", "Studio · Commands · !hype", "Studio · Chat filters · Links",
 * "Studio · Integrations · Ko-fi". Animation Studio's: S-A01 "Studio · Animations", S-A02 "Studio · New animation",
 * S-A03 "Studio · Assets", S-A04 "Studio · Add files", S-A15 "Studio · New alert set", S-A16 the set's name,
 * "Studio · Pixel Party"; the editor's screens the animation's name or their own (S-A11 "Studio · Use an animation",
 * S-A12 "Studio · Preview", S-A13 "Studio · Export").
 */
export function studioTitle(hash: string, lookups: TitleLookups): string {
  const route = studioRouteOf(hash);
  if (route === "animations") {
    const page = animationsPageOf(hash);
    const pkg = packageTitle(hash);
    if (pkg) return pkg;
    if (page === "set") {
      const name = lookups.setName?.(decode(hash.split("/")[2] ?? ""));
      return name ? `Studio · ${name}` : "Studio · Animations";
    }
    if (page !== "editor") return ANIMATIONS_TITLES[page];
    // An editor screen (#animations/<id>/<screen>) names itself or shows the animation's name (editor-registry.ts).
    const screen = hash.split("/")[2];
    const own = screen ? editorScreenTitle(decode(screen)) : null;
    if (own) return `Studio · ${own}`;
    const id = editorRouteOf(hash);
    const name = id ? lookups.animationName?.(id) : undefined;
    return name ? `Studio · ${name}` : "Studio · Animations";
  }
  // S-M01 to S-M17: "Studio · Music", and S-M15 names itself.
  if (route === "music") return hash.split("/")[1] === "missing" ? "Studio · Music · Missing files" : "Studio · Music";
  // S-O75 and S-O07: "Studio · Theme editor".
  if (themeEditorRouteOf(hash)) return "Studio · Theme editor";
  const page = `Studio · ${entryLabelOf(route)}`;
  const parts = hash.split("/").slice(1).map(decode);
  const under = (name: string | undefined): string => (name ? `${page} · ${name}` : page);
  switch (route) {
    case "import-export":
      // S-30: "Studio · Import and export · From Firebot".
      return under(parts[0] === "firebot" ? "From Firebot" : parts[0] === "v1" ? "From Intermission V1" : parts[0] === "last" ? "What came across" : undefined);
    case "decks":
      return under(parts[0] === "layout" ? "Layout" : undefined);
    case "integrations": {
      const service = serviceOf(hash);
      // Decision 63: S-53 and S-54.
      const other =
        parts[0] === "discord" ? "Discord" : parts[0] === "hue" ? "Philips Hue lights" : parts[0] === "home-assistant" ? "Home Assistant" : undefined;
      return under(service ? DONATION_PROVIDER_WORDS[service] : other);
    }
    case "chat-filters": {
      const filter = chatFiltersPageOf(hash);
      return under(filter === null ? undefined : filter === "blocked-words" ? "Blocked words" : FILTERS[filter].name);
    }
    case "general":
      return under(parts[0] === "backups" ? "Restore from a backup" : undefined);
    case "about":
      return under(parts[0] === "notices" ? spell("Licences and notices") : undefined);
    case "alerts":
      if (!parts[0]) return page;
      return under(parts[1] === "variations" ? "Variations" : lookups.alertLabel(parts[0]));
    case "commands":
      if (!parts[0]) return page;
      // S-29, a built-in command's settings: "Studio · Commands · Built in".
      if (parts[0] === "built-in") return under("Built in");
      return under(parts[0] === "new" ? "New command" : maybe(lookups.commandName(parts[0]), (name) => `!${name}`));
    case "sounds":
      // S-58 "Studio · Sounds · Settings", S-57 "Studio · Sounds · #airhorn".
      if (!parts[0]) return page;
      if (parts[0] === "settings") return under("Settings");
      return under(parts[0] === "new" ? "New sound" : maybe(lookups.soundName?.(parts[0]), (name) => `#${name}`));
    case "rewards":
      // The reward editor (S-15): #rewards/new or #rewards/<id>.
      if (!parts[0]) return page;
      return under(parts[0] === "new" ? "New reward" : lookups.rewardName?.(parts[0]));
    case "automation":
      // The rule editor (S-17): #automation/rule/new or #automation/rule/<id>.
      if (parts[0] !== "rule" || !parts[1]) return page;
      return under(parts[1] === "new" ? "New rule" : lookups.ruleName?.(parts[1]));
    case "read-aloud":
      return under(parts[0] === "make" ? "Make your own voice" : undefined);
    case "running-order":
      // S-38 names its part, S-39 the check.
      if (parts[0] === "check") return under("Pre-show check");
      return under(parts[0] && parts[1] ? lookups.partName?.(parts[0], parts[1]) : undefined);
    case "counters":
      // S-28 "Studio · Counters · Deaths".
      return under(parts[0] === "new" ? "New counter" : parts[0] ? lookups.counterName?.(parts[0]) : undefined);
    default:
      return page;
  }
}

const maybe = <T, U>(value: T | undefined, then: (value: T) => U): U | undefined => (value === undefined ? undefined : then(value));

/** The words the sidebar gives a route ("Channel rewards"), for the title bar and the crumbs. */
export function entryLabelOf(route: StudioRoute): string {
  for (const { entries } of STUDIO_SIDEBAR) {
    const entry = entries.find((e) => e.route === route);
    if (entry) return entry.label;
  }
  return route === "animations" ? "Animations" : route === "features" ? "Features" : "Home";
}

/**
 * The crumbs of a page below a sidebar entry (decision 62, UX-032): the sidebar group, then the entry (a link), then
 * what follows down to this page, in the sidebar's words: studioCrumbs("integrations", { label: "Ko-fi" }) is
 * Connections › Integrations › Ko-fi. A page the sidebar opens itself has none. A crumb that is somebody's own name (a
 * wheel's, a reward's) carries `asWritten`, so its spelling is left.
 */
export function studioCrumbs(route: StudioRoute, ...below: readonly Crumb[]): Crumb[] {
  const where = STUDIO_SIDEBAR.find(({ entries }) => entries.some((e) => e.route === route));
  const entry = where?.entries.find((e) => e.route === route);
  if (!where || !entry) return [...below];
  return [{ label: where.group }, { label: entry.label, href: entry.href ?? `#${route}` }, ...below];
}

/**
 * The page box a route's page sits in (decision 62, UX-005): "settings" (--page-w, 1,040 px) for settings and list
 * pages, "wide" (--page-w-wide, 1,400 px) for a page with a side column, "full" for canvases, wide tables and the
 * editors, which set their own widths. One width for every page, whatever the screen: no second column of settings.
 */
export type PageWidth = "settings" | "wide" | "full";

export function pageWidthOf(hash: string): PageWidth {
  if (foldsSidebar(hash)) return "full";
  const route = studioRouteOf(hash);
  const parts = hash.split("/").slice(1).filter(Boolean);
  switch (route) {
    case "home":
    case "features": // S-65: the cards in two columns
    case "viewer-points":
    case "panic-button":
    case "mod-view": // S-55: the ready-made levels beside the mods
    case "mixer": // S-64: the chosen sound beside the list of them
      return "wide";
    case "chat-filters":
      return parts.length === 0 ? "wide" : "settings";
    case "integrations":
      // S-47 Discord has the post beside its settings; S-53 and S-54 have "Used by" beside theirs.
      return parts[0] === "discord" || parts[0] === "hue" || parts[0] === "home-assistant" ? "wide" : "settings";
    case "wheels":
      return parts.length === 0 ? "settings" : "wide";
    case "running-order":
      // Each has a side column: a show and its parts (S-37, UX-067), a part (S-38) and the check (S-39).
      return "wide";
    case "schedule":
    case "regulars":
    case "sounds": // S-56: the table of sounds; S-58 has its side column
    case "quotes": // S-52: a long table, with the game and who added it beside who said it once the page is 1,100 px wide
    case "games":
    case "overlay-themes": // S-O01: as many theme cards a row as the window holds (UX-073)
    case "widgets":
    case "overlay-layout":
    case "overlay-preview":
    case "music":
    case "animations":
      return "full";
    default:
      return "settings";
  }
}

export interface SidebarEntry {
  label: string;
  icon: IconName;
  /** The route it opens; null for a page that comes in a later version. */
  route: StudioRoute | null;
  /** The page of that route it opens, when not its first one. */
  href?: string;
  /** S-01's "opens" marker for pages that open their own editor ("Opens Animation Studio"). */
  opens?: string;
}

/** S-01's groups. The folded rail (studio-rail.tsx) has one item for each, so a new one must be given its icon there. */
export type StudioGroup = "Stream" | "Your show" | "Look" | "Sound" | "Connections" | "App";

/**
 * S-01's sidebar, group by group, in its order. Settings and editors only: what the main window's
 * rail has (the music library, Animation Studio) is not here as well, so nothing is in both: Music opens
 * the music library at its settings. Every page there is, by group: which of them the sidebar and the rail show is the
 * streamer's choice (decision 85; features-format.ts).
 */
export const STUDIO_SIDEBAR: readonly { group: StudioGroup; entries: readonly SidebarEntry[] }[] = [
  {
    group: "Stream",
    entries: [
      { label: "Home", icon: "home", route: "home" },
      { label: "Alerts", icon: "bell", route: "alerts" },
      { label: "Commands", icon: "command", route: "commands" },
      // Decision record 66: straight after Commands, as a sound is something chat types too.
      { label: "Sounds", icon: "volume", route: "sounds" },
      { label: "Channel rewards", icon: "award", route: "rewards" },
      { label: "Automation", icon: "zap", route: "automation" },
      { label: "Counters", icon: "hash", route: "counters" },
      // Decision record 63: the quote book.
      { label: "Quotes", icon: "quote", route: "quotes" },
      { label: "Wheels", icon: "repeat", route: "wheels" },
      { label: "Queues", icon: "list", route: "queues" },
      { label: "Read aloud", icon: "mic", route: "read-aloud" },
      { label: "Chat filters", icon: "shield", route: "chat-filters" },
      { label: "Viewers", icon: "users", route: "regulars" },
      // Decision record 60: viewer points and the games played with them.
      { label: "Viewer points", icon: "coin", route: "viewer-points" },
      { label: "Games", icon: "dice", route: "games" },
      // Decision 68: the last entry under Stream, after Games.
      { label: "Giveaways", icon: "gift", route: "giveaways" },
    ],
  },
  {
    // Decision record 58: the pages about running a stream, together.
    group: "Your show",
    entries: [
      { label: "Running order", icon: "flag", route: "running-order" },
      { label: "Schedule", icon: "calendar", route: "schedule" },
      { label: "Raid welcome", icon: "send", route: "raid-welcome" },
      { label: "Warnings", icon: "alert", route: "warnings" },
      { label: "Panic button", icon: "siren", route: "panic-button" },
      { label: "Recaps", icon: "history", route: "recaps" },
    ],
  },
  {
    group: "Look",
    entries: [
      { label: "Overlay themes", icon: "palette", route: "overlay-themes" },
      { label: "Overlay layouts", icon: "layers", route: "overlay-layout" },
      // Decision 77: a game's layouts and theme, after the two pages they are made on.
      { label: "Game layouts", icon: "gamepad", route: "game-layouts" },
      { label: "Widgets", icon: "sliders", route: "widgets" },
      { label: "Overlay preview", icon: "eye", route: "overlay-preview" },
      { label: "Appearance", icon: "sun", route: "appearance" },
    ],
  },
  {
    // Decision 81: this group was Music until the mixer joined it.
    group: "Sound",
    entries: [
      // UX-093: named Music, with the music icon: it opens the music library (at its settings), in this window.
      { label: "Music", icon: "music", route: "music", href: "#music/settings" },
      { label: "Mixer", icon: "sliders", route: "mixer" },
    ],
  },
  {
    group: "Connections",
    entries: [
      { label: "Twitch", icon: "tv", route: "twitch" },
      { label: "OBS", icon: "obs", route: "obs" },
      { label: "Integrations", icon: "plug", route: "integrations" },
      { label: "Decks", icon: "grid", route: "decks" },
      // Decision record 64: like Decks it lets someone else run ShowSteward from another screen, and like Integrations it goes through the relay.
      { label: "Mod view", icon: "shield", route: "mod-view" },
      { label: "AI assistants", icon: "sparkle", route: "assistants" },
    ],
  },
  {
    group: "App",
    entries: [
      { label: "General", icon: "settings", route: "general" },
      { label: "Hotkeys", icon: "keyboard", route: "hotkeys" },
      { label: "Diagnostics", icon: "cpu", route: "diagnostics" },
      { label: "Import and export", icon: "package", route: "import-export" },
      { label: "About and support", icon: "heart", route: "about" },
    ],
  },
];

/**
 * The pages that fold S-01's sidebar to the Studio rail, as their mock-ups draw them: every editor
 * (S-10, S-11, S-13, S-15, S-17, S-22, S-28, S-29), Make your own voice (S-32), the importer (S-30), and
 * the theme editor (S-O75, S-O07). Every page the sidebar itself opens keeps the sidebar, Overlay layouts, Widgets and Overlay
 * preview among them, though their mock-ups drew a rail (owner, 2026-12-19).
 */
export function foldsSidebar(hash: string): boolean {
  const route = studioRouteOf(hash);
  const parts = hash.split("/").slice(1);
  switch (route) {
    case "alerts":
    case "commands":
    case "rewards":
    case "counters":
      return Boolean(parts[0]);
    case "sounds":
      // S-57; the list and its Settings tab (S-56, S-58) keep the sidebar.
      return Boolean(parts[0]) && parts[0] !== "settings";
    case "automation":
      return parts[0] === "rule" && Boolean(parts[1]);
    case "read-aloud":
      return parts[0] === "make";
    case "decks":
      return parts[0] === "layout";
    case "giveaways":
      // S-63, a giveaway's settings; the list and its History and Settings tabs (S-62) keep the sidebar.
      return Boolean(parts[0]) && parts[0] !== "history" && parts[0] !== "settings";
    case "import-export":
      return parts[0] === "firebot" || parts[0] === "v1" || parts[0] === "last";
    case "overlay-themes":
      return themeEditorRouteOf(hash) !== null;
    default:
      return false;
  }
}

/** The sidebar group a route is in, and its own icon there ("Stream" and the bell for Alerts); null for Animation Studio's pages. */
export function studioGroupOf(route: StudioRoute): { group: string; icon: IconName } | null {
  for (const { group, entries } of STUDIO_SIDEBAR) {
    const entry = entries.find((e) => e.route === route);
    if (entry) return { group, icon: entry.icon };
  }
  return null;
}
