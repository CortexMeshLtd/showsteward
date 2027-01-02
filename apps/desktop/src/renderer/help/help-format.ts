/**
 * X-10, the troubleshooting guide: the problems streamers hit most, each with its steps (the
 * approved drawing's words, docs/v2/mockups/states.html#X-10), the Diagnostics checks (S-23, the
 * Core's health checks) that "Run the check for me" runs for it, the search over them, and the
 * wording of a check's result: working, needs a look or not set up. Pure, so it is tested alone.
 * Everything here is in the app, so the guide works without the internet.
 */
import type { HealthCheckReport, HealthReport, MusicRouting, RemoteApiState } from "@showsteward/protocol";
import type { IconName } from "@showsteward/ui";
import { REMOVED_TEXT, silentSceneNames } from "../states/music-source-format.js";

/** One step: the bold part, then the rest of the sentence. */
export interface HelpStep {
  lead: string;
  text: string;
}

/** Facts read apart from the health checks, because a step names them: ShowSteward Music in OBS, and the web deck switched on. */
export type HelpExtra = "music-source" | "web-deck";

export interface HelpTopic {
  id: "alerts" | "music" | "chat" | "kofi" | "deck";
  icon: IconName;
  title: string;
  steps: readonly HelpStep[];
  /** The Diagnostics checks it runs, by the names the Core registers them under (core app/core.ts). */
  checks: readonly string[];
  extra?: HelpExtra;
  /** The result dialog's title, while and after it checks. */
  checking: string;
  /** A second button beside "Run the check for me": a Studio page. */
  link?: { label: string; route: string };
  /** Words a streamer might type for it, beyond those in its title and steps. */
  words: string;
}

export const HELP_TOPICS: readonly HelpTopic[] = [
  {
    id: "alerts",
    icon: "bell",
    title: "My alerts don't show in OBS",
    steps: [
      { lead: "Check OBS is connected.", text: 'The pill at the top of the dashboard should say "All good". If it says OBS, click it.' },
      {
        lead: "Check the scene has an overlay.",
        text: "Each overlay layout has its own source, named \"ShowSteward Overlay:\" and the layout's name. Look for one in the Sources list of the scene you are showing. If there isn't one, give the scene a layout in Overlay layouts.",
      },
      { lead: "Check it isn't hidden.", text: "The eye icon next to that source in OBS should be on, and the source should sit above your game capture." },
      {
        lead: "Send a test.",
        text: "Press Test on the dashboard. You should see a follow alert in the OBS preview within two seconds. It plays in the scene on air, so in Studio Mode look at Program, not Preview.",
      },
    ],
    checks: ["OBS", "overlay in OBS", "overlay", "overlay layout", "alert queue"],
    checking: "Checking your alerts",
    link: { label: "The source is missing", route: "#obs" },
    words: "alert alerts overlay obs source scene browser show showing shown see seen test follow sub raid cheer animation picture",
  },
  {
    id: "music",
    icon: "volume",
    title: "Music plays but viewers can't hear it",
    steps: [
      { lead: 'Find "ShowSteward Music" in the OBS mixer.', text: "Its meter should move while a track plays." },
      { lead: "Check it isn't muted or turned right down.", text: "Around −12 dB is a good starting point under your voice." },
      { lead: "Check the source is in the scene you are showing.", text: "Music only reaches the stream from scenes that contain it." },
    ],
    checks: ["OBS", "music"],
    extra: "music-source",
    checking: "Checking ShowSteward Music",
    words: "music sound sounds audio hear heard hearing song songs track tracks volume mixer mute muted quiet silent loud",
  },
  {
    id: "chat",
    icon: "chat",
    title: "Chat isn't updating",
    steps: [
      { lead: "Look at the health pill.", text: "If it mentions Twitch, ShowSteward is already trying to reconnect." },
      { lead: "Check your internet connection", text: "by opening twitch.tv in a browser." },
      { lead: "Sign in again", text: "if ShowSteward asks. It takes about a minute." },
    ],
    checks: ["twitch", "chat", "live events"],
    checking: "Checking the Twitch connection",
    words: "chat twitch message messages update updating updates stuck frozen connection connected internet sign signed login",
  },
  {
    id: "kofi",
    icon: "dollar",
    title: "Ko-fi donations don't appear",
    steps: [
      { lead: "Check the link is in Ko-fi.", text: "On Ko-fi, under More, then API, your ShowSteward link should be in the box called Webhook URL." },
      { lead: "Send a test from Ko-fi.", text: "The same Ko-fi page has a test button for donations. An alert should appear here within a few seconds." },
      { lead: "Wait if ShowSteward was closed.", text: "Donations made while it was closed are held for up to 72 hours and arrive when you open it." },
    ],
    checks: ["Ko-fi relay"],
    checking: "Checking the Ko-fi link",
    words: "kofi ko-fi donation donations donate tip tips money relay webhook webhooks",
  },
  {
    id: "deck",
    icon: "phone",
    title: "My phone can't find the deck",
    steps: [
      { lead: "Check the web deck is switched on", text: "in Studio, under Decks. It is off until you turn it on." },
      { lead: "Put the phone on the same Wi-Fi as this computer.", text: "Guest networks and mobile data will not reach it." },
      { lead: "Scan the QR code again.", text: 'If Windows asks about the firewall, choose "Allow" for private networks.' },
    ],
    checks: ["remote controls"],
    extra: "web-deck",
    checking: "Checking the web deck",
    words: "phone deck decks tablet mobile ipad qr code wifi wi-fi network firewall pair pairing",
  },
];

/** The last row: not a fault, so it has no steps; it goes to Channel rewards, which says why (X-12). */
export const REWARDS_ROW = {
  title: "I can't make channel point rewards",
  link: "See why",
  route: "#rewards",
  words: "channel point points reward rewards redeem redemption affiliate partner",
} as const;

// ------------------------------------------------------------ search

/** Words too common to tell the problems apart. */
const COMMON = new Set(
  "a an and are as at be but can cant can't do does doesnt doesn't dont don't for from get got have i i'm im in is isnt isn't it its it's my no not of on or the there this to up when why with won't wont".split(
    " ",
  ),
);

/** The words of a search, lower case, without the common ones. */
export function searchWords(search: string): string[] {
  return search
    .toLowerCase()
    .split(/[^a-z0-9'-]+/)
    .map((w) => w.replace(/^['-]+|['-]+$/g, ""))
    .filter((w) => w.length > 1 && !COMMON.has(w));
}

const textOf = (topic: HelpTopic): string => [topic.title, ...topic.steps.flatMap((s) => [s.lead, s.text]), topic.words].join(" ").toLowerCase();

/** How many of the words a text has, each matched at the start of one of its words ("alert" finds "alerts"). */
function score(text: string, words: readonly string[]): number {
  const own = text.split(/[^a-z0-9'-]+/);
  return words.filter((w) => own.some((o) => o.startsWith(w))).length;
}

/**
 * The problems a search matches, best first (a word in a problem's title counts twice; ties keep the
 * guide's order); every one when the search has no telling words. `rewards`: whether the rewards row
 * matches too.
 */
export function matchTopics(search: string): { topics: HelpTopic[]; rewards: boolean } {
  const words = searchWords(search);
  if (words.length === 0) return { topics: [...HELP_TOPICS], rewards: true };
  const scored = HELP_TOPICS.map((topic, i) => ({ topic, i, n: score(textOf(topic), words) + score(topic.title.toLowerCase(), words) })).filter((s) => s.n > 0);
  scored.sort((a, b) => b.n - a.n || a.i - b.i);
  return { topics: scored.map((s) => s.topic), rewards: score(`${REWARDS_ROW.title} ${REWARDS_ROW.words}`.toLowerCase(), words) > 0 };
}

// ------------------------------------------------------------ a check's result

/** What a check says, in the guide's three words. */
export type HelpLook = "working" | "look" | "not-set-up";

export const HELP_LOOK: Readonly<Record<HelpLook, { word: string; tone: "good" | "warn" | undefined; icon: IconName }>> = {
  working: { word: "Working", tone: "good", icon: "check" },
  look: { word: "Needs a look", tone: "warn", icon: "alert" },
  "not-set-up": { word: "Not set up", tone: undefined, icon: "minus" },
};

/** A health check's state in the guide's words. Every state has one, so a new state can't be left out. */
const STATE_LOOK: Readonly<Record<HealthCheckReport["state"], HelpLook>> = {
  ok: "working",
  // Not set up, switched off, OBS closed while offline, or not checked yet (decision 62): grey, said in the chip as Diagnostics says it.
  off: "not-set-up",
  degraded: "look",
  failed: "look",
};

/** One line of the result. `check`: the health check it came from (for Fix), absent for the facts of HelpExtra. */
export interface HelpLine {
  title: string;
  look: HelpLook;
  reason: string | null;
  check?: HealthCheckReport;
}

/** "Overlay in OBS" from "overlay in OBS": the names the Core gives its checks, as Diagnostics shows them. */
const titleOf = (name: string): string => name.charAt(0).toUpperCase() + name.slice(1);

/** The lines for a topic's checks, in the topic's order; a check this copy of ShowSteward doesn't run is left out. */
export function checkLines(topic: HelpTopic, report: Pick<HealthReport, "checks">): HelpLine[] {
  return topic.checks.flatMap((name) => {
    const check = report.checks.find((c) => c.name === name);
    // A check with nothing to say comes as "Working" (core diagnostics/health.ts): the chip says that already.
    const reason = check && check.reason !== "" && check.reason !== "Working" ? check.reason : null;
    return check ? [{ title: titleOf(check.name), look: STATE_LOOK[check.state], reason, check }] : [];
  });
}

const list = (names: readonly string[]): string => names.join(", ").replace(/, ([^,]*)$/, " and $1");

/** "ShowSteward Music" in OBS, as the music page and the dashboard's warning read it (music.getRouting). */
export function musicSourceLine(routing: Pick<MusicRouting, "source" | "missingScenes" | "leftOut" | "removed">): HelpLine {
  const title = '"ShowSteward Music" in OBS';
  const silent = silentSceneNames(routing);
  switch (routing.source) {
    case "connected":
    case "in-obs":
      return {
        title,
        look: "working",
        reason: silent.length > 0 ? `It isn't in ${list(silent.map((s) => `"${s}"`))}, so music isn't heard there.` : null,
      };
    case "missing":
      return { title, look: "look", reason: routing.removed ? REMOVED_TEXT : "It is missing from OBS. Music can't reach your stream until it's back." };
    case "unknown":
      return { title, look: "look", reason: "OBS isn't connected, so ShowSteward can't see it." };
  }
}

/** The web deck's switch, as Decks (S-21) shows it (remote.get). */
export function webDeckLine(state: Pick<RemoteApiState, "lan">): HelpLine {
  return state.lan.enabled
    ? { title: "Web deck", look: "working", reason: state.lan.port ? `It is on, on port ${state.lan.port}.` : "It is on." }
    : { title: "Web deck", look: "not-set-up", reason: "It is off. Switch it on in Studio, under Decks." };
}

/** The sentence under the lines. */
export function resultSummary(lines: readonly HelpLine[]): string {
  if (lines.length === 0) return "ShowSteward has no check for this. The steps above are the way to find it.";
  const looks = lines.filter((l) => l.look === "look");
  if (looks.length === 1) return `Found it. ${looks[0]!.reason ?? `${looks[0]!.title} needs a look.`}`;
  if (looks.length > 1) return `${looks.length} things need a look. Start with the first.`;
  const notSetUp = lines.filter((l) => l.look === "not-set-up").map((l) => l.title);
  if (notSetUp.length > 0) return `Nothing here is broken. Not set up yet: ${list(notSetUp)}.`;
  return "Everything here is working. If it still goes wrong, work through the steps.";
}
