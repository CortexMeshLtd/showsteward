/**
 * An instant replay (O-14): the clip over the whole stage in a frame, with a tag, how far it has got and a thin line for it.
 * It is wiped in from the left behind a bright line, and off to the right.
 */
import { css, html } from "../theme-html.js";
import type { ClassicHtml } from "./classic-html.js";
import { ICON, icon } from "./icons.js";
import { BIG_CARD } from "./parts.js";

export const REPLAY: ClassicHtml = {
  html: html`<div class="clip">
  <slot name="video"></slot>
  <div class="frame"></div>
  <div class="bar"><div class="fill"></div></div>
</div>
<div class="edge"></div>
<div class="card">${icon("film")}Replay<span class="time">{at} / {length}</span></div>`,
  css: css`${BIG_CARD}${ICON}
.clip,
.edge,
::slotted(*) {
  position: absolute;
  inset: 0;
}

::slotted(*) {
  width: 100%;
  height: 100%;
  object-fit: cover;
  background: #000;
}

.frame {
  position: absolute;
  inset: 27px;
  border: 7px solid var(--ss-main);
  border-radius: var(--ss-corners);
  box-shadow:
    0 0 46px color-mix(in srgb, var(--ss-main) 55%, transparent),
    inset 0 0 38px color-mix(in srgb, var(--ss-main) 35%, transparent);
}

.card {
  position: absolute;
  top: 5%;
  left: 3.2%;
  max-width: 60%;
  overflow: hidden;
  font-size: calc(40px * var(--ss-size));
  font-weight: 800;
  letter-spacing: 0.12em;
  text-overflow: ellipsis;
  text-transform: uppercase;
  white-space: nowrap;
  transition:
    opacity calc(var(--wipe) * 1s) ease-out,
    transform calc(var(--wipe) * 1s) ease-out;
}

.coming-in .card {
  animation: come 0.3s ease-out;
}

@keyframes come {
  from {
    opacity: 0;
    transform: translateY(20px);
  }
}

.going-out .card {
  opacity: 0;
  transform: translateX(-38px);
}

.icon {
  width: calc(42px * var(--ss-size));
  height: calc(42px * var(--ss-size));
  margin-right: 10px;
  vertical-align: -8px;
}

.time {
  margin-left: 15px;
  font-size: 0.8em;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0;
  opacity: 0.85;
}

.bar {
  position: absolute;
  right: 3.2%;
  bottom: 4.6%;
  left: 3.2%;
  height: 10px;
  overflow: hidden;
  border-radius: 19px;
  background: #ffffff4d;
}

.fill {
  width: calc(var(--share) * 100%);
  height: 100%;
  background: var(--ss-main);
}

/* As wide as the stage and moved across it: the line is what goes in front. */
.edge {
  opacity: 0;
}

.edge::after {
  content: "";
  position: absolute;
  top: 0;
  right: -6px;
  bottom: 0;
  width: 12px;
  background: var(--ss-main);
  box-shadow:
    0 0 58px var(--ss-main),
    0 0 19px #fff;
}

.coming-in .clip {
  animation: wipe-in calc(var(--wipe) * 1s) linear both;
}

.going-out .clip {
  animation: wipe-out calc(var(--wipe) * 1s) linear both;
}

.coming-in .edge,
.going-out .edge {
  animation: across calc(var(--wipe) * 1s) linear both;
}

@keyframes wipe-in {
  from {
    clip-path: inset(0 100% 0 0);
  }

  to {
    clip-path: inset(0);
  }
}

@keyframes wipe-out {
  from {
    clip-path: inset(0);
  }

  to {
    clip-path: inset(0 0 0 100%);
  }
}

@keyframes across {
  from {
    opacity: 1;
    transform: translateX(-100%);
  }

  99.9% {
    opacity: 1;
  }

  to {
    opacity: 0;
    transform: translateX(0);
  }
}
`,
  clean: css`
.frame {
  border: 0;
  box-shadow: none;
}

.edge::after {
  box-shadow: 0 0 38px #0009;
}
`,
  neon: css`
.frame {
  box-shadow:
    0 0 31px var(--ss-main),
    inset 0 0 31px var(--ss-main);
}
`,
  /** A paper frame with stitches. */
  cosy: css`
.frame {
  border: 10px solid var(--ss-fill-top);
  box-shadow:
    0 0 0 6px var(--ss-x-edge),
    inset 0 0 0 6px var(--ss-x-edge);
  outline: 4px dashed var(--ss-border-colour);
  outline-offset: -25px;
}

.card {
  letter-spacing: 0.02em;
  text-transform: none;
}

.bar {
  background: var(--ss-x-track);
}
`,
};
