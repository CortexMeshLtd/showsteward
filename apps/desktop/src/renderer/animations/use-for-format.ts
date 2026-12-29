/**
 * What "Use this animation for…" lists (docs/v2/screens S-O86): a theme's alerts with their variations, then commands, channel
 * point rewards and the streamer's other rules that play it, each with what it plays now and what ticking or unticking its box
 * would change. Pure, so it is tested alone.
 */
import type { AnimationUsage, ChannelRewards, ChatCommandMessage, ThemeAlert } from "@showsteward/protocol";

export type UseSection = "alerts" | "commands" | "rewards" | "other";
export type UseTarget =
  /** `variation` is its place among the alert's, from 1, as `rules.testAnimation` counts them. */
  | { readonly kind: "alert"; readonly id: string; readonly key: string; readonly variation: number | null }
  | { readonly kind: "command"; readonly id: string; readonly name: string }
  | { readonly kind: "rule"; readonly id: string }
  /** A reward on Twitch that plays nothing yet: saving makes its rule. */
  | { readonly kind: "twitch-reward"; readonly id: string; readonly title: string };

export interface UseRow {
  readonly key: string;
  readonly section: UseSection;
  readonly target: UseTarget;
  readonly title: string;
  /** Animation ids it plays now, in order. */
  readonly now: readonly string[];
  readonly usesThis: boolean;
  /** Why its box can't be changed here, and where it can be. */
  readonly locked: { readonly why: string; readonly href?: string } | null;
  /** What plays when it is unticked: an alert's own in its theme; null for nothing. */
  readonly backTo: string | null;
  /** A command that answers in chat. */
  readonly replies: boolean;
  /** Viewers would see the animation but not these. */
  readonly notShown: readonly ("amount" | "message")[];
  readonly outside: boolean;
}

export interface UseInput {
  readonly usage: AnimationUsage;
  readonly alerts: readonly ThemeAlert[];
  readonly commands: readonly ChatCommandMessage[];
  readonly rewards: ChannelRewards | null;
}

/** Twitch lets an app change only the rewards it made. */
export const OUTSIDE_REWARD = "Made on Twitch or in another app. ShowSteward can play an animation for it, but can't change or refund it.";
const ELSEWHERE = "It does more than this page can show, so change it on its own page.";

export function rowsFor(animation: string, { usage, alerts, commands, rewards }: UseInput): UseRow[] {
  const fits = new Map(usage.fits.map((f) => [f.id, f]));
  const row = (given: Pick<UseRow, "key" | "section" | "target" | "title" | "now"> & Partial<UseRow>): UseRow => ({
    usesThis: given.now.includes(animation),
    locked: null,
    backTo: null,
    replies: false,
    notShown: [],
    outside: false,
    ...given,
  });

  const places = new Map<string, number>();
  const ofAlerts = alerts.map((a) => {
    const place = a.variation === null ? null : (places.get(a.alert) ?? 0) + 1;
    if (place !== null) places.set(a.alert, place);
    const now = a.pick !== null && !a.pickGone ? a.pick : a.own;
    return row({
      key: `alert:${a.key}`,
      section: "alerts",
      target: { kind: "alert", id: a.alert, key: a.key, variation: place },
      title: a.label,
      now: [now],
      backTo: a.own,
      locked: a.own === animation && now === animation ? { why: "It is the theme's own for this alert. Pick another for the alert to change it." } : null,
      notShown: fits.get(a.alert)?.fit?.notShown ?? [],
    });
  });
  const ofCommands = commands.map((c) => {
    const replies = c.reply.trim() !== "";
    const href = `#commands/${encodeURIComponent(c.id)}`;
    return row({
      key: `command:${c.id}`,
      section: "commands",
      target: { kind: "command", id: c.id, name: c.name },
      title: `!${c.name}`,
      now: c.animation ? [c.animation] : [],
      replies,
      locked:
        c.editable === false
          ? { why: ELSEWHERE, href }
          : c.animation === animation && !replies
            ? { why: "It only plays this animation, so it needs a reply before the animation can come off.", href }
            : null,
      notShown: fits.get(c.id)?.fit?.notShown ?? [],
    });
  });
  const onTwitch = rewards?.rewards ?? [];
  const madeElsewhere = new Set(onTwitch.filter((r) => !r.madeHere).map((r) => r.rule));
  const ofRules = usage.fits
    .filter((f) => f.where === "reward" || ((f.where === "timer" || f.where === "rule") && f.uses.includes(animation)))
    .map((f) =>
      row({
        key: `rule:${f.id}`,
        section: f.where === "reward" ? "rewards" : "other",
        target: { kind: "rule", id: f.id },
        title: f.name,
        now: f.uses,
        notShown: f.fit?.notShown ?? [],
        outside: madeElsewhere.has(f.id),
      }),
    );
  const unused = onTwitch
    .filter((r) => !r.rule || !fits.has(r.rule))
    .map((r) =>
      row({
        key: `twitch:${r.id}`,
        section: "rewards",
        target: { kind: "twitch-reward", id: r.id, title: r.title },
        title: r.title,
        now: [],
        outside: !r.madeHere,
      }),
    );
  return [...ofAlerts, ...ofCommands, ...ofRules, ...unused];
}

export type Ticked = (row: UseRow) => boolean;
export const changesOf = (rows: readonly UseRow[], ticked: Ticked): UseRow[] => rows.filter((r) => !r.locked && ticked(r) !== r.usesThis);

const joined = (names: readonly string[]): string => (names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/** Under a row's name: what it plays now, and what its box would change. */
export function rowLine(row: UseRow, ticked: boolean, nameOf: (id: string) => string): string {
  if (row.usesThis) {
    if (ticked) return "Plays this now";
    if (row.backTo) return `Goes back to ${nameOf(row.backTo)}`;
    return row.section === "commands" ? "Will only reply in chat" : "Will play no animation";
  }
  if (row.now.length === 0) return row.replies ? "No animation. Replies in chat only" : "No animation yet";
  const now = joined(row.now.map(nameOf));
  return ticked ? `Instead of ${now}` : `Plays ${now}`;
}

/** What viewers would miss, on a ticked row whose animation has no place for it. */
export const missingLine = (row: UseRow, ticked: boolean): string | null =>
  ticked && !row.usesThis && row.notShown.length > 0 ? `This animation doesn't show the ${joined(row.notShown)}.` : null;

export function changesText(rows: readonly UseRow[], ticked: Ticked): string {
  const n = changesOf(rows, ticked).length;
  return n === 0 ? "Nothing changed yet." : `${n} ${n === 1 ? "change" : "changes"}.`;
}
