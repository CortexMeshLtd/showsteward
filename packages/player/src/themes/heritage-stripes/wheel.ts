/** The wheel, in a whitewall tyre with a roundel for a hub cap, and the burst of an emote several people sent at once. */
import { EMOTES, EMOTES_CSS } from "../floating-emotes.js";
import { WHEEL_CSS, WHEEL_FACE } from "../turning-wheel.js";
import { css, html, type ThemeHtml } from "../theme-html.js";
import { CARD, COLOURS } from "./parts.js";

export const WHEEL: ThemeHtml = {
  html: html`<div class="stage">
  <div class="tyre">
    <div class="face">${WHEEL_FACE}</div>
    <i class="pointer"></i>
    <i class="hub"></i>
  </div>
  <div class="card">
    <div class="top"><span class="lb">{label}</span><span class="test">{test}</span></div>
    <div class="fu result">{result}</div>
  </div>
</div>`,
  css: css`${COLOURS}${CARD}${WHEEL_CSS}
/* In em, of which the box's shorter side has 56.25. */
.stage {
  --wheel-first: var(--one);
  --wheel-second: var(--two);
  --wheel-third: var(--three);
  --wheel-between: var(--cream);
  --wheel-on-first: var(--on-one);
  --wheel-on-second: lab(from var(--two) clamp(8, (52 - l) * 999, 97) 0 0);
  --wheel-on-third: lab(from var(--three) clamp(8, (52 - l) * 999, 97) 0 0);
  --wheel-on-between: var(--ink);
  position: absolute;
  inset: 0;
  font-family: var(--ss-font);
  font-size: calc(100cqmin / 56.25);
}

.coming .stage {
  animation: come 0.4s cubic-bezier(0.2, 0.8, 0.3, 1) both;
}

.going .stage {
  animation: go 0.4s ease-in both;
}

/* It rolls in, and off. */
@keyframes come {
  from {
    opacity: 0;
    transform: translateX(-30em) rotate(-70deg);
  }
}

@keyframes go {
  to {
    opacity: 0;
    transform: translateX(30em) rotate(70deg);
  }
}

/* The tyre, its white wall, and the three stripes round the rim. */
.tyre {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 49em;
  height: 49em;
  transform: translate(-50%, -50%);
  border-radius: 50%;
  background: radial-gradient(
    closest-side,
    var(--three) 87.500%,
    var(--two) 87.700% 89.700%,
    var(--one) 89.900% 91.900%,
    var(--ink) 92.100% 93%,
    var(--cream) 93.200% 95.800%,
    #14181b 96%
  );
  filter: drop-shadow(0 0.6em 1em #00000080);
}

.face {
  position: absolute;
  inset: 3.6em;
  border-radius: 50%;
}

.wheel {
  --rim: var(--ink);
  border: 0.45em solid var(--rim);
  font-weight: 600;
}

/* A stripe of paint down to a point. */
.pointer {
  position: absolute;
  left: 50%;
  top: -1.4em;
  z-index: 2;
  width: 5.4em;
  height: 7.4em;
  transform: translateX(-50%);
  background: var(--ink);
  clip-path: polygon(0 0, 100% 0, 100% 45%, 50% 100%, 0 45%);
}

.pointer::before {
  content: "";
  position: absolute;
  inset: 0.5em 0.6em 0.95em;
  background: linear-gradient(90deg, var(--stripes));
  clip-path: polygon(0 0, 100% 0, 100% 42%, 50% 100%, 0 42%);
}

/* The hub cap: a roundel with the stripes across it. */
.hub {
  position: absolute;
  left: 50%;
  top: 50%;
  z-index: 2;
  width: 8em;
  height: 8em;
  border: 0.5em solid var(--ink);
  border-radius: 50%;
  background: linear-gradient(transparent 36%, var(--one) 36% 45.300%, var(--two) 45.300% 54.600%, var(--three) 54.600% 64%, transparent 64%), var(--cream);
  transform: translate(-50%, -50%);
}

.card {
  position: absolute;
  left: 50%;
  bottom: 6%;
  z-index: 3;
  display: none;
  width: max-content;
  max-width: 78%;
  padding: 0.35em 1.5em 0.95em;
  overflow: hidden;
  font-size: calc(2em * var(--ss-size));
  background: linear-gradient(var(--stripes)) 0 100% / 100% 0.5em no-repeat, var(--cream);
  zoom: 1;
  transform: translateX(-50%);
}

.landed .card {
  display: block;
  animation: wipe 0.5s cubic-bezier(0.3, 0.8, 0.4, 1) both;
}

@keyframes wipe {
  from {
    clip-path: inset(-20px 100% -20px -20px);
  }

  to {
    clip-path: inset(-20px);
  }
}

.top {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5em;
}

.lb,
.test {
  font-size: 0.85em;
  line-height: 1.5;
}

.result {
  overflow-wrap: anywhere;
  font-size: 1.8em;
  line-height: 1.15;
  text-align: center;
}
`,
};

export const EMOTE_WALL: ThemeHtml = {
  html: html`${EMOTES}<div class="combo" each="combo">
  <div class="burst">
    <div class="lines"></div>
    <div class="roundel"></div>
    <div class="big">{emote}</div>
    <div class="card">
      <div class="row"><b class="fu one name">{name}</b><b class="fu num times">{times}</b></div>
      <div class="lb">{people}</div>
    </div>
  </div>
</div>`,
  css: css`${COLOURS}${CARD}${EMOTES_CSS}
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

/* The stripes go by behind the door number. */
.lines,
.roundel {
  position: absolute;
  left: 50%;
  top: 44%;
  transform: translate(-50%, -50%);
}

.lines {
  width: min(900px, 100%);
  height: 108px;
  background: linear-gradient(var(--stripes));
  mask: linear-gradient(90deg, transparent, #000 18% 82%, transparent);
  animation: by 0.7s cubic-bezier(0.2, 0.8, 0.3, 1) 0.1s backwards;
}

@keyframes by {
  from {
    clip-path: inset(0 100% 0 0);
  }

  to {
    clip-path: inset(0);
  }
}

.roundel {
  width: 400px;
  height: 400px;
  border-radius: 50%;
  background: radial-gradient(
    closest-side,
    var(--cream) 78%,
    var(--three) 78.500% 84%,
    var(--two) 84.400% 90%,
    var(--one) 90.400% 96%,
    var(--ink) 96.400% 99.500%,
    transparent
  );
}

.big {
  --big: 230px;
  --tile: var(--one);
  position: absolute;
  left: 50%;
  top: 44%;
  transform: translate(-50%, -50%);
  font-family: var(--ss-font);
}

.big .ss-picture {
  position: relative;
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
  top: min(44% + 212px / var(--ss-size), 100% - 112px);
  max-width: 80%;
  padding: 4px 34px 9px;
  text-align: center;
  border-radius: calc(var(--ss-corners) * 1.6) 0;
  transform: translateX(-50%);
}

.no-label .card {
  display: none;
}

.row {
  display: flex;
  justify-content: center;
  gap: 14px;
  font-size: 42px;
  line-height: 54px;
}

.times {
  color: var(--deep);
}

.lb {
  font-size: 23px;
  line-height: 28px;
}
`,
};
