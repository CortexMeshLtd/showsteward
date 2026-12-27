/**
 * The base shape of an event in the unified event system (architecture section 4):
 * event -> rule -> actions -> scheduler -> output. Only the envelope lives here;
 * the catalogue of event types and their payloads arrives with the engine.
 */
import { z } from "zod";

/** Dotted lower-case name such as "twitch.follow", "chat.command" or "twitch.reward.redeemed". */
export const eventTypeSchema = z
  .string()
  .max(64)
  .regex(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/, 'event type must look like "area.name"');

/** Where the event came from: "twitch", "obs", "timer", "manual", "kofi", ... */
export const eventSourceSchema = z
  .string()
  .max(32)
  .regex(/^[a-z][a-z0-9-]*$/, "event source must be a lower-case word");

/** Builds an event schema whose payload is checked by the given schema. */
export function eventSchema<P extends z.ZodType>(payload: P) {
  return z.object({
    id: z.string().min(1).max(64),
    type: eventTypeSchema,
    /** Milliseconds since the Unix epoch. */
    timestamp: z.number().int().nonnegative(),
    source: eventSourceSchema,
    payload,
  });
}

/** Any event, payload not yet checked. */
export const streamEventSchema = eventSchema(z.unknown());

export type StreamEvent<P = unknown> = Omit<z.output<typeof streamEventSchema>, "payload"> & { payload: P };
