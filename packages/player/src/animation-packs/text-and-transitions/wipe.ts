/** A bright band sweeps across, and covers the whole screen at its middle: change scene then. */
import { css, html, type BaseAnimation } from "../base.js";

export const wipe: BaseAnimation = {
  html: html`<div class="sweep">
    <i class="band"></i>
    <i class="edge back"></i>
    <i class="edge front"></i>
  </div> `,
  css: css`
    /* It is a point, 1600 px off the left, that everything here is round. */
    .sweep {
      position: absolute;
      left: -1600px;
      top: 540px;
      animation: sweep 1s ease-in-out both;
    }

    .sweep i {
      position: absolute;
      height: 1700px;
      translate: -50% -50%;
      rotate: 12deg;
    }

    .band {
      width: 2700px;
      background: linear-gradient(
        90deg in srgb,
        color-mix(in srgb, var(--ss-accent) 0%, transparent),
        var(--ss-accent) 8%,
        #8a5cff 50%,
        var(--ss-accent-2) 92%,
        color-mix(in srgb, var(--ss-accent-2) 0%, transparent)
      );
    }

    .edge {
      width: 36px;
      background: #ffffff;
    }

    .front {
      left: 1340px;
      filter: drop-shadow(0 0 30px color-mix(in srgb, var(--ss-accent-2) 80%, transparent));
    }

    .back {
      left: -1340px;
      filter: drop-shadow(0 0 30px color-mix(in srgb, var(--ss-accent) 80%, transparent));
    }

    @keyframes sweep {
      to {
        translate: 5120px 0;
      }
    }
  `,
};
