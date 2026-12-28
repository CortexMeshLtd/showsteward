import { END_CREDITS_GROUP_WORDS, endCreditsLastCard, endCreditsSeconds, endCreditsShown } from "@showsteward/protocol";
import type { EndCreditsProps } from "../../widgets/end-credits.js";
import { lookItem, type LookNow } from "../look-now.js";

/** How far the credits have got. */
export interface EndCreditsAt {
  /** One more each time it starts from the top. */
  readonly run: number;
  /** Milliseconds since it did; null on the last card. */
  readonly rolled: number | null;
  /** This PC is set to show less movement. */
  readonly still: boolean;
}

const namesIn = (p: EndCreditsProps): number => endCreditsShown(p.credits, p).reduce((n, g) => n + g.entries.length, 0);

/** How long the names take, in seconds. With less movement no boxful of them goes by in under 4, whatever the speed: about ten names each, and room for the headings. */
export const creditsLength = (p: EndCreditsProps, still: boolean): number =>
  Math.max(endCreditsSeconds(p.credits, p), still ? Math.ceil(namesIn(p) / 10 + 3) * 4 : 0);

export function endCreditsNow(p: EndCreditsProps, now: number, { run, rolled, still }: EndCreditsAt): LookNow {
  const groups = endCreditsShown(p.credits, p);
  const { big, small } = endCreditsLastCard(p.lastCard, p.next, now);
  const length = creditsLength(p, still);
  return {
    texts: { first: p.firstLine.trim(), last: big, time: small },
    vars: {
      "--length": length,
      "--names": namesIn(p),
      // Never quite all of it, which would be a boxful too far.
      ...(still && rolled !== null ? { "--share": Math.min(0.999, rolled / (length * 1000)) } : {}),
    },
    classes: rolled === null ? ["over"] : still ? ["rolling", "still"] : ["rolling"],
    newness: null,
    // In shares of its box's width: nothing sets another size.
    size: 1,
    exact: true,
    align: "center",
    lists: {
      group: groups.map(({ group, entries }) => ({
        ...lookItem(group, { label: END_CREDITS_GROUP_WORDS[group].title, names: "" }, [group]),
        lines: { names: entries.map(({ name, detail }) => ({ text: name, ...(detail === "" ? {} : { detail: ` · ${detail}` }) })) },
      })),
    },
    start: { run, vars: { "--passed": Math.round(rolled === null ? length * 1000 : Math.min(rolled, length * 1000)) / 1000 } },
  };
}
