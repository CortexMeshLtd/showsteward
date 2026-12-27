import { fail, ok, type Result } from "./validate.js";

/**
 * Bumped when a message shape changes in a way older parts cannot read.
 * Additive changes (a new method, topic or optional field) do not bump it.
 */
export const PROTOCOL_VERSION = 1;

/**
 * Checks the version another part announced in its hello or ready message.
 * Parts must speak the same version: Core, windows and overlays ship together,
 * so a mismatch means one of them is left over from before an update.
 */
export function checkProtocolVersion(theirs: number, ours: number = PROTOCOL_VERSION): Result<number> {
  if (theirs === ours) return ok(theirs);
  const hint = theirs < ours ? "the other part is older" : "the other part is newer";
  return fail(`protocol version ${theirs} does not match ${ours} (${hint}; restart ShowSteward to finish updating)`);
}
