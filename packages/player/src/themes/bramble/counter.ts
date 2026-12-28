/** A counter: its number in a hollow, under a stem with a berry. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { fruit, GROW, path, PLACED, sprig, stem, WOOD } from "./parts.js";

const HOOK = sprig(
  "hook",
  110,
  74,
  path(
    stem(
      [
        [4, 52],
        [6, 4],
        [50, 14],
        [98, 8],
      ],
      7,
      17,
    ),
  ) + fruit(100, 14, 6),
);

export const COUNTER: ThemeHtml = {
  html: html`<div class="card">${HOOK}<div class="hole"><b class="n jo">{amount}</b><span class="one">{name}</span></div></div>`,
  css: css`${WOOD}${PLACED}${GROW}
body {
  justify-content: center;
}

.at-left {
  justify-content: flex-start;
}

.at-right {
  justify-content: flex-end;
}

.at-top {
  align-items: flex-start;
}

.at-bottom {
  align-items: flex-end;
}

.card {
  position: relative;
  padding: 18px 0 0 10px;
}

/* Behind the hollow, so it never crosses the number. */
.hook {
  z-index: 0;
  top: 0;
  left: 0;
}

.hole {
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  min-width: 100px;
  height: 50px;
  padding: 0 11px;
  font-family: var(--ss-x-label);
}

.n {
  flex: none;
  font-size: 42px;
  line-height: 48px;
}

.one {
  color: var(--quiet);
}

.new .hook {
  animation: grow 0.8s ease-out;
}

.new .n {
  animation: more 0.6s ease-out;
}

@keyframes more {
  35% {
    transform: scale(1.35);
  }
}
`,
};
