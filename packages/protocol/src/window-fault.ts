/**
 * An error nobody caught in the window process (Electron's main process), which carries on after it
 * (apps/desktop/src/window/faults.ts). The window process writes it to its own log file and tells the
 * Core with `app.windowFault`, so it is in the Core's log and in Diagnostics' "ShowSteward itself" row.
 * Everything in it is redacted before it leaves the window process.
 */
import { z } from "zod";

/** The most each part may hold, in characters. The window process cuts to these before it sends. */
export const WINDOW_FAULT_LIMITS = { name: 200, message: 4_000, stack: 16_000 } as const;

export const WINDOW_FAULT_KINDS = ["exception", "rejection", "page"] as const;
export type WindowFaultKind = (typeof WINDOW_FAULT_KINDS)[number];

export const windowFaultSchema = z.object({
  /** "exception": thrown and never caught; "rejection": a promise nobody waited on failed; "page": a window's page crashed or hung. */
  kind: z.enum(WINDOW_FAULT_KINDS),
  name: z.string().max(WINDOW_FAULT_LIMITS.name),
  message: z.string().max(WINDOW_FAULT_LIMITS.message),
  /** Null when what was thrown was not an Error. */
  stack: z.string().max(WINDOW_FAULT_LIMITS.stack).nullable(),
});
export type WindowFault = z.output<typeof windowFaultSchema>;
