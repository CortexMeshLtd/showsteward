/** The latest follower and the latest donation: a line in a hollow, and the sprig that grows over its corner for a new one. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { GROW, PLACED, TWIG, WOOD } from "./parts.js";

const CSS = css`${WOOD}${PLACED}${GROW}
.card {
  position: relative;
  padding: 14px 0 0 12px;
}

.twig {
  top: 0;
  left: 0;
  width: 96px;
  height: 32px;
}

.hole {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 36px;
  padding: 0 16px 1px 18px;
}

/* Where there is no room, the small words give way before the name does. */
.lb {
  flex: 0 1000 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.name {
  font-size: 28px;
  line-height: 34px;
}

.num {
  font-family: var(--ss-x-label);
}

.new .twig {
  animation: grow 0.8s ease-out;
}
`;

export const LATEST_FOLLOWER: ThemeHtml = {
  html: html`<div class="card">${TWIG}<div class="hole"><span class="lb">{label}</span><b class="name one jo">{name}</b></div></div>`,
  css: CSS,
};
export const LATEST_DONATION: ThemeHtml = {
  html: html`<div class="card">${TWIG}<div class="hole"><span class="lb">{label}</span><b class="name one jo">{name}</b><span class="num">{amount}</span></div></div>`,
  css: CSS,
};
