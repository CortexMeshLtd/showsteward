/**
 * The Studio window's routes, title and menu (mock-up S-01). Pure, so it is tested alone.
 *
 * Routes (the location hash; in-page, so the window never navigates):
 *   #home            Home (S-01), the calm overview the Studio opens on
 *   #features        Features (S-65, decision 85): which pages are in the sidebar. Add features, at its foot, opens it
 *   #appearance      Appearance (S-19): how ShowSteward looks on this screen
 *   #alerts...       Alerts (S-09) with its second tab #alerts/taking-turns (S-18; #queues, a page of its own until
 *                    decision 99, opens it: addressNow), #alerts/<id> an alert (S-10) and /<id>/variations its sizes (S-11)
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
 *   #overlay-themes  Themes (S-O01)
 *   #overlay-themes/<id>        inside a theme, at its Look: S-O06 one of the streamer's own, S-O91 a built-in one
 *   #overlay-themes/<id>/alerts   its alerts (S-O84); /<alert> or /<alert>/<variation> with that one shown
 *   #overlay-themes/<id>/animations  the animations kept with it (S-O85)
 *   #overlay-themes/<id>/files  its pictures and fonts (S-O07)
 *   #overlay-themes/<id>/<place>  one kind of widget in it, `goal`, or one widget or alert, `goal/widget/<id>`,
 *                    `alert/<id>` and `alert/<id>/<variation>` (S-O75); then /style, /html or /versions; `name-tag`, or `tags`, its name tags
 *   #overlay-themes/animations, /files and /<id>/animations/<animation>  the animations and the media library
 *                    (S-O85 to S-O90, S-A03; animations/animation-routes.ts). #animations, Animation Studio until
 *                    decision 92, opens the nearest of them
 *   #general         General (S-02)
 *   #hotkeys         Hotkeys (S-20)
 *   #diagnostics     Diagnostics (S-23)
 *   #import-export   Backups and moving (S-25, decision 99; it was Import and export, and keeps the address):
 *                    #import-export/backups restores a backup (X-14), /restore-whole a whole one (X-21), and
 *                    /scheduled-backups opens the page at them; /firebot and /v1 bring settings across from
 *                    another app (S-30, decision record 39), /last what came across last time,
 *                    /profile/<id> asks what to save of that profile
 *   #about           About and support (S-24); #about/notices the licences and notices (X-15)
 *   #overlay-layout  Overlay layouts (S-O02); #overlay-layout/<layout>/<widget> one of them, with a widget's settings (S-O03)
 *                    open, and "-" for whichever layout has it. #overlay-preview, #widgets and #music/display, pages of
 *                    their own until decisions 93, 97 and 99, open it too (addressNow)
 *   #game-layouts    Game layouts (S-O80, decision 77): each game with its layouts and its theme
 *                    (layouts-format.ts). #views, from before layouts (decision record 47), opens it too
 *   #mixer           Mixer (S-64, decision 81): the optional mixer for the microphone, games, other apps, alerts and music
 *   #music...        Music (S-M01 to S-M18, decision 94): its tabs and the player along the bottom of the page
 *                    (music/music-app.tsx; its pages are MUSIC_PAGES in music/music-format.ts)
 * Anything else opens Home.
 */
import { spell, type Crumb, type IconName } from "@showsteward/ui";
import { animationTitle, movedAnimationRoute } from "../animations/animation-routes.js";
import { serviceOf } from "../donations/donations-format.js";
import { chatFiltersPageOf, FILTERS } from "../chat-filters/chat-filters-format.js";
import { themeRouteOf } from "../overlays/look-routes.js";
import { DONATION_PROVIDER_WORDS } from "@showsteward/protocol";

export type StudioRoute =
  | "home"
  | "features"
  | "appearance"
  | "alerts"
  | "commands"
  | "sounds"
  | "automation"
  | "assistants"
  | "counters"
  | "quotes"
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

/** The Look group's overlay pages: S-O01 themes, S-O02 layouts with every widget's settings (S-O03), and S-O80 game layouts. */
export type OverlayRoute = "overlay-themes" | "overlay-layout" | "game-layouts";
export const OVERLAY_ROUTES: readonly OverlayRoute[] = ["overlay-themes", "overlay-layout", "game-layouts"];

/** The App group's pages (S-02, S-20, S-23, S-25, S-24). */
export type AppRoute = "general" | "hotkeys" | "diagnostics" | "import-export" | "about";
const APP_ROUTES: readonly AppRoute[] = ["general", "hotkeys", "diagnostics", "import-export", "about"];

export const LATER = "comes in a later version";

/** S-18, the second tab of Alerts: how alerts, commands, sounds and chat messages wait for each other. */
export const TAKING_TURNS = "#alerts/taking-turns";

/** The address a page has now, for one from before it moved: a link in a chat, a window remembered from the last start. */
export function addressNow(hash: string): string {
  // Decision 93: Overlay layouts shows what the preview did, with its Send buttons.
  if (/^#overlay-preview(\/|$)/.test(hash)) return hash.replace("#overlay-preview", "#overlay-layout");
  // Decision 99: the backups are on Backups and moving, and ad breaks on Warnings.
  const backups = /^#general\/((?:backups|scheduled-backups|restore-whole)(?:\/.*)?)$/.exec(hash);
  if (backups) return `#import-export/${backups[1]!}`;
  if (hash === "#twitch/ad-breaks") return "#warnings/ad-breaks";
  // Decision 99: Queues is a tab of Alerts.
  if (isQueues(hash)) return TAKING_TURNS;
  // Decision 99: the Now playing card is set up with its widget.
  if (/^#music\/display(\/|$)/.test(hash)) return "#overlay-layout/-/now-playing";
  return movedWidgetRoute(hash) ?? movedAnimationRoute(hash) ?? hash;
}

/** Decision 97: #widgets/<widget>, #widgets/<layout>/<widget> and #widgets/<layout>/- are in Overlay layouts. */
function movedWidgetRoute(hash: string): string | null {
  const [page, ...parts] = hash.split("/");
  if (page !== "#widgets") return null;
  const [layout, widget] = parts.length > 1 ? [parts[0] || "-", parts[1]] : ["-", parts[0]];
  if (widget && widget !== "-") return `#overlay-layout/${layout}/${widget}`;
  return layout === "-" ? "#overlay-layout" : `#overlay-layout/${layout}`;
}

const isQueues = (hash: string): boolean => hash === "#queues" || hash.startsWith("#queues/");

export function studioRouteOf(hash: string): StudioRoute {
  // Views became layouts (decision record 47): a link or a window remembered from before opens them.
  if (hash === "#views" || hash.startsWith("#views/")) return "overlay-layout";
  if (isQueues(hash)) return "alerts";
  for (const route of [
    "home",
    "features",
    "appearance",
    "alerts",
    "commands",
    "sounds",
    "automation",
    "assistants",
    "counters",
    "quotes",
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

/** What the title bar names, from the route and the names of the things on show. */
export interface TitleLookups {
  /** "Cheer" for an alert's id, if it is known. */
  alertLabel: (id: string) => string | undefined;
  /** "hype" for a command's id, if it is known. */
  commandName: (id: string) => string | undefined;
  /** "Marquee · Follow (mine)" for an animation's id, if it is known. */
  animationName?: (id: string) => string | undefined;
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

const decode = (part: string): string => {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
};

/**
 * What the title bar names: "Studio · " and the page, every Studio page (decision 62, UX-032), with a path below
 * a sidebar entry: "Studio · Alerts · Cheer", "Studio · Commands · !hype", "Studio · Chat filters · Links",
 * "Studio · Integrations · Ko-fi". An animation's page has the animation's name.
 */
export function studioTitle(hash: string, lookups: TitleLookups): string {
  const route = studioRouteOf(hash);
  const animation = animationTitle(hash, (id) => lookups.animationName?.(id));
  if (animation) return `Studio · ${animation}`;
  // Music's tabs are "Studio · Music"; a page below them names itself.
  if (route === "music") {
    const below = MUSIC_TITLES[hash.split("/")[1] ?? ""];
    return below ? `Studio · Music · ${below}` : "Studio · Music";
  }
  // Inside a theme: the page's own heading says which one.
  if (themeRouteOf(hash)) return "Studio · Theme";
  const page = `Studio · ${entryLabelOf(route)}`;
  const parts = hash.split("/").slice(1).map(decode);
  const under = (name: string | undefined): string => (name ? `${page} · ${name}` : page);
  switch (route) {
    case "import-export":
      // S-30: "Studio · Backups and moving · From Firebot".
      return under(BACKUPS_TITLES[parts[0] ?? ""]);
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
    case "giveaways":
      return under(parts[0] === "new" ? "New giveaway" : undefined);
    case "about":
      return under(parts[0] === "notices" ? spell("Licences and notices") : undefined);
    case "alerts":
      // Before the plain list: "#queues" has nothing after a slash and is still this tab.
      if (addressNow(hash) === TAKING_TURNS) return under("Taking turns");
      if (!parts[0]) return page;
      return under(parts[1] === "variations" ? "Sizes" : lookups.alertLabel(parts[0]));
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

const BACKUPS_TITLES: Partial<Record<string, string>> = {
  firebot: "From Firebot",
  v1: "From Intermission V1",
  last: "What came across",
  backups: "Restore from a backup",
  "restore-whole": "Restore a whole backup",
};

const MUSIC_TITLES: Partial<Record<string, string>> = {
  missing: "Missing files",
  excluded: "Excluded",
  favourites: "Favourites",
  "connect-plex": "Connect Plex",
};

const maybe = <T, U>(value: T | undefined, then: (value: T) => U): U | undefined => (value === undefined ? undefined : then(value));

/** The words the menu gives a route ("Channel rewards"), for the title bar and the crumbs. */
export function entryLabelOf(route: StudioRoute): string {
  for (const { entries } of STUDIO_SIDEBAR) {
    const entry = entries.find((e) => e.route === route);
    if (entry) return entry.label;
  }
  return route === "features" ? "Features" : "Home";
}

/**
 * The path of a page below a menu entry, for its Back bar (decisions 62 and 94): the entry (a link), then what follows
 * down to this page, in the menu's words: studioCrumbs("integrations", { label: "Ko-fi" }) is Integrations › Ko-fi. The
 * menu's group is no part of it, as it is no page. A page the menu opens itself has none. A crumb that is somebody's own
 * name (a wheel's, a reward's) carries `asWritten`, so its spelling is left.
 */
export function studioCrumbs(route: StudioRoute, ...below: readonly Crumb[]): Crumb[] {
  const entry = STUDIO_SIDEBAR.flatMap(({ entries }) => entries).find((e) => e.route === route);
  return entry ? [{ label: entry.label, href: `#${route}` }, ...below] : [...below];
}

/**
 * The page box a route's page sits in (decisions 62 and 98): "settings" (--page-w, 1,040 px) for settings and list
 * pages, "wide" (--page-w-wide, 1,400 px) for a page with a side column, "full" for canvases, wide tables and the
 * editors, which set their own widths. Groups in <PageColumns> make the first two wider, with a column more, as there is room.
 */
export type PageWidth = "settings" | "wide" | "full";

export function pageWidthOf(hash: string): PageWidth {
  const route = studioRouteOf(hash);
  const parts = hash.split("/").slice(1).filter(Boolean);
  switch (route) {
    // The editors (S-10, S-11, S-13, S-15, S-17, S-22, S-28, S-29, S-57, S-63) and Make your own voice (S-32).
    case "alerts":
      return parts[0] && addressNow(hash) !== TAKING_TURNS ? "full" : "settings";
    case "commands":
    case "rewards":
    case "counters":
      return parts[0] ? "full" : "settings";
    case "automation":
      return parts[0] === "rule" && parts[1] ? "full" : "settings";
    case "read-aloud":
      return parts[0] === "make" ? "full" : "settings";
    case "decks":
      return parts[0] === "layout" ? "full" : "settings";
    case "giveaways":
      return parts[0] && parts[0] !== "history" && parts[0] !== "settings" ? "full" : "settings";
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
    case "overlay-layout":
    case "music":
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
}

/** S-01's groups (decision 97). Home's has no heading: its one page is at the top of the menu. */
export type StudioGroup = "Home" | "Alerts and chat" | "Sound" | "Viewers and games" | "Your show" | "Safety" | "Look" | "Connections" | "App";

/**
 * S-01's menu, group by group, in its order (decision 97): every page there is. Which of them the menu shows is the
 * streamer's choice (decision 85; features-format.ts).
 */
export const STUDIO_SIDEBAR: readonly { group: StudioGroup; entries: readonly SidebarEntry[] }[] = [
  {
    group: "Home",
    entries: [{ label: "Home", icon: "home", route: "home" }],
  },
  {
    group: "Alerts and chat",
    entries: [
      { label: "Alerts", icon: "bell", route: "alerts" },
      { label: "Commands", icon: "command", route: "commands" },
      { label: "Channel rewards", icon: "award", route: "rewards" },
      { label: "Automation", icon: "zap", route: "automation" },
      { label: "Counters", icon: "hash", route: "counters" },
      { label: "Quotes", icon: "quote", route: "quotes" },
    ],
  },
  {
    group: "Sound",
    entries: [
      { label: "Music", icon: "music", route: "music" },
      { label: "Mixer", icon: "sliders", route: "mixer" },
      { label: "Sounds", icon: "volume", route: "sounds" },
      { label: "Read aloud", icon: "mic", route: "read-aloud" },
    ],
  },
  {
    group: "Viewers and games",
    entries: [
      { label: "Viewers", icon: "users", route: "regulars" },
      { label: "Viewer points", icon: "coin", route: "viewer-points" },
      { label: "Games", icon: "dice", route: "games" },
      { label: "Wheels", icon: "repeat", route: "wheels" },
      { label: "Giveaways", icon: "gift", route: "giveaways" },
    ],
  },
  {
    group: "Your show",
    entries: [
      { label: "Running order", icon: "flag", route: "running-order" },
      { label: "Schedule", icon: "calendar", route: "schedule" },
      { label: "Raid welcome", icon: "send", route: "raid-welcome" },
      { label: "Recaps", icon: "history", route: "recaps" },
    ],
  },
  {
    group: "Safety",
    entries: [
      { label: "Chat filters", icon: "shield", route: "chat-filters" },
      { label: "Warnings", icon: "alert", route: "warnings" },
      { label: "Panic button", icon: "siren", route: "panic-button" },
      { label: "Mod view", icon: "eye", route: "mod-view" },
    ],
  },
  {
    group: "Look",
    entries: [
      { label: "Themes", icon: "palette", route: "overlay-themes" },
      { label: "Overlay layouts", icon: "layers", route: "overlay-layout" },
      { label: "Game layouts", icon: "gamepad", route: "game-layouts" },
    ],
  },
  {
    group: "Connections",
    entries: [
      { label: "Twitch", icon: "tv", route: "twitch" },
      { label: "OBS", icon: "obs", route: "obs" },
      { label: "Integrations", icon: "plug", route: "integrations" },
      { label: "Decks", icon: "grid", route: "decks" },
      { label: "AI assistants", icon: "sparkle", route: "assistants" },
    ],
  },
  {
    group: "App",
    entries: [
      { label: "General", icon: "settings", route: "general" },
      { label: "Appearance", icon: "sun", route: "appearance" },
      { label: "Hotkeys", icon: "keyboard", route: "hotkeys" },
      { label: "Backups and moving", icon: "package", route: "import-export" },
      { label: "Diagnostics", icon: "cpu", route: "diagnostics" },
      { label: "About and support", icon: "heart", route: "about" },
    ],
  },
];
