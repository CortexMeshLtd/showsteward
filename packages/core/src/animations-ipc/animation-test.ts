/**
 * S-A12 "Send to OBS as a test" as windows see it: the `animations.test` method. The Studio sends
 * the animation as it has it, saved or not; ../overlay's sendAnimationTest checks it and publishes
 * one test play to the overlay page. The result says how many overlay pages got it, so the Studio
 * can say plainly when no overlay page is open (0) instead of claiming it played.
 *
 * An animation that stays until hidden (S-A02 Lower third) holds like the real thing: the result
 * says so (`holds`), and `animations.hide` hides it, as it hides the plays rules started (the
 * held plays are the ones the "overlay.animation.hide" action uses). It leaves by itself after an
 * hour.
 *
 * A document that breaks a rule or is too big to send, and a feed that refuses it, fail as
 * `bad_request` with the plain words sendAnimationTest wrote.
 */
import type { AppMethodHandlers, Result, StreamEvent } from "@showsteward/protocol";
import { IpcMethodError } from "../ipc/index.js";
import { sendAnimationTest, type HeldPlays } from "../overlay/index.js";
import type { Schedule } from "../ports/index.js";

export interface AnimationTestDeps {
  /** Publishes to the overlay pages: how many got it, or undefined when the overlay server is not running. */
  publish: (event: StreamEvent) => Result<number> | undefined;
  newId: () => string;
  /** ms since the Unix epoch. */
  now: () => number;
  /** The overlay's held plays (overlay.heldPlays). */
  held: HeldPlays;
  /** For the hour a held test may stay. Default: real timers. */
  schedule?: Schedule;
}

export function createAnimationTestHandler(deps: AnimationTestDeps): Pick<AppMethodHandlers, "animations.test" | "animations.hide"> {
  return {
    "animations.test": ({ document, variables, lane, tag }) => {
      let pages = 0;
      try {
        const sent = sendAnimationTest(
          {
            publish: (event) => {
              const result = deps.publish(event);
              if (result?.ok) pages = result.value;
              return result;
            },
            newId: deps.newId,
            now: deps.now,
            held: deps.held,
            ...(deps.schedule ? { schedule: deps.schedule } : {}),
          },
          { document, ...(variables ? { variables } : {}), ...(lane ? { lane } : {}), ...(tag ? { tag } : {}) },
        );
        return { id: sent.id, lengthMs: sent.lengthMs, pages, holds: sent.holds };
      } catch (err) {
        throw new IpcMethodError("bad_request", err instanceof Error ? err.message : String(err));
      }
    },
    "animations.hide": ({ id }) => ({ hidden: deps.held.hide(id) }),
  };
}
