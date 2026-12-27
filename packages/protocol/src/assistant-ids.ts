/** An AI assistant's id and the limits on assistants (assistants.ts), by themselves so that what names an assistant can load first. */
import { z } from "zod";

export const ASSISTANT_LIMITS = {
  maxAssistants: 20,
  maxNameLength: 40,
  /** Activity entries kept (newest first). */
  maxActivity: 200,
  /** Tool calls one assistant may make in a minute (the MCP spec asks servers to rate limit). */
  callsPerMinute: 120,
  /**
   * How long a question on the PC waits for the streamer before the answer is "not now". Under a
   * minute, because assistants' MCP clients give up on a request after about that long.
   */
  approvalWaitMs: 50_000,
  /** Questions waiting at once (each assistant call waits for its own). */
  maxApprovals: 10,
} as const;

export const assistantIdSchema = z.string().regex(/^[a-z0-9]{8,32}$/, "not a valid assistant id");
