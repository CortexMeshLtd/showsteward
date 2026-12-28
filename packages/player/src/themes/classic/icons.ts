/** The icons the four themes draw, in the colour of the words beside them: ShowSteward's own drawings (docs/v2/mockups/assets/ds.js). */
import { ICON_PATHS, ICON_STROKE, ICON_VIEWBOX } from "../../animation/icons.js";
import { css } from "../theme-html.js";

export const ICONS = {
  ...ICON_PATHS,
  command: "M5 8l4 4-4 4M12 17h7",
  volume: "M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12",
  film: "M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM8 4v16M16 4v16M3 9h5M3 15h5M16 9h5M16 15h5",
} as const;

export const icon = (name: keyof typeof ICONS): string => `<svg class="icon ${name}" viewBox="${ICON_VIEWBOX}"><path d="${ICONS[name]}"></path></svg>`;

export const ICON = css`
.icon {
  flex: none;
  fill: none;
  stroke: currentColor;
  stroke-width: ${ICON_STROKE};
  stroke-linecap: round;
  stroke-linejoin: round;
}
`;
