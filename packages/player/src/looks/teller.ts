/**
 * What an HTML look is told, from what its widget says now (LookNow): the same for a theme's HTML and a streamer's own, so
 * both see a new follower, a card that comes and a chat line at the same moment and in the same words (decision 91).
 */
import type { LookLists, LookState } from "@showsteward/protocol";
import type { LookNow } from "./look-now.js";

/** Nothing is on show, so the words of before aren't there for a moment when something is again. */
export const AWAY: LookState = { texts: {}, vars: {}, classes: [], pulse: [], lists: {}, style: {}, away: true };

export interface Teller {
  /** `style`: how it is drawn now, for where it is. */
  tell(now: LookNow | null, lists: () => LookLists, style: () => LookState["style"]): LookState;
}

export function createTeller(): Teller {
  let newness: string | null = null;
  let card: string | null = null;
  return {
    tell(now, lists, style) {
      if (!now) {
        // Whatever comes next has only just come.
        newness = "";
        return AWAY;
      }
      const came = now.card !== undefined && now.card !== card;
      const fresh = !came && now.newness !== null && newness !== null && now.newness !== newness;
      newness = now.newness;
      card = now.card ?? null;
      return {
        texts: now.texts,
        vars: now.vars,
        classes: now.classes,
        pulse: came ? [now.comes ?? "coming"] : fresh ? ["new"] : [],
        lists: now.lists ?? lists(),
        style: style(),
        ...(now.pieces ? { pieces: now.pieces } : {}),
        ...(now.colours ? { colours: now.colours } : {}),
        ...(now.newest ? { newest: now.newest } : {}),
        ...(now.start ? { start: now.start } : {}),
        ...(came ? { came } : {}),
        ...(now.fit ? { fit: now.fit } : {}),
        ...(now.staysMs === undefined ? {} : { staysMs: now.staysMs }),
      };
    },
  };
}
