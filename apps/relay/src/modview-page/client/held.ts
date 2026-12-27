/**
 * MV-09: a change prepared while ShowSteward is closed. Sealed for the channel's key alone (only the streamer's
 * ShowSteward can read it) with this device's own key, so the streamer's ShowSteward can tell this device made it;
 * and what the mod's own page shows of it ("Punishments: add "Speak only in rhymes"") sealed for this device alone.
 * The relay sees neither.
 */
import { sealFor, sealFrom, type ModKeyPair } from "@showsteward/protocol/modview-crypto";
import {
  MODVIEW_SEAL,
  modHeldInsideSchema,
  mvHeldPutSchema,
  type ModAction,
  type ModCopy,
  type ModHeldInside,
  type MvHeldPut,
} from "@showsteward/protocol/modview";
import { num, plural } from "./words.js";

const quoted = (text: string): string => `"${text}"`;
const list = (parts: string[]): string => (parts.length <= 1 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)!}`);

/** What a held change is, in a line: "<name>: <what>" (the part before ": " is shown in bold). */
export function heldWords(action: ModAction, copy: ModCopy | null): string {
  switch (action.type) {
    case "wheels.save": {
      const before = copy?.wheels?.find((wheel) => wheel.id === action.wheel.id);
      if (!before) return `${action.wheel.name}: a new wheel with ${plural(action.wheel.choices.length, "choice", "choices")}`;
      const was = new Set(before.choices.map((choice) => choice.text));
      const now = new Set(action.wheel.choices.map((choice) => choice.text));
      const parts: string[] = [];
      if (before.name !== action.wheel.name) parts.push(`rename to ${quoted(action.wheel.name)}`);
      const added = action.wheel.choices.filter((choice) => !was.has(choice.text)).map((choice) => quoted(choice.text));
      const removed = before.choices.filter((choice) => !now.has(choice.text)).map((choice) => quoted(choice.text));
      if (added.length > 0) parts.push(`add ${list(added)}`);
      if (removed.length > 0) parts.push(`remove ${list(removed)}`);
      const shares = action.wheel.choices.some((choice) => {
        const old = before.choices.find((other) => other.text === choice.text);
        return old !== undefined && old.share !== choice.share;
      });
      if (shares) parts.push("change shares");
      if (before.on !== action.wheel.on) parts.push(action.wheel.on ? "switch on" : "switch off");
      return `${before.name}: ${parts.length > 0 ? parts.join(", ") : "save as it is"}`;
    }
    case "wheels.setOn": {
      const wheel = copy?.wheels?.find((each) => each.id === action.wheelId);
      return `${wheel?.name ?? "A wheel"}: ${action.on ? "switch on" : "switch off"}`;
    }
    case "games.save": {
      const before = copy?.games?.games;
      const changed = (["slots", "heist", "duel"] as const).filter((game) => !before || JSON.stringify(before[game]) !== JSON.stringify(action.games[game]));
      const names = { slots: "Slots", heist: "Heist", duel: "Duel" } as const;
      return `Games: ${changed.length > 0 ? `new settings for ${list(changed.map((game) => names[game]))}` : "save as they are"}`;
    }
    case "rewards.save": {
      const before = copy?.rewards?.find((reward) => reward.id === action.reward.id);
      if (!before) return `${action.reward.title}: a new reward for ${num(action.reward.cost)}`;
      const parts: string[] = [];
      if (before.title !== action.reward.title) parts.push(`rename to ${quoted(action.reward.title)}`);
      if (before.cost !== action.reward.cost) parts.push(`cost ${num(before.cost)} to ${num(action.reward.cost)}`);
      if (before.prompt !== action.reward.prompt) parts.push("new words for viewers");
      if (before.cooldownSeconds !== action.reward.cooldownSeconds) parts.push("a new wait");
      if (before.userInput !== action.reward.userInput) parts.push(action.reward.userInput ? "asks viewers for text" : "asks for no text");
      if (before.paused !== action.reward.paused) parts.push(action.reward.paused ? "pause" : "resume");
      if (before.enabled !== action.reward.enabled) parts.push(action.reward.enabled ? "switch on" : "switch off");
      return `${before.title}: ${parts.length > 0 ? parts.join(", ") : "save as it is"}`;
    }
    case "rewards.setPaused": {
      const reward = copy?.rewards?.find((each) => each.id === action.rewardId);
      return `${reward?.title ?? "A reward"}: ${action.paused ? "pause" : "resume"}`;
    }
    case "giveaways.save": {
      const after = action.giveaway;
      const before = copy?.giveaways?.find((each) => each.id === after.id);
      if (!before) return `${after.name}: a new giveaway${after.prize === "" ? "" : ` for ${quoted(after.prize)}`}`;
      const parts: string[] = [];
      const differs = (a: unknown, b: unknown): boolean => JSON.stringify(a) !== JSON.stringify(b);
      if (before.name !== after.name) parts.push(`rename to ${quoted(after.name)}`);
      if (before.prize !== after.prize) parts.push(after.prize === "" ? "no prize named" : `the prize ${quoted(after.prize)}`);
      if (before.how !== after.how) parts.push("new words on how the winner gets it");
      if (differs(before.enter, after.enter)) parts.push("new ways to enter");
      if (differs(before.who, after.who)) parts.push("new rules on who can enter");
      if (differs(before.timer, after.timer)) parts.push("a new timer");
      if (differs(before.winners, after.winners)) parts.push("new winner settings");
      if (before.lineSet !== after.lineSet || differs(before.lines ?? {}, after.lines ?? {})) parts.push("new chat lines");
      return `${before.name}: ${parts.length > 0 ? parts.join(", ") : "save as it is"}`;
    }
    case "points.change": {
      const currency = copy?.points?.currency ?? "points";
      const amount = `${action.amount > 0 ? "add" : "take away"} ${num(Math.abs(action.amount))} ${currency}`;
      return `${action.viewer.login}: ${amount}${action.reason === "" ? "" : `, ${quoted(action.reason)}`}`;
    }
    default:
      return action.type;
  }
}

/** The body of POST /v1/mods/held: the change sealed for the channel by this device, and its line sealed for this device. */
export async function sealHeld(options: {
  id: string;
  channel: string;
  userId: string;
  channelPublicKey: string;
  device: ModKeyPair;
  action: ModAction;
  copy: ModCopy;
  now: number;
}): Promise<MvHeldPut> {
  const inside: ModHeldInside = modHeldInsideSchema.parse({
    id: options.id,
    userId: options.userId,
    at: options.now,
    action: options.action,
    copyAt: options.copy.at,
  });
  const sealed = await sealFrom(options.device, options.channelPublicKey, `${MODVIEW_SEAL.held}${options.channel}`, inside);
  const mine = await sealFor(options.device.publicKey, `${MODVIEW_SEAL.mine}${options.channel} ${options.userId}`, {
    words: heldWords(options.action, options.copy).slice(0, 600),
    at: options.now,
  });
  return mvHeldPutSchema.parse({ id: options.id, sealed, mine });
}
