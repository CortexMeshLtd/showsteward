/** S-O71's words: first that the alert was seen, then what happened, and what happens now. */
import { alertNoun, LOOK_LIMITS, type AlertCardFault, type AlertCardReport, type AnyAlertKey } from "@showsteward/protocol";

/** Alerts about nobody in particular, though their event may name somebody. */
const NOBODY: ReadonlySet<AnyAlertKey> = new Set(["hype-train", "catch-up"]);

export const faultWords = {
  title({ who, type }: { readonly who: string | null; readonly type: AnyAlertKey }, how: AlertCardFault["how"]): string {
    const noun = alertNoun(type);
    const seen = `${who !== null && !NOBODY.has(type) ? `${who}'s ${noun}` : `A ${noun}`} was shown in full`;
    if (how === "slow") return `${seen}. Its HTML was slowing your stream, so the built-in card finished it`;
    if (how === "unseen") return `${seen}, with the built-in card. Its HTML doesn't show the words of this kind of alert`;
    if (how === "broke") return `${seen}. Its HTML stopped working, so the built-in card finished it`;
    return `${seen}, with the built-in card`;
  },

  /** `same`: the look is still the version that failed. */
  next({ how }: Pick<AlertCardFault, "how">, { state }: AlertCardFault["lookIs"], same: boolean): string {
    if (how === "crowded")
      return `More alerts with HTML of their own were playing at once than ShowSteward draws, which is ${LOOK_LIMITS.alerts.open}. It is there for the next alert.`;
    if (state === "off") return "The HTML stays off until you change it or try it again. Your alerts use the built-in card until then.";
    if (!same) return "The HTML has been changed since, and the next alert uses it as it is now.";
    if (how === "unseen") return "Its next one has the built-in card too, until you change the HTML or try it again. The other alerts still use theirs.";
    if (how === "slow") return "The HTML comes back for the next alert unless the overlay turns out to be quicker without it.";
    if (how === "late")
      return `The HTML wasn't ready, and an alert never waits for it. ${state === "ready" ? "It is ready now." : "It is being made ready for the next alert."}`;
    return state === "ready" ? "ShowSteward has made it ready again, for the next alert." : "ShowSteward makes it ready again by itself, for the next alert.";
  },

  cause({ how, why, until }: Pick<AlertCardReport, "how" | "why" | "until">): string | null {
    if (how === "late" && why === "time") return "It takes long to draw for the first time. Smaller pictures help.";
    if (how === "late" && why === "file") return "One of its pictures or fonts is missing or can't be read.";
    if (how === "late") return "HTML of your own is made ready as soon as the overlay opens. This alert came before that was done.";
    if (how === "unseen") return "Something in its CSS hides the words here. Look for what it does with this alert's class.";
    if (how === "broke" && why === "time") return "It stopped answering in the middle of the alert.";
    if (how === "broke" && why === "beside") return "The HTML of another alert or widget stopped answering, and stopped this one with it.";
    if (how === "broke" && why === "gone")
      return `Its frame closed after ${(until / 1000).toFixed(1)} seconds. In OBS this usually means it was running short of memory. If it happens again, make its pictures smaller.`;
    return null;
  },
};
