import { BOX, card, label, NO_LABEL, rowIcons, rowIconsCss, type BuiltIn } from "./parts.js";

const LIST_BOX = BOX.replace("align-items: center", "align-items: flex-start");

export const LEADERBOARD: BuiltIn = {
  html: `<div class="card">
  <div class="label">{label}</div>
  <div class="viewer" each="viewer">
    <span class="place">{place}</span>
    <span class="name">{name}</span>
    <span class="amount">{amount}</span>
  </div>
  <div class="nobody">{nobody}</div>
</div>`,
  css: `${LIST_BOX}

${card("\n  width: 100%;").replace("17px 31px", "21px 27px 23px")}

${label(23)}

${NO_LABEL}

.viewer {
  display: grid;
  grid-template-columns: calc(42px * var(--ss-size)) minmax(0, 1fr) auto;
  align-items: center;
  column-gap: 15px;
  margin: 0 -12px;
  padding: 9px 12px;
  border-radius: 12px;
  font-size: calc(31px * var(--ss-size));
  font-weight: 800;
  white-space: nowrap;
}

.viewer + .viewer {
  border-top: 2px solid #80808059;
}

.place {
  text-align: center;
  font-weight: 900;
  opacity: 0.8;
}

.first .place {
  color: var(--ss-accent);
  opacity: 1;
}

.name {
  overflow: hidden;
  text-overflow: ellipsis;
}

.amount {
  font-variant-numeric: tabular-nums;
}

/* Someone who has just moved up. */
.up {
  background: color-mix(in srgb, var(--ss-accent) 26%, transparent);
}

.up .amount {
  animation: bump 0.6s ease-in-out infinite alternate;
}

.nobody {
  font-size: calc(29px * var(--ss-size));
  font-weight: 600;
  opacity: 0.75;
}

@keyframes bump {
  to {
    transform: scale(1.12);
  }
}
`,
  empty: '<p each="viewer">{place} {name} {amount}</p>\n<p>{nobody}</p>',
};

const ICON_OF = {
  "top-cheerer": "zap",
  "top-gifter": "gift",
  "biggest-donation": "dollar",
  "top-donor": "heart",
  "biggest-cheer": "zap",
  "biggest-raid": "send",
} as const;

export const STREAM_TOPS: BuiltIn = {
  html: `<div class="card">
  <div class="label">{label}</div>
  <div class="row" each="row">
    <svg class="icon" viewBox="0 0 24 24">
${rowIcons("      ", ICON_OF)}
    </svg>
    <div class="words">
      <div class="kind">{kind}</div>
      <div class="name">{name}</div>
    </div>
    <span class="amount">{amount}</span>
  </div>
</div>`,
  css: `${LIST_BOX}

${card("\n  width: 100%;").replace("17px 31px", "21px 27px 23px")}

${label(23)}

${NO_LABEL}

.row {
  display: flex;
  align-items: center;
  gap: 19px;
  margin: 0 -12px;
  padding: 11px 12px;
  border-radius: 12px;
  transition: background 2s ease-in;
}

.row + .row {
  border-top: 2px solid #80808059;
}

${rowIconsCss(ICON_OF, "calc(42px * var(--ss-size))")}

.words {
  flex: 1;
  min-width: 0;
}

.kind {
  font-size: calc(20px * var(--ss-size));
  letter-spacing: 0.16em;
  text-transform: uppercase;
  opacity: 0.85;
}

.name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 800;
  line-height: 1.25;
}

.empty .name {
  font-weight: 600;
  opacity: 0.62;
}

.amount {
  font-size: calc(31px * var(--ss-size));
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

/* Someone has taken the lead, or got further ahead. */
.row.new {
  background: color-mix(in srgb, var(--ss-accent) 26%, transparent);
  transition: none;
}

.new .amount {
  animation: bump 0.5s ease-in-out 2 alternate;
}

@keyframes bump {
  to {
    transform: scale(1.12);
  }
}
`,
  empty: '<p each="row">{kind}: {name} {amount}</p>',
};
