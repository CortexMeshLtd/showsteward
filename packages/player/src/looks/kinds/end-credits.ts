import { END_CREDITS_GROUP_WORDS, endCreditsLastCard, endCreditsSeconds, endCreditsShown } from "@showsteward/protocol";
import type { EndCreditsProps } from "../../widgets/end-credits.js";
import { lookItem, type LookNow } from "../look-now.js";

/** How far the built-in credits have got: a look rolls, ends and starts again with them. */
export interface EndCreditsAt {
  /** One more each time it starts from the top. */
  readonly run: number;
  /** Milliseconds since it did; null on the last card. */
  readonly rolled: number | null;
  /** This PC is set to show less movement. */
  readonly still: boolean;
}

export function endCreditsNow(p: EndCreditsProps, now: number, { run, rolled, still }: EndCreditsAt): LookNow {
  const groups = endCreditsShown(p.credits, p);
  const { big, small } = endCreditsLastCard(p.lastCard, p.next, now);
  const length = endCreditsSeconds(p.credits, p);
  return {
    texts: { first: p.firstLine.trim(), last: big, time: small },
    vars: { "--length": length, "--names": groups.reduce((n, g) => n + g.entries.length, 0) },
    classes: rolled === null ? ["over"] : still ? ["rolling", "still"] : ["rolling"],
    newness: null,
    // In shares of its box's width, as the built-in ones are: nothing sets another size.
    size: 1,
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
