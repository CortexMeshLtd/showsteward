/**
 * What each step of setup is really set to, in a few words (W-16, W-18). Made from the Core's own state,
 * never from which steps were ticked: a step done last week can have come undone since. Pure, so it is
 * tested alone; use-setup-facts.ts collects the state.
 */
import type {
  AlertsList,
  ChatFiltersState,
  DonationService,
  MusicSource,
  ObsSourceCheck,
  ObsWindowState,
  SetupState,
  SetupStep,
  SwearLevel,
  TwitchAuthState,
} from "@showsteward/protocol";
import { CHAT_FILTER_IDS, musicSourceProblem, overlaySourceProblem, SETUP_STEPS } from "@showsteward/protocol";
import { isConnected, SERVICE_LOOK } from "../donations/donations-format.js";
import { countWords, folderName } from "../music/music-format.js";
import { listWords } from "../overlays/own-themes-format.js";

export interface SetupFact {
  /** "ok": set up and working. "look": set up, but it needs a look. "no": not chosen. "wait": the Core has not said yet. */
  state: "ok" | "look" | "no" | "wait";
  text: string;
}

export const NOT_CHOSEN = "Not chosen";
const ok = (text: string): SetupFact => ({ state: "ok", text });
const look = (text: string): SetupFact => ({ state: "look", text });
const no = (text = NOT_CHOSEN): SetupFact => ({ state: "no", text });
const WAIT: SetupFact = { state: "wait", text: "Looking…" };

type Steps = SetupState["steps"];

/**
 * The steps, for telling "not chosen" from "in use". Somebody who starts setup again has every step to do
 * again, and still uses what they chose in those they had done; all of them once setup was finished.
 */
export function chosenSteps({ status, steps, doneBefore }: Pick<SetupState, "status" | "steps" | "doneBefore">): Steps {
  const chosen = (s: SetupStep): boolean => doneBefore.includes(s) || (status === "finished" && steps[s] === "todo");
  return Object.fromEntries(SETUP_STEPS.map((s) => [s, chosen(s) ? "done" : steps[s]])) as Steps;
}

export function twitchFact(auth: TwitchAuthState | null): SetupFact {
  if (!auth) return WAIT;
  if (!auth.available) return no("Not in this copy of ShowSteward");
  const { status, account } = auth.broadcaster;
  if (status === "signed-in") return ok(account ? `Signed in as ${account.displayName}` : "Signed in");
  if (status === "needs-sign-in") return look("Twitch needs you to sign in again");
  return no();
}

export interface ObsNow {
  obs: ObsWindowState | null;
  sources: ObsSourceCheck | null;
  music: ObsCheck["music"] | null;
  overlayPage: boolean | null;
}

/** `long`: W-16's "33.0.3 · sources in Gameplay, BRB". Otherwise W-18's "Connected · sources added to 3 scenes". Only once "Check OBS" would find nothing wrong. */
export function obsFact({ obs, sources, music, overlayPage }: ObsNow, steps: Steps, long: boolean): SetupFact {
  if (!obs) return WAIT;
  if (obs.status !== "connected") {
    if (steps.obs !== "done" && !obs.foundBefore) return no();
    return look(obs.problem?.code === "not-running" ? "OBS is not open just now" : "OBS is not connected just now");
  }
  if (!sources?.connected || !music || (music.source === "unknown" && !music.problem) || overlayPage === null) return WAIT;
  const scenes = sources.inScenes.map((s) => s.sceneName);
  const start = long && obs.version ? obs.version.obs : "Connected";
  if (!sources.error && scenes.length === 0) return look(`${start} · not added to any scene yet`);
  const problem = obsCheckProblems({ sources, music, overlayPage })[0];
  if (problem) return look(`${start} · ${problem.replace(/\.$/, "")}`);
  if (!long) return ok(`${start} · sources added to ${countWords(scenes.length, "scene")}`);
  const shown = scenes.slice(0, 4);
  const rest = scenes.length - shown.length;
  return ok(`${start} · sources in ${shown.join(", ")}${rest > 0 ? ` and ${rest} more` : ""}`);
}

export function themeFact(name: string | null, steps: Steps): SetupFact {
  if (name === null) return WAIT;
  return steps.theme === "done" ? ok(name) : no(`${NOT_CHOSEN} · ${name} for now`);
}

export function alertsFact(list: Pick<AlertsList, "alerts" | "set" | "enabledCount"> | null, setName: string | null, steps: Steps): SetupFact {
  if (!list) return WAIT;
  const on = `${list.enabledCount} of ${list.alerts.length} switched on`;
  if (steps.alerts !== "done") return no(`${NOT_CHOSEN} · ${on}`);
  return ok(`${list.set === null ? "A mix of sets" : (setName ?? list.set)} · ${on}`);
}

export interface CommandLike {
  name: string;
  enabled: boolean;
  reply: string;
  builtIn?: boolean;
}

const hasAddress = (reply: string): boolean => /\S\.\S{2,}/.test(reply);

/** `linked`: the names of pack commands that say nothing until their link is filled in ("discord", "socials"). */
export function commandsFact(commands: readonly CommandLike[] | null, linked: readonly string[], steps: Steps): SetupFact {
  if (!commands) return WAIT;
  const own = commands.filter((c) => !c.builtIn);
  if (own.length === 0) return steps.commands === "done" ? no("None added") : no();
  const waiting = own.filter((c) => !c.enabled && linked.includes(c.name) && !hasAddress(c.reply)).map((c) => `!${c.name}`);
  const needs = waiting.length === 0 ? "" : ` · ${listWords(waiting)} ${waiting.length === 1 ? "needs your link" : "need your links"}`;
  return ok(`${countWords(own.length, "command")}${needs}`);
}

const STRICT: Readonly<Record<SwearLevel, string>> = {
  strong: "strong swearing",
  everyday: "strong and everyday swearing",
  everything: "every swear word",
};

/** W-26: family friendly and how strict, or the filters switched on by hand in the Studio. */
export function familyFact(state: Pick<ChatFiltersState, "family" | "settings"> | null, steps: Steps): SetupFact {
  if (!state) return WAIT;
  const { family, settings } = state;
  if (family.on) {
    const stuck = family.parts.find((p) => p.status === "failed" && p.reason)?.reason;
    return stuck ? look(`Family friendly · ${stuck}`) : ok(`Family friendly · ${STRICT[settings.swearing.level]} is kept out`);
  }
  const on = CHAT_FILTER_IDS.filter((id) => settings[id].on).length;
  if (on > 0) return ok(`${on} of ${CHAT_FILTER_IDS.length} filters on`);
  return steps.family === "done" ? no("Left as it is") : no();
}

export interface MusicFacts {
  sources: readonly Pick<MusicSource, "provider" | "name" | "tracks" | "status">[] | null;
  plexServer: string | null;
  /** The streamer's own websites, by name. */
  websites: readonly string[];
}

export function musicFact({ sources, plexServer, websites }: MusicFacts, steps: Steps): SetupFact {
  if (!sources) return WAIT;
  const folders = sources.filter((s) => s.provider === "local");
  const plex = sources.filter((s) => s.provider === "plex");
  const parts: string[] = [];
  if (folders.length === 1) parts.push(`"${folderName(folders[0]!.name)}"`);
  else if (folders.length > 1) parts.push(countWords(folders.length, "folder"));
  if (plex.length > 0) parts.push(plexServer ? `Plex "${plexServer}"` : "Plex");
  if (websites.length > 0) parts.push(websites.length > 2 ? countWords(websites.length, "website") : listWords(websites));
  if (parts.length === 0) return steps.music === "done" ? no("None added") : no();
  const from = [...folders, ...plex];
  const tracks = from.reduce((n, s) => n + s.tracks, 0);
  const text = from.length > 0 ? `${listWords(parts)} · ${countWords(tracks, "track")}` : listWords(parts);
  if (from.some((s) => s.status.state === "unreachable")) return look(`${text} · not everything can be reached`);
  return ok(from.some((s) => s.status.state === "scanning") ? `${text} so far` : text);
}

export function donationsFact(services: readonly DonationService[] | null, steps: Steps): SetupFact {
  if (!services) return WAIT;
  const names = services.filter(isConnected).map((s) => SERVICE_LOOK[s.provider].name);
  if (names.length > 0) return ok(listWords(names));
  return steps.donations === "done" ? no("None connected") : no();
}

/** "Show what another app is playing". Null where the computer doesn't offer it: there is nothing to choose. */
export function otherAppFact(state: { available: boolean; on: boolean; follow: readonly { name: string }[] } | null): SetupFact | null {
  if (!state) return WAIT;
  if (!state.available) return null;
  if (!state.on || state.follow.length === 0) return no();
  return ok(listWords(state.follow.map((a) => a.name)));
}

// ---------------------------------------------------------------- how far setup has got

/** The steps counted in "Step 4 of 8" and "3 of 8 steps done": Finish is the end, not a step (decision 62, UX-050). */
export const COUNTED_STEPS: readonly Exclude<SetupStep, "finish">[] = SETUP_STEPS.filter((s): s is Exclude<SetupStep, "finish"> => s !== "finish");

/** Those of them setup asks (decision 85): a step whose page isn't in the Studio's menu is left out. */
export const countedSteps = (leftOut: readonly SetupStep[] = []): readonly Exclude<SetupStep, "finish">[] => COUNTED_STEPS.filter((s) => !leftOut.includes(s));

export const doneCount = (steps: Steps): number => COUNTED_STEPS.filter((s) => steps[s] === "done").length;

/** Minutes each step takes, about. They add up to W-01's "About five minutes". */
const MINUTES: Readonly<Record<SetupStep, number>> = {
  twitch: 1,
  obs: 1,
  theme: 0.5,
  alerts: 0.5,
  commands: 0.25,
  family: 0.25,
  music: 1,
  donations: 0.5,
  finish: 0,
};

/** W-18's "About 3 minutes": the steps still to do, rounded up. */
export function minutesLeft(steps: Steps, leftOut: readonly SetupStep[] = []): string {
  const minutes = SETUP_STEPS.filter((s) => steps[s] === "todo" && !leftOut.includes(s)).reduce((n, s) => n + MINUTES[s], 0);
  return `About ${countWords(Math.max(1, Math.ceil(minutes)), "minute")}`;
}

// ---------------------------------------------------------------- W-03

/** "The code lasts 15 minutes." counting down. */
export function codeLasts(expiresAt: number, now: number): string {
  const minutes = Math.ceil((expiresAt - now) / 60_000);
  if (minutes <= 0) return "The code has run out.";
  return minutes === 1 ? "The code lasts less than a minute." : `The code lasts ${minutes} minutes.`;
}

/** "Chat, alerts and moderation are ready. Channel point rewards are available because you are an Affiliate." Only what Twitch granted. */
export function signedInWords(slot: Pick<TwitchAuthState["broadcaster"], "granted" | "missing" | "broadcasterType">): string {
  const has = (f: (typeof slot.granted)[number]): boolean => slot.granted.includes(f);
  const ready = [has("chat-read") && "chat", has("alerts") && "alerts", has("moderation") && "moderation"].filter((w): w is string => Boolean(w));
  const out: string[] = [];
  if (ready.length > 0) {
    const words = listWords(ready);
    out.push(`${words[0]!.toUpperCase()}${words.slice(1)} ${ready.length === 1 && ready[0] !== "alerts" ? "is" : "are"} ready.`);
  }
  if (has("rewards") && slot.broadcasterType === "affiliate") out.push("Channel point rewards are available because you are an Affiliate.");
  if (has("rewards") && slot.broadcasterType === "partner") out.push("Channel point rewards are available because you are a Partner.");
  if (!has("moderation") && slot.missing.length > 0) out.push("ShowSteward asks for the rest when you first use it.");
  return out.join(" ");
}

// ---------------------------------------------------------------- W-16 "Check OBS"

export interface ObsCheck {
  sources: ObsSourceCheck;
  music: { source: "connected" | "in-obs" | "missing" | "unknown"; scenes: readonly string[]; problem: string | null };
  /** The overlay's page is open and answering. */
  overlayPage: boolean;
}

/** What "Check OBS" found: nothing wrong, or each thing that is, in plain words. */
export function obsCheckProblems({ sources, music, overlayPage }: ObsCheck): string[] {
  const overlay = overlaySourceProblem(sources, overlayPage);
  // Nothing more can be said about an OBS that isn't connected or couldn't be read.
  if (overlay?.code === "not-connected" || overlay?.code === "not-read") return [overlay.text];
  return [overlay, musicSourceProblem(music)].filter((p) => p !== null).map((p) => p.text);
}
