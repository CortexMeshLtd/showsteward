/**
 * Everything that reaches the page from outside, read with the protocol's zod schemas: the relay's messages, the
 * streamer's ShowSteward's sealed frames, its answers, the copy and held lists. Whatever doesn't pass is dropped
 * (null), never cleaned up. And the page's own frames, sealed for the streamer's ShowSteward.
 */
import { openFrame, openSealed, sealFrame, type LiveKeys, type ModKeyPair } from "@showsteward/protocol/modview-crypto";
import {
  MOD_ASK_ANSWER,
  MODVIEW_LIMITS,
  MODVIEW_SEAL,
  modAppFrameSchema,
  modCopySchema,
  modHeldMineSchema,
  modPageFrameSchema,
  mvRelayToPageSchema,
  type ModAppFrame,
  type ModAsk,
  type ModCopy,
  type ModPageFrame,
  type MvRelayToPage,
} from "@showsteward/protocol/modview";

/** "pong", the relay's answer to "ping", is bare text and means only that the line is alive. */
export type RelayMessage = MvRelayToPage | { type: "pong" };

export function readRelayMessage(text: unknown): RelayMessage | null {
  if (typeof text !== "string" || text.length > MODVIEW_LIMITS.frameBytes * 2) return null;
  if (text === "pong") return { type: "pong" };
  try {
    const parsed = mvRelayToPageSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** A sealed frame from the streamer's ShowSteward: opened (a replay or another connection's opens to null), then checked. */
export async function openAppFrame(keys: LiveKeys, sealed: string): Promise<ModAppFrame | null> {
  const body = await openFrame(keys, sealed);
  if (body === null) return null;
  const parsed = modAppFrameSchema.safeParse(body);
  return parsed.success ? parsed.data : null;
}

/** The page's frame, checked against its own schema first (a bug here must not send what the Core would refuse), as the relay's message. */
export async function sealPageFrame(keys: LiveKeys, frame: ModPageFrame): Promise<string> {
  const checked = modPageFrameSchema.parse(frame);
  return JSON.stringify({ type: "frame", frame: await sealFrame(keys, checked) });
}

/** An answer to a question, read with that question's schema (MOD_ASK_ANSWER). */
export function readAnswer<T>(type: ModAsk["type"], answer: unknown): T | null {
  const parsed = MOD_ASK_ANSWER[type].safeParse(answer);
  return parsed.success ? (parsed.data as T) : null;
}

/** MV-09: the copy, sealed for this device. */
export async function openCopy(device: ModKeyPair, channel: string, userId: string, sealed: string): Promise<ModCopy | null> {
  const open = await openSealed(device, `${MODVIEW_SEAL.copy}${channel} ${userId}`, sealed);
  if (open === null) return null;
  const parsed = modCopySchema.safeParse(open);
  return parsed.success ? parsed.data : null;
}

/** What this mod's page sealed for itself about a held change ("Punishments: add …"). */
export async function openMine(device: ModKeyPair, channel: string, userId: string, sealed: string): Promise<{ words: string; at: number } | null> {
  const open = await openSealed(device, `${MODVIEW_SEAL.mine}${channel} ${userId}`, sealed);
  if (open === null) return null;
  const parsed = modHeldMineSchema.safeParse(open);
  return parsed.success ? parsed.data : null;
}

/** An id for "act" and "ask", and for held changes. */
export const newId = (): string => crypto.randomUUID();
