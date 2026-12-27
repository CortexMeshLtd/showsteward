/** Wording for Twitch sign-in states (tasks 2.1 and 2.2). Pure. */
import { spell } from "@showsteward/ui";
import type { TwitchConnectionState, TwitchFeature, TwitchSlotState } from "@showsteward/protocol";
import { timeOfDay } from "../clock.js";

/**
 * The only link the card opens: Twitch's https activation page. The protocol schema already
 * checks this on arrival (isTwitchActivationUrl); pages cannot load protocol code, so the same
 * rule is repeated here before anything becomes a link.
 */
export function isActivationLink(url: string): boolean {
  return url.length <= 500 && /^https:\/\/(www\.)?twitch\.tv\/activate(\?[A-Za-z0-9\-._~%=&+]*)?$/.test(url);
}

/** Features in the words a streamer uses. */
export const FEATURE_WORDS: Readonly<Record<TwitchFeature, string>> = {
  "chat-read": "reading chat",
  "chat-send": "sending chat messages",
  alerts: "alerts",
  chatters: "who is in chat",
  moderation: "moderation",
  vips: "VIPs and moderators",
  raids: "raids",
  ads: "ads",
  rewards: "channel point rewards",
  shoutouts: "shout-outs",
  automod: "AutoMod's held messages",
  "stream-info": "stream info",
  clips: "clips",
  goals: "creator goals",
  "shield-mode": "shield mode",
  polls: "polls and predictions",
  "blocked-terms": "blocked terms",
  "blocked-terms-manage": "changing blocked words",
  "automod-settings": "AutoMod's level",
  charity: "charity donations",
  schedule: "changing your schedule",
  "mod-view": "your mods, for the mod view",
  "moderated-channels": "the channels you mod for",
};

/** "a, b and c". */
export function listWords(words: readonly string[]): string {
  if (words.length <= 1) return words.join("");
  return `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}

/** What one slot's part of the card shows. `action`: the one main button. */
export interface TwitchSlotLook {
  title: string;
  text: string;
  tone: "neutral" | "good" | "warn";
  action: { kind: "connect" | "sign-out"; label: string } | null;
  /** A code to approve on Twitch, with its link; null when no sign-in is waiting. */
  code: { userCode: string; link: string; note: string } | null;
}

const hoursMinutes = (epochMs: number): string => timeOfDay(epochMs);

export function twitchSlotLook(state: TwitchSlotState): TwitchSlotLook {
  const bot = state.slot === "bot";
  const sign = state.signIn;
  const code =
    sign && isActivationLink(sign.verificationUri)
      ? {
          userCode: sign.userCode,
          link: sign.verificationUri,
          note: `Waiting for you to approve on Twitch. The code works until ${hoursMinutes(sign.expiresAt)}.`,
        }
      : null;
  const name = state.account?.displayName ?? "";

  switch (state.status) {
    case "signed-out":
      return {
        title: bot ? "No bot account" : "Not connected",
        text:
          state.reason ??
          (bot
            ? "Optional. Connect a second Twitch account and ShowSteward's automatic chat messages come from it instead of your own."
            : "Connect your Twitch channel so ShowSteward can read chat and show alerts."),
        tone: state.reason ? "warn" : "neutral",
        action: { kind: "connect", label: bot ? "Connect bot account" : "Connect Twitch" },
        code: null,
      };
    case "awaiting-approval":
      return {
        title: "Enter this code on Twitch",
        text: spell("Type the code on twitch.tv/activate and press Authorise."),
        tone: "neutral",
        action: null,
        code,
      };
    case "needs-sign-in":
      return {
        title: bot ? `Sign in to the bot account (${name}) again` : `Sign in to Twitch again as ${name}`,
        text: bot ? `${state.reason ?? ""} Until then, automatic chat messages come from your own account.`.trim() : (state.reason ?? ""),
        tone: "warn",
        action: { kind: "connect", label: "Sign in again" },
        code: null,
      };
    case "signed-in": {
      const ready = state.granted.map((f) => FEATURE_WORDS[f]);
      const text = bot
        ? `ShowSteward's automatic chat messages are sent from this account.${state.reason ? ` ${state.reason}` : ""}`
        : `${ready.length > 0 ? `Ready for ${listWords(ready)}.` : "Twitch has not given ShowSteward the permissions it needs yet."}${state.reason ? ` ${state.reason}` : ""}`;
      return { title: bot ? `Bot account: ${name}` : `Connected as ${name}`, text, tone: "good", action: { kind: "sign-out", label: "Sign out" }, code };
    }
  }
}

/** The live events line under the channel account (task 2.2). `addFeatures`: permissions to offer. */
export interface LiveEventsLook {
  label: string;
  detail: string;
  tone: "neutral" | "good" | "warn";
  addFeatures: TwitchFeature[];
}

const kindsNeed = (n: number): string => (n === 1 ? "1 kind needs" : `${n} kinds need`);

/** null while the connection is off (not signed in): the card already says so. */
export function liveEventsLook(state: TwitchConnectionState): LiveEventsLook | null {
  if (state.state === "off") return null;
  const addFeatures = [...new Set(state.skipped.flatMap((s) => (s.feature ? [s.feature] : [])))];
  const waiting = state.skipped.filter((s) => s.feature).length;
  const refused = state.skipped.length - waiting;
  const notes: string[] = [];
  if (waiting > 0) notes.push(`${kindsNeed(waiting)} permission for ${listWords(addFeatures.map((f) => FEATURE_WORDS[f]))}.`);
  if (refused > 0) notes.push(`Twitch turned down ${refused === 1 ? "1 kind" : `${refused} kinds`}.`);
  const detail = notes.join(" ");
  const n = state.active.length;
  switch (state.state) {
    case "connected":
      return { label: `Live events: connected, ${n} ${n === 1 ? "kind" : "kinds"}`, detail, tone: notes.length > 0 ? "warn" : "good", addFeatures };
    case "connecting":
      return { label: "Live events: connecting", detail, tone: "neutral", addFeatures };
    case "reconnecting":
      return { label: "Live events: reconnecting", detail: state.reason ?? "", tone: "warn", addFeatures };
    case "idle":
      return { label: "Live events: waiting", detail: detail || (state.reason ?? ""), tone: addFeatures.length > 0 ? "warn" : "neutral", addFeatures };
  }
}
