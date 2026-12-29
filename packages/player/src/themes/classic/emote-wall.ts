/** Several people send the same emote at once (O-12): it bursts big in the middle of the emote wall, with rays behind it and how many under it. */
import { EMOTES, EMOTES_CSS } from "../floating-emotes.js";
import { css, html } from "../theme-html.js";
import type { ClassicHtml } from "./classic-html.js";
import { CARD } from "./parts.js";

export const EMOTE_WALL: ClassicHtml = {
  html: html`${EMOTES}<div class="combo" each="combo">
  <div class="burst">
    <div class="rays"></div>
    <div class="big">{emote}</div>
    <div class="card">
      <span class="name">{name}</span><span class="times">{times}</span>
      <div class="people">{people}</div>
    </div>
  </div>
</div>`,
  css: css`${CARD}${EMOTES_CSS}
.burst {
  position: absolute;
  inset: 0;
  animation: burst 0.45s cubic-bezier(0.2, 1.4, 0.4, 1);
}

.going .burst {
  opacity: 0;
  transform: scale(0.3);
  transition:
    opacity 0.5s ease-in,
    transform 0.5s ease-in;
}

@keyframes burst {
  from {
    opacity: 0;
    transform: scale(0.3);
  }
}

.rays {
  position: absolute;
  left: 50%;
  top: 44%;
  width: 883px;
  aspect-ratio: 1;
  border-radius: 50%;
  background: repeating-conic-gradient(from 0deg, #ffffff3d 0 5deg, transparent 5deg 15deg);
  mask: radial-gradient(circle, #000 18%, transparent 68%);
  transform: translate(-50%, -50%);
  animation: turn 24s linear infinite;
}

@keyframes turn {
  to {
    transform: translate(-50%, -50%) rotate(1turn);
  }
}

.big {
  --big: 250px;
  --tile: var(--ss-main);
  position: absolute;
  left: 50%;
  top: 44%;
  transform: translate(-50%, -50%);
  font-family: var(--ss-font);
  filter: drop-shadow(0 0 46px #ffffff73);
}

.big .ss-picture {
  animation: breathe 1.2s ease-in-out infinite alternate;
}

@keyframes breathe {
  to {
    transform: scale(1.08);
  }
}

.card {
  position: absolute;
  left: 50%;
  top: 66%;
  max-width: 80%;
  font-size: calc(46px * var(--ss-size));
  text-align: center;
  white-space: nowrap;
  transform: translateX(-50%);
}

.no-label .card {
  display: none;
}

.times {
  margin-left: 6px;
  font-size: 1.5em;
  font-weight: 900;
  color: var(--ss-main);
}

.people {
  font-size: 0.55em;
  font-weight: 600;
  letter-spacing: 0.04em;
  opacity: 0.85;
}
`,
  neon: css`
.times {
  color: var(--ss-x-number);
  text-shadow: 0 0 12px var(--ss-x-number);
}
`,
};
