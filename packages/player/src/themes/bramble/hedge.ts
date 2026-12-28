/** What grows tall: up the sides of the end credits and of a replay, and round the corners of a picture. */
import { css, html } from "../theme-html.js";
import { fruit, path, sprig, stem } from "./parts.js";

/** From the bottom of the stage to its top. `name` says where it is. */
export const HEDGE = (name: string): string =>
  html`<svg class="hedge ${name}" viewBox="0 0 140 1080">${path(
    stem(
      [
        [30, 1100],
        [130, 760],
        [-30, 420],
        [70, -20],
      ],
      34,
      3,
    ),
  )}${path(
    stem(
      [
        [70, 1100],
        [-40, 860],
        [100, 620],
        [24, 300],
      ],
      22,
      13,
    ),
    "stem thin",
  )}${path(
    stem(
      [
        [58, 700],
        [110, 640],
        [80, 560],
        [128, 500],
      ],
      13,
      9,
    ),
  )}${path(
    stem(
      [
        [40, 330],
        [90, 300],
        [70, 200],
        [122, 168],
      ],
      13,
      21,
    ),
  )}${fruit(128, 498, 13)}${fruit(24, 298, 12)}${fruit(122, 166, 12)}${fruit(96, 900, 13)}${fruit(18, 620, 11)}</svg>`;

/** Round one corner of a picture. */
export const TWINE = (name: string): string =>
  sprig(
    name,
    170,
    130,
    path(
      stem(
        [
          [6, 128],
          [2, 50],
          [40, 14],
          [164, 12],
        ],
        13,
        13,
      ),
    ) +
      path(
        stem(
          [
            [8, 74],
            [40, 70],
            [36, 44],
            [84, 40],
          ],
          8,
          9,
        ),
      ) +
      fruit(164, 13, 8) +
      fruit(86, 40, 7),
  );

export const HEDGE_CSS = css`
.hedge {
  position: absolute;
  top: 0;
  height: 100%;
  overflow: visible;
}

/* A second stem, nearer than the one behind it. */
.thin {
  fill: oklch(from var(--stem) calc(l + 0.08) c h);
}
`;
