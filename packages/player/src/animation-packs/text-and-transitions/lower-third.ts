/** A name bar slides in at the bottom left, with a line under the name. It can stay for a set time. */
import { css, type BaseAnimation } from "../base.js";
import { bar, barCss } from "./bar.js";

export const lowerThird: BaseAnimation = {
  comesInMs: 650,
  leavesAt: 5400,
  samples: { user: "comedymonkey", message: "Speedrunning the whole trilogy" },
  html: bar("{user}"),
  css: `${barCss(
    css`
      left: 96px;
      --off: -1396px;
      min-width: 420px;
      max-width: 1200px;
      padding: 18px 48px 20px 44px;
    `,
    css`
      font-size: calc(58px * var(--fit, 1));
      line-height: 67px;
    `,
    "#b388ff",
  )}
.bar .under {
  font-size: 30px;
  animation: fade-in 0.4s ease-in-out 0.65s backwards;
}

.going-out .bar .under {
  animation: none;
}

@keyframes fade-in {
  from { opacity: 0; }
}
`,
};
