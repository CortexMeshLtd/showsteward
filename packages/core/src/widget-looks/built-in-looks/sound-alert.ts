/**
 * The built-in look of a sound's small alert, as HTML and CSS (packages/player/src/sounds/small-alert.ts, page/player.css):
 * one line, where a long name ends in "…" before the sound's name is cut. It comes in as the built-in one does, and then is
 * gone at once.
 */
import type { BuiltIn } from "./parts.js";

export const SOUND_ALERT: BuiltIn = {
  html: `<div class="card">
  <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" />
  </svg>
  <div class="line"><span each="piece">{words}</span></div>
</div>`,
  css: `/* It is put in the corner by itself, with 46px left round it for the glow. */
.card {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 17px;
  max-width: 100%;
  padding: 15px 35px 15px 25px;
  font: 600 calc(36px * var(--ss-size)) / 1.3 var(--ss-font);
  color: var(--ss-card-text);
  background: var(--ss-card);
  border: var(--ss-border);
  border-radius: var(--ss-corners);
  box-shadow: var(--ss-shadow);
  text-shadow: var(--ss-text-shadow);
}

.coming-in .card {
  animation: come 0.3s ease-out backwards;
}

.icon {
  flex: none;
  width: 42px;
  height: 42px;
  fill: none;
  stroke: var(--ss-accent);
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.line {
  display: flex;
  min-width: 0;
  white-space: pre;
}

.line > * {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* The viewer's name gives way first, so the sound's name is never cut. */
.line > .name {
  flex-shrink: 1000;
  font-weight: 800;
}

.line > .sound {
  flex: none;
  font-weight: 800;
  color: var(--ss-accent);
}

@keyframes come {
  from {
    opacity: 0;
    transform: translateY(20px);
  }
}
`,
  empty: "<p>{line}</p>",
};
