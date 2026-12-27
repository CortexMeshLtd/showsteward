/**
 * What S-A11 ("Use this animation for…", docs/v2/mockups/animation.html) shows, worked out from what
 * the Core sent: one row for each alert (and, folded under it, each of its variations), command,
 * channel point reward (also the ones made on Twitch or by another app, from `rules.channelRewards`)
 * and other rule that plays this animation; what each plays now; what ticking
 * or unticking it would change; the warnings `rules.animationUsage` gives ("Amount would not be
 * shown"); the footer's summary; and the "Used by" chip's links. Pure, so it is tested alone.
 */
import {
  alertType,
  isDonorAlert,
  type Alert,
  type AnyAlertKey,
  type AnimationUsage,
  type ChannelRewards,
  type ChatCommandMessage,
  type VariationBasis,
} from "@showsteward/protocol";
import { rangeWords } from "../../../alerts/alerts-format.js";

/** `#animations/<id>/use`: S-A11 for that animation. */
export const assignRoute = (id: string): string => `#animations/${encodeURIComponent(id)}/use`;

/** The animation S-A11 is open for, or null when the hash is not S-A11. */
export function assignRouteOf(hash: string): string | null {
  const parts = hash.split("/");
  if (parts.length !== 3 || parts[0] !== "#animations" || parts[2] !== "use" || !parts[1]) return null;
  try {
    return decodeURIComponent(parts[1]);
  } catch {
    return null;
  }
}

export type UseSection = "alerts" | "commands" | "rewards" | "other";

/** What a row changes through: the alert's form, the command's form, or the rule itself. */
export type UseTarget =
  | { kind: "alert"; id: string; variation?: number }
  | { kind: "command"; id: string; name: string }
  | { kind: "rule"; id: string }
  /** A reward on Twitch that no rule plays anything for yet: saving makes its rule (`rules.useAnimation` with `reward`). */
  | { kind: "twitch-reward"; id: string; title: string };

export interface UseFit {
  readonly blank: readonly string[];
  readonly notShown: readonly ("amount" | "message")[];
}

export interface UseRow {
  /** "alert:<id>", "alert:<id>:2" (its second variation), "command:<id>", "rule:<id>". */
  readonly key: string;
  readonly section: UseSection;
  readonly target: UseTarget;
  /** "Follow", "1,000 or more bits", "!hype", "Hydrate". */
  readonly title: string;
  /** A variation's alert row's key (it is shown folded under it). */
  readonly parent: string | null;
  /** Animation ids it plays now, in order; empty for none. */
  readonly now: readonly string[];
  /** It plays this animation now. */
  readonly usesThis: boolean;
  /** It cannot be changed here: why, and where it can be. */
  readonly locked: { readonly why: string; readonly href: string; readonly label: string } | null;
  /** Unticking it is not possible: why (shown, and the box is not offered). */
  readonly keep: string | null;
  /** What it goes back to when unticked: an alert's built-in animation, a variation's main one; null for none. */
  readonly backTo: string | null;
  /** A command with a reply (S-A11 "No animation. Replies in chat only"). */
  readonly replies: boolean;
  readonly fit: UseFit | null;
  /** An amount a viewer would miss: "£5.00", "250 bits". */
  readonly example: string | null;
  /** A reward made on Twitch or by another app: what ShowSteward may do with it (shown under it). */
  readonly outside: string | null;
}

export interface UseInput {
  /** `rules.animationUsage` for this animation. */
  usage: AnimationUsage;
  /** Every alert, as `alerts.get` gives it, in S-09's order. */
  alerts: readonly Alert[];
  commands: readonly ChatCommandMessage[];
  /** Every reward on Twitch (`rules.channelRewards`); absent or null when not known. */
  rewards?: ChannelRewards | null;
}

/** What ShowSteward may do with a reward it did not make (Twitch's Get Custom Reward, Update Custom Reward and Update Redemption Status). */
export const OUTSIDE_REWARD = "Made on Twitch or in another app. ShowSteward can play an animation when it is redeemed, but cannot change, pause or refund it.";

/** "Follow" for the built-in Follow alert; the rule's own name for an alert the streamer added and renamed. */
export function alertTitle(alert: Pick<Alert, "type" | "name">): string {
  const label = alertType(alert.type)?.label ?? alert.name;
  return alert.name === `${label} alert` ? label : alert.name;
}

/** "1,000 or more bits", "Tier 2", "£20 or more", "12 or more months". */
export function variationTitle(basis: VariationBasis | null, v: { min: number; max: number | null }, currency: string | null): string {
  if (!basis || basis === "per-reward") return `${v.min} or more`;
  const words = rangeWords(basis, v, currency);
  if (basis === "bits") return `${words} bits`;
  if (basis === "gifts") return `${words} ${v.max === 1 && v.min === 1 ? "gift" : "gifts"}`;
  if (basis === "months") return `${words} ${v.max === 1 && v.min === 1 ? "month" : "months"}`;
  return words;
}

/** What a viewer would miss, for the warning: "£5.00", "250 bits", "5 gifted subs". */
export function amountExample(type: AnyAlertKey): string | null {
  const sample = alertType(type)?.sample ?? {};
  const n = sample.amount;
  if (n === undefined) return null;
  if (isDonorAlert(type)) {
    try {
      return new Intl.NumberFormat("en-GB", { style: "currency", currency: sample.currency ?? "GBP" }).format(n);
    } catch {
      return `${n}`;
    }
  }
  if (type === "cheer") return `${n.toLocaleString("en-GB")} bits`;
  if (type === "gift") return `${n} gifted subs`;
  return n.toLocaleString("en-GB");
}

const LOCKED_WHY = "Changed in the rule editor in a way this screen cannot show, so change it there.";

/** Every row S-A11 shows, in its order: alerts (variations under each), commands, rewards, then other rules that play it. */
export function rowsFor(animation: string, input: UseInput): UseRow[] {
  const fits = new Map(input.usage.fits.map((f) => [f.id, f]));
  const rows: UseRow[] = [];
  for (const alert of input.alerts) {
    const fit = fits.get(alert.id)?.fit ?? null;
    const key = `alert:${alert.id}`;
    const info = alertType(alert.type);
    const example = amountExample(alert.type);
    if (!alert.editable) {
      const uses = fits.get(alert.id)?.uses ?? [alert.animation];
      rows.push({
        key,
        section: "alerts",
        target: { kind: "alert", id: alert.id },
        title: alertTitle(alert),
        parent: null,
        now: uses,
        usesThis: uses.includes(animation),
        locked: { why: LOCKED_WHY, href: `#alerts/${encodeURIComponent(alert.id)}`, label: "Open" },
        keep: null,
        backTo: null,
        replies: false,
        fit,
        example,
        outside: null,
      });
      continue;
    }
    const builtIn = info?.animation ?? null;
    rows.push({
      key,
      section: "alerts",
      target: { kind: "alert", id: alert.id },
      title: alertTitle(alert),
      parent: null,
      now: [alert.animation],
      usesThis: alert.animation === animation,
      locked: null,
      keep: builtIn === animation ? "It is the one ShowSteward gave this alert. Tick another animation's box for it to change it." : null,
      backTo: builtIn,
      replies: false,
      fit,
      example,
      outside: null,
    });
    alert.variations.forEach((v, i) => {
      rows.push({
        key: `${key}:${i + 1}`,
        section: "alerts",
        target: { kind: "alert", id: alert.id, variation: i + 1 },
        title: variationTitle(info?.variationBy ?? null, v, alert.currency),
        parent: key,
        now: [v.animation],
        usesThis: v.animation === animation,
        locked: null,
        keep: alert.animation === animation ? "It is the alert's main animation as well, so it plays either way." : null,
        backTo: alert.animation,
        replies: false,
        fit,
        example,
        outside: null,
      });
    });
  }
  for (const command of input.commands) {
    const usesThis = command.animation === animation;
    const replies = command.reply.trim() !== "";
    rows.push({
      key: `command:${command.id}`,
      section: "commands",
      target: { kind: "command", id: command.id, name: command.name },
      title: `!${command.name}`,
      parent: null,
      now: command.animation ? [command.animation] : [],
      usesThis,
      locked: command.editable === false ? { why: LOCKED_WHY, href: `#commands/${encodeURIComponent(command.id)}`, label: "Open" } : null,
      keep: usesThis && !replies ? "It only plays this animation, so it needs a reply before the animation can come off." : null,
      backTo: null,
      replies,
      fit: fits.get(command.id)?.fit ?? null,
      example: null,
      outside: null,
    });
  }
  const rewardOfRule = new Map((input.rewards?.rewards ?? []).flatMap((r) => (r.rule ? [[r.rule, r] as const] : [])));
  for (const f of input.usage.fits) {
    if (f.where === "reward" || ((f.where === "timer" || f.where === "rule") && f.uses.includes(animation))) {
      const onTwitch = f.where === "reward" ? rewardOfRule.get(f.id) : undefined;
      rows.push({
        key: `rule:${f.id}`,
        section: f.where === "reward" ? "rewards" : "other",
        target: { kind: "rule", id: f.id },
        title: f.name,
        parent: null,
        now: f.uses,
        usesThis: f.uses.includes(animation),
        locked: null,
        keep: null,
        backTo: null,
        replies: false,
        fit: f.fit,
        example: null,
        outside: onTwitch && !onTwitch.madeHere ? OUTSIDE_REWARD : null,
      });
    }
  }
  // Rewards on Twitch that no rule plays anything for yet (S-A11 lists them too): ticking one makes its rule.
  for (const r of input.rewards?.rewards ?? []) {
    if (r.rule && fits.has(r.rule)) continue;
    rows.push({
      key: `twitch:${r.id}`,
      section: "rewards",
      target: { kind: "twitch-reward", id: r.id, title: r.title },
      title: r.title,
      parent: null,
      now: [],
      usesThis: false,
      locked: null,
      keep: null,
      backTo: null,
      replies: false,
      fit: null,
      example: null,
      outside: r.madeHere ? null : OUTSIDE_REWARD,
    });
  }
  return rows;
}

/** A row's state: ticked or not, and whether that is a change. */
export const isChange = (row: UseRow, ticked: boolean): boolean => !row.locked && ticked !== row.usesThis;

/** Names joined: "Gold rain", "A and B", "A, B and C". */
export function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1] ?? ""}`;
}

export type NameOf = (id: string) => string;

const NOT_SHOWN_WORDS: Readonly<Record<string, string>> = { amount: "the amount", message: "the message" };
/** "Amount would not be shown", "Amount and message would not be shown". */
export function notShownChip(notShown: readonly string[]): string {
  const words = joinNames(notShown.map((v) => NOT_SHOWN_WORDS[v]?.replace("the ", "") ?? v));
  return `${words.charAt(0).toUpperCase()}${words.slice(1)} would not be shown`;
}

/** A row's small line (S-A11 ".s"). `currentShows`: what of the amount and message the animation it plays now shows. */
export function rowLine(row: UseRow, ticked: boolean, nameOf: NameOf, currentShows: readonly string[] = []): string {
  if (row.locked) return row.now.length > 0 ? `Now uses: ${joinNames(row.now.map(nameOf))}. ${row.locked.why}` : row.locked.why;
  if (row.usesThis) {
    if (ticked) return "Uses this animation now";
    if (row.backTo) return `Uses this animation now. It will go back to ${nameOf(row.backTo)}`;
    return row.section === "commands"
      ? row.replies
        ? "Uses this animation now. It will only reply in chat"
        : "Uses this animation now"
      : "Uses this animation now. It will play no animation";
  }
  const playing = row.now.filter((id) => id !== "");
  if (playing.length === 0) {
    if (row.section === "commands") return row.replies ? "No animation. Replies in chat only" : "No animation";
    return "No animation yet";
  }
  const now = `Now uses: ${joinNames(playing.map(nameOf))}`;
  // S-A11: "Now uses: Gold rain, which shows the amount and message".
  const shows = currentShows.filter((v) => row.fit?.notShown.includes(v as "amount" | "message"));
  if (ticked && shows.length > 0) return `${now}, which shows ${joinNames(shows.map((v) => NOT_SHOWN_WORDS[v] ?? v)).replace(" and the ", " and ")}`;
  return now;
}

export interface RowChip {
  readonly tone: "good" | "warn" | "info";
  readonly icon?: "check" | "alert";
  readonly text: string;
}

/** The chip on a row's right (S-A11): "Already set", "Replaces …", "Amount would not be shown", "New". */
export function rowChip(row: UseRow, ticked: boolean, nameOf: NameOf): RowChip | null {
  if (row.locked) return null;
  if (row.usesThis) {
    if (ticked) return { tone: "good", icon: "check", text: "Already set" };
    return { tone: "warn", text: row.backTo ? `Back to ${nameOf(row.backTo)}` : "Comes off" };
  }
  if (!ticked) return null;
  if (row.fit && row.fit.notShown.length > 0) return { tone: "warn", icon: "alert", text: notShownChip(row.fit.notShown) };
  if (row.now.length === 0) return { tone: "info", text: "New" };
  return { tone: "warn", text: `Replaces ${joinNames(row.now.map(nameOf))}` };
}

/** Variables this animation shows that the row's events do not give: "{amount} would be blank here". */
export function blankNote(row: UseRow, ticked: boolean): string | null {
  if (!ticked || row.usesThis || !row.fit || row.fit.blank.length === 0) return null;
  const chips = row.fit.blank.map((v) => `{${v}}`);
  return `${joinNames(chips)} would be left blank here`;
}

/** The warning under the alerts (S-A11 '"Confetti burst" has no text for the amount'), for ticked rows that would hide an amount or message. */
export function notShownBanner(
  name: string,
  own: boolean,
  rows: readonly UseRow[],
  ticked: (row: UseRow) => boolean,
  nameOf: NameOf,
): { title: string; text: string; action: string } | null {
  const hit = rows.filter((r) => ticked(r) && !r.usesThis && !r.locked && r.fit && r.fit.notShown.length > 0);
  if (hit.length === 0) return null;
  const values = [...new Set(hit.flatMap((r) => r.fit?.notShown ?? []))];
  const what = joinNames(values.map((v) => NOT_SHOWN_WORDS[v] ?? v)).replace(" and the ", " or the ");
  const titles = [...new Set(hit.map((r) => (r.parent ? (rows.find((p) => p.key === r.parent)?.title ?? r.title) : r.title)))];
  const example = hit.find((r) => r.example)?.example;
  const missing =
    values.includes("amount") && example ? [example, ...(values.includes("message") ? ["the message"] : [])] : values.map((v) => NOT_SHOWN_WORDS[v] ?? v);
  const keeps = [...new Set(hit.flatMap((r) => r.now))].map(nameOf);
  const add = values.includes("amount") ? "the amount" : "the message";
  return {
    title: `"${name}" has no text for ${what}`,
    text: `If you use it for ${joinNames(titles.map(lowerAlert))}, viewers will see the animation, but not ${joinNames(missing).replace(" and the ", " or the ")}. You can keep ${joinNames(keeps)} there, or add ${add} to ${own ? "this animation" : "a copy of this animation"}.`,
    action: values.includes("amount") ? "Add the amount" : "Add the message",
  };
}

const lowerAlert = (title: string): string => {
  const plural: Readonly<Record<string, string>> = {
    Donation: "donations",
    Membership: "memberships",
    "Shop order": "shop orders",
    Commission: "commissions",
    Cheer: "cheers",
    "Gift subs": "gifted subs",
    Resub: "resubs",
  };
  // S-A11: "If you use it for Ko-fi donations".
  return plural[title] ?? (/ donation$/.test(title) ? `${title}s` : title);
};

/** S-A11's footer: "3 changes: Subscription and Donation switch to this animation, and Confetti cannon gets its first one. Follow stays as it is." */
export function changesSummary(rows: readonly UseRow[], ticked: (row: UseRow) => boolean, nameOf: NameOf): { count: number; lead: string; text: string } {
  const full = (r: UseRow): string => (r.parent ? `${rows.find((p) => p.key === r.parent)?.title ?? ""} (${r.title})` : r.title);
  const switching = rows.filter((r) => isChange(r, ticked(r)) && ticked(r) && r.now.length > 0).map(full);
  const firsts = rows.filter((r) => isChange(r, ticked(r)) && ticked(r) && r.now.length === 0).map(full);
  const off = rows.filter((r) => isChange(r, ticked(r)) && !ticked(r));
  const stays = rows.filter((r) => !r.locked && r.usesThis && ticked(r)).map(full);
  const count = switching.length + firsts.length + off.length;
  const parts: string[] = [];
  if (switching.length > 0) parts.push(`${joinNames(switching)} ${switching.length === 1 ? "switches" : "switch"} to this animation`);
  if (firsts.length > 0) parts.push(`${joinNames(firsts)} ${firsts.length === 1 ? "gets its" : "get their"} first one`);
  for (const r of off) parts.push(r.backTo ? `${full(r)} goes back to ${nameOf(r.backTo)}` : `${full(r)} stops playing it`);
  let text = parts.length === 0 ? "" : parts.length === 1 ? `${parts[0]}.` : `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}.`;
  if (stays.length > 0)
    text = `${text}${text ? " " : ""}${joinNames(stays)} ${stays.length === 1 ? "stays" : "stay"} as it is.`.replace(/stay as it is\.$/, "stay as they are.");
  const lead = count === 0 ? "No changes yet." : `${count} ${count === 1 ? "change" : "changes"}:`;
  if (count === 0 && !text) text = "Tick what should play this animation.";
  return { count, lead, text };
}

/** "Saved. Confetti burst now plays for 4 things". */
export function savedText(name: string, rows: readonly UseRow[], ticked: (row: UseRow) => boolean): string {
  const n = rows.filter((r) => (r.locked ? r.usesThis : ticked(r))).length;
  return n === 0 ? `Saved. Nothing plays ${name} now` : `Saved. ${name} now plays for ${n} ${n === 1 ? "thing" : "things"}`;
}

/** Where each use opens: an alert's editor, a command's, or Automation (rewards and other rules). */
export function usageHref(use: { where: string; id: string }): string {
  if (use.where === "alert") return `#alerts/${encodeURIComponent(use.id)}`;
  if (use.where === "command") return `#commands/${encodeURIComponent(use.id)}`;
  return "#automation";
}

/** A use's name in the "Used by" menu: "Follow alert", "!hype", "Hydrate". */
export function usageName(use: { where: string; name: string }): string {
  return use.where === "command" && !use.name.startsWith("!") ? `!${use.name}` : use.name;
}
