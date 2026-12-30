/**
 * W-05 "OBS needs a hand": is OBS installed, and switching its WebSocket server on for the streamer
 * (decision record 53). OBS saves that setting when it closes, so it can only be changed while OBS
 * is closed: ShowSteward asks OBS to close, changes the one setting in OBS's own file, and opens it
 * again. It never ends OBS by force and never does this while streaming or recording.
 */
import { z } from "zod";

export const obsInstallSchema = z.object({
  /** null: could not tell (a portable OBS that is not running, say). */
  installed: z.boolean().nullable(),
  /** "33.0.3"; null when unknown. */
  version: z.string().max(40).nullable(),
  /** null: could not tell. */
  running: z.boolean().nullable(),
  /** False where ShowSteward cannot switch the setting on by itself: W-05 then shows only the steps by hand. */
  canSwitch: z.boolean(),
  /** What OBS's own settings say about its WebSocket server; null: no settings found. An open OBS may still be starting it. */
  serverOn: z.boolean().nullable(),
});
export type ObsInstall = z.output<typeof obsInstallSchema>;

/**
 * idle; closing (OBS was asked to close); waiting (it has not closed: it may be asking something, so
 * the streamer closes it); changing; opening (OBS starts and ShowSteward connects); done; failed.
 */
export const obsServerSwitchSchema = z.object({
  stage: z.enum(["idle", "closing", "waiting", "changing", "opening", "done", "failed"]),
  /** failed, and waiting where there is something to say: plain words. Never the password. */
  message: z.string().max(400).nullable(),
});
export type ObsServerSwitch = z.output<typeof obsServerSwitchSchema>;

/** What came of `obs.restart`. `message`: why OBS was not closed or opened again, and what to do, in plain words. */
export const obsRestartResultSchema = z.object({ ok: z.boolean(), message: z.string().max(400).nullable() });
export type ObsRestartResult = z.output<typeof obsRestartResultSchema>;
