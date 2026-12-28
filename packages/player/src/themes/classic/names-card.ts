/** What the heist's and the giveaway's card share: large words with a time, a bar that runs down, and a list of names. */
import { css } from "../theme-html.js";
import type { ClassicHtml } from "./classic-html.js";
import { COMES } from "./live-card.js";
import { CARD, LABEL, ROOM, WIDE, ZOOM } from "./parts.js";

/** All its sizes are in pixels, so the text size draws the whole card larger. */
export const NAMES_CARD = css`${CARD}${LABEL}${COMES}${ZOOM}${WIDE("540px")}
body {
  box-sizing: border-box;
  padding: ${ROOM};
}

.card {
  padding: 8px 19px 11px;
  font-size: 31px;
  overflow-wrap: normal;
}

.label {
  font-size: 23px;
}

.head {
  display: flex;
  align-items: baseline;
  gap: 14px;
}

.heading {
  min-width: 0;
  overflow: hidden;
  font-size: 34px;
  font-weight: 800;
  line-height: 1.2;
}

.time {
  flex: none;
  margin-left: auto;
  font-size: 38px;
  font-weight: 900;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.time:empty {
  display: none;
}

.last-call .time {
  color: var(--ss-main);
  animation: pulse 600ms ease-in-out infinite alternate;
}

@keyframes pulse {
  to {
    transform: scale(1.07);
  }
}

.bar {
  height: 11px;
  margin-top: 4px;
  border-radius: 11px;
  background: #80808059;
  overflow: hidden;
}

.fill {
  width: calc(var(--percent) * 1%);
  height: 100%;
  border-radius: 11px;
  background: var(--ss-main);
  transition: width 1s linear;
}

.rows {
  margin-top: 5px;
}

.rows:not(:has(.name)) {
  display: none;
}

.row {
  display: flex;
  align-items: center;
  gap: 11px;
  margin: 0 -9px;
  padding: 1px 9px;
  border-radius: 7px;
  font-size: 29px;
  font-weight: 600;
  line-height: 1.25;
  white-space: nowrap;
}

.name {
  min-width: 0;
  overflow: hidden;
  font-weight: 800;
  text-overflow: ellipsis;
}

.amount {
  margin-left: auto;
  padding-left: 15px;
  font-variant-numeric: tabular-nums;
  opacity: 0.9;
}

.amount:empty {
  display: none;
}

.newest {
  background: color-mix(in srgb, var(--ss-main) 26%, transparent);
}

.row.new {
  animation: arrive 500ms ease-out;
}

@keyframes arrive {
  from {
    opacity: 0;
    transform: translateY(-23px);
  }
}

.foot {
  display: flex;
  justify-content: space-between;
  gap: 0 19px;
  margin-top: 4px;
  font-size: 23px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  color: var(--ss-accent);
}

.foot > :empty {
  display: none;
}
`;

/** Each theme's own of it. */
export const NAMES_OWN: Required<Pick<ClassicHtml, "marquee" | "clean" | "neon" | "cosy">> = {
  marquee: css`
.row + .row {
  border-top: 1.5px dotted #ffe6b066;
}
`,
  clean: css`
.card :is(.heading, .time) {
  font-weight: 300;
}

.bar {
  background: #ffffff40;
}

.newest {
  background: none;
  border-radius: 0;
  box-shadow: inset calc(var(--ss-x-line) / 2) 0 0 var(--ss-main);
}

.foot {
  color: inherit;
  opacity: 0.88;
}
`,
  neon: css`
.card .time {
  color: var(--ss-x-number);
  text-shadow: 0 0 14px var(--ss-x-number);
}

.card .amount {
  color: var(--ss-x-number);
  opacity: 1;
}

.row + .row {
  border-top: 1.5px solid color-mix(in srgb, var(--ss-main) 35%, transparent);
}
`,
  cosy: css`
.bar {
  background: var(--ss-x-track);
}

.newest {
  background: #fbe1d0;
}

.row + .row {
  border-top: 1.5px dashed var(--ss-border-colour);
}
`,
};
