/**
 * The two for ad breaks (decision record 49): a bar that flies in from the right, counts down, and flies off at zero. The page
 * counts {ad_left} itself.
 */
import { css, type BaseAnimation } from "../base.js";
import { bar, barCss } from "./bar.js";

const adBar = (words: string, seconds: string): BaseAnimation => ({
  comesInMs: 650,
  leavesAt: 4400,
  samples: { ad_left: seconds },
  html: bar(words),
  css: `${barCss(
    css`
      right: 96px;
      --off: 1016px;
      min-width: 360px;
      max-width: 900px;
      padding: 20px 46px 22px;
      /* So that it doesn't change its width as it counts. */
      font-variant-numeric: tabular-nums;
    `,
    css`
      font-size: calc(46px * var(--fit, 1));
      line-height: 56px;
    `,
    "var(--ss-accent-2)",
  )}
.bar .under { font-size: 28px; }
`,
});

export const adStarting = adBar("Ad starting in {ad_left|# second|# seconds}", "10");
export const adPlaying = adBar("Ad playing · {ad_left}s left", "123");
