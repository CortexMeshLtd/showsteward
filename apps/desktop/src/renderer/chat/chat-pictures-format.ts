/**
 * Twitch's pictures in the chat panel (D-05, D-35; gap fixes 2026-12-22): what a line asks the Core for
 * (`chat.getPicture`), what this window keeps, and which badges a line draws. Pure.
 */
import { badgeSetRole, type ChatPanelEntry, type ChatPictureRequest, type ChatPictureResult } from "@showsteward/protocol";
import { lineBadges, type LineBadge } from "./chat-format.js";

/** Pictures this window keeps; the oldest used is forgotten first. */
export const WINDOW_PICTURES = 400;
/** The most data: URL characters this window keeps (about 18 MB of pictures). */
export const WINDOW_PICTURE_CHARS = 24_000_000;
/** A picture the Core had none of is asked for again after this long. */
export const WINDOW_PICTURE_RETRY_MS = 60_000;

/** One key per picture asked for: two lines with the same emote ask once. */
export function pictureKey(request: ChatPictureRequest): string {
  switch (request.kind) {
    case "emote":
      return `emote/${request.id}/${request.animated ? "animated" : "static"}/${request.theme}`;
    case "badge":
      return `badge/${request.channel ?? ""}/${request.setId}/${request.version}`;
    case "cheermote":
      return `cheer/${request.channel ?? ""}/${request.prefix}/${request.tier}/${request.animated ? "animated" : "static"}/${request.theme}`;
  }
}

/** The pictures this window has, bounded by count and size, and the asks that came back without one. */
export class PictureCache {
  private readonly got = new Map<string, ChatPictureResult>();
  private readonly missed = new Map<string, { at: number; answer: ChatPictureResult }>();
  private chars = 0;
  constructor(private readonly limits = { entries: WINDOW_PICTURES, chars: WINDOW_PICTURE_CHARS, retryMs: WINDOW_PICTURE_RETRY_MS }) {}

  /** What is known for `key`: a picture, or an answer without one (a cheermote's colour, say); null when nothing is. */
  answer(key: string): ChatPictureResult | null {
    const hit = this.got.get(key);
    if (hit) {
      this.got.delete(key);
      this.got.set(key, hit);
      return hit;
    }
    return this.missed.get(key)?.answer ?? null;
  }

  /** Whether to ask the Core: nothing kept, or the last ask had no picture and was a while ago. */
  shouldAsk(key: string, now: number): boolean {
    if (this.got.has(key)) return false;
    const missed = this.missed.get(key);
    return !missed || now - missed.at >= this.limits.retryMs;
  }

  /** The Core's answer; `null` when the ask itself failed. */
  put(key: string, answer: ChatPictureResult | null, now: number): void {
    if (answer?.picture) {
      this.missed.delete(key);
      const before = this.got.get(key);
      if (before?.picture) this.chars -= before.picture.length;
      this.got.delete(key);
      this.got.set(key, answer);
      this.chars += answer.picture.length;
      while (this.got.size > this.limits.entries || this.chars > this.limits.chars) {
        const [oldest, value] = this.got.entries().next().value!;
        this.got.delete(oldest);
        this.chars -= value.picture?.length ?? 0;
      }
      return;
    }
    this.missed.delete(key);
    this.missed.set(key, { at: now, answer: answer ?? { picture: null } });
    while (this.missed.size > this.limits.entries) this.missed.delete(this.missed.keys().next().value!);
  }

  /** How many pictures are kept, and their size: for tests. */
  size(): { entries: number; chars: number } {
    return { entries: this.got.size, chars: this.chars };
  }
}

/** A mark before the name: ShowSteward's own words, or one of Twitch's badges with the words that stand in until its picture is in. */
export type BadgeSlot =
  { kind: "words"; badge: LineBadge } | { kind: "twitch"; request: Extract<ChatPictureRequest, { kind: "badge" }>; standIn: LineBadge | null };

/**
 * The marks before a line's name. ShowSteward's own (first message, sent automatically, test) stay words.
 * Then Twitch's badges in Twitch's order, each drawn as Twitch's picture; until it has come, or when there is
 * none, a role's badge (broadcaster, moderator, VIP, subscriber) shows its words and the rest show nothing.
 * A line without Twitch's badges (older lines, ShowSteward's own) shows the role words as before.
 */
export function lineBadgeSlots(entry: Parameters<typeof lineBadges>[0] & Pick<ChatPanelEntry, "display">): BadgeSlot[] {
  const words = lineBadges(entry);
  const twitch = entry.display?.badges ?? [];
  if (twitch.length === 0) return words.map((badge) => ({ kind: "words", badge }));
  const slots: BadgeSlot[] = words.filter((b) => !b.role).map((badge) => ({ kind: "words", badge }));
  const roles = words.filter((b) => b.role);
  const used = new Set<string>();
  const channel = entry.display?.channelId;
  for (const b of twitch) {
    const role = badgeSetRole(b.setId);
    const standIn = role && !used.has(role) ? (roles.find((r) => r.role === role) ?? null) : null;
    if (role) used.add(role);
    slots.push({ kind: "twitch", request: { kind: "badge", setId: b.setId, version: b.id, ...(channel ? { channel } : {}) }, standIn });
  }
  // A role read from badges this line does not list (it should not happen) keeps its words.
  for (const r of roles) if (!used.has(r.role!)) slots.push({ kind: "words", badge: r });
  return slots;
}

/** "Cheer" of "Cheer100": the picture's name; the amount is drawn after it. */
export function cheerName(part: { text: string; prefix: string; bits: number }): string {
  const amount = String(part.bits);
  return part.text.endsWith(amount) && part.text.length > amount.length ? part.text.slice(0, -amount.length) : part.prefix;
}
