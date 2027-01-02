/**
 * What a Wishlist gift alert is for (decision 110): the item's picture, or the theme's gift icon while there is none, as for a
 * surprise or a picture that couldn't be had. Each theme's alert says where it is, how big it is and what is round it.
 */
import { css, html } from "./theme-html.js";

/** `icon`: the theme's drawing of a gift, an svg. */
export const wish = (icon: string): string => html`<div class="wish">${icon}{picture}</div>`;

/** Goes after the theme's own rules for its icons. */
export const WISH = css`
/* HTML of the streamer's own is told the picture's address as words, which are no good to a viewer: they have no size. */
.wish {
  display: none;
  overflow: hidden;
  font-size: 0;
}

.wishlist-gift .wish {
  display: grid;
  place-items: center;
}

.wish svg {
  display: block;
  width: 62%;
  height: 62%;
  fill: currentColor;
}

.wish img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.wish:has(img) svg {
  display: none;
}

/* One that is fully funded has the item where a name would be. One too long for a line has two, and "…" only after those. */
.wishlist-gift :is(.title, .title *, .name *)[data-cut] {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  font-size: 40px;
  line-height: 48px;
  white-space: normal;
  overflow-wrap: anywhere;
}

.wishlist-gift .title:has(> [data-cut]) {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-content: center;
  min-height: 1lh;
}
`;
