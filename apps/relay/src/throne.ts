/**
 * Throne's webhook (decision 110), after its signature has been checked (signatures.ts): only the parts in throneMessageSchema
 * are read out of it. A surprise loses its name, its picture and its price here, before the object that stores things has the
 * message, so nobody can spoil it: not the relay, and not the streamer's own PC. Whose wishlist it is comes beside the message,
 * and only its hash is stored.
 */
import { THRONE_TYPES, throneMessageSchema, type ThroneMessage } from "@showsteward/protocol/relay";

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const field = (from: unknown, name: string): unknown => (isRecord(from) && Object.hasOwn(from, name) ? from[name] : undefined);
const textOf = (value: unknown, longest: number): string | null => (typeof value === "string" ? value.slice(0, longest) : null);
const idOf = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value.slice(0, 200) : null);
const centsOf = (value: unknown): number | null =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 1_000_000_000 ? value : null;
/** Cut short it would be another address, so one that is too long is none. */
const pictureOf = (value: unknown): string | null => (typeof value === "string" && value.length <= 2000 && /^https:\/\//i.test(value) ? value : null);

export interface ThroneRead {
  message: ThroneMessage;
  /** `creator_id`: the Throne account it was bought for. */
  creator: string;
}

/** The message; "not-taken" for a kind ShowSteward does not use; null when it is not a Throne webhook. */
export function readThrone(body: string): ThroneRead | "not-taken" | null {
  let sent: unknown;
  try {
    sent = JSON.parse(body);
  } catch {
    return null;
  }
  const id = idOf(field(sent, "event_id"));
  const called = field(sent, "event_type");
  const data = field(sent, "data");
  const creator = idOf(field(data, "creator_id"));
  if (id === null || creator === null || typeof called !== "string") return null;
  const type = THRONE_TYPES.find((t) => t === called);
  if (!type) return "not-taken";
  const chipsIn = type === "contribution_purchased";
  const marked = field(data, "is_surprise_gift");
  // Throne says it of every whole gift. One that doesn't say is taken for a surprise: one that is spoilt can't be put right.
  const surprise = chipsIn ? marked === true : marked !== false;
  const message = {
    service: "throne" as const,
    id,
    type,
    name: type === "gift_crowdfunded" ? null : textOf(field(data, "gifter_username"), 400),
    message: textOf(field(data, "message"), 8000),
    surprise,
    item: surprise ? null : textOf(field(data, "item_name"), 400),
    picture: surprise ? null : pictureOf(field(data, "item_thumbnail_url")),
    // What one viewer chips in is theirs to say, and no price.
    cents: chipsIn ? centsOf(field(data, "amount")) : surprise || type === "gift_crowdfunded" ? null : centsOf(field(data, "price")),
    currency: surprise && !chipsIn ? null : textOf(field(data, "currency"), 8),
  } satisfies ThroneMessage;
  const read = throneMessageSchema.safeParse(message).data;
  return read ? { message: read, creator } : null;
}
