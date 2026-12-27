/**
 * What the built-in looks of the cards that come and go have in common (decision 72, "The other widgets"): the card as
 * page/player.css draws it, its comings and goings, a bar, and the small "Test" tag. Every size is in em, so the streamer's
 * text size makes the whole card larger.
 */
/** `px`: the size of its words at the usual text size. */
export const cardCss = (px: number, extra = ""): string => `body {
  box-sizing: border-box;
  /* Room round the card for its glow, which the widget's box cuts off. */
  padding: 46px;
}

/* A part with nothing in it takes no room. */
.card :is(span, b, .person):empty {
  display: none;
}

.card {
  box-sizing: border-box;
  width: 100%;
  padding: 0.65em 0.9em 0.75em;
  font: 600 calc(${px}px * var(--ss-size)) / 1.3 var(--ss-font);
  color: var(--ss-card-text);
  background: var(--ss-card);
  border: 4px solid var(--ss-accent);
  border-radius: 21px;
  box-shadow: 0 0 46px color-mix(in srgb, var(--ss-accent) 45%, transparent);
  overflow-wrap: anywhere;${extra}
}

.coming .card {
  animation: come 0.4s ease-out backwards;
}

/* It is taken off the page after 0.4 seconds, as the built-in card is. */
.going .card {
  animation: go 0.4s ease-in forwards;
}

@keyframes come {
  from {
    opacity: 0;
    transform: translateY(-46px);
  }
}

@keyframes go {
  to {
    opacity: 0;
    transform: translateY(-46px);
  }
}

.label {
  display: flex;
  align-items: center;
  gap: 0.5em;
  font-size: 0.667em;
  font-weight: 700;
  letter-spacing: 0.3em;
  text-transform: uppercase;
  color: var(--ss-accent);
}

.test {
  padding: 0.05em 0.45em;
  border-radius: 0.3em;
  font-size: 0.85em;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  background: #f6c64f;
  color: #2a1c00;
}`;

export const LABEL_HTML = `<div class="label"><span>{label}</span><span class="test">{test}</span></div>`;

/** A bar as wide as \`--percent\` says. */
export const barCss = (height: string, colour = "var(--ss-accent)", over = "0.4s ease-out"): string => `.bar {
  height: ${height};
  border-radius: ${height};
  background: #80808059;
  overflow: hidden;
}

.fill {
  width: calc(var(--percent) * 1%);
  height: 100%;
  border-radius: inherit;
  background: ${colour};
  transition: width ${over};
}`;

/** The small words along the bottom, at each side. */
export const FOOT_CSS = `.foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0 0.833em;
  font-size: 0.667em;
  font-variant-numeric: tabular-nums;
  opacity: 0.85;
}

.foot * {
  margin-top: 0.75em;
}`;

/** For the last seconds, and a winner. */
export const PULSE_CSS = `@keyframes pulse {
  to {
    transform: scale(1.07);
  }
}`;
