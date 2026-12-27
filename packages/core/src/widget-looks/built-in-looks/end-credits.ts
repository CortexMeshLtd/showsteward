import type { BuiltIn } from "./parts.js";

export const END_CREDITS: BuiltIn = {
  html: `<div class="shade"></div>
<div class="roll">
  <p class="big">{first}</p>
  <div class="group" each="group">
    <h5>{label}</h5>
    <div class="names">{names}</div>
  </div>
</div>
<div class="end">
  <p class="big">{last}</p>
  <p class="small">{time}</p>
</div>`,
  css: `/* Every size is a share of the box's width, so a smaller box rolls smaller credits. */
body {
  font: 600 2.5vw / 1.45 var(--ss-font);
  color: #fff;
  text-align: center;
  text-shadow: 0 0.2vw 0.6vw #000000d9;
  overflow-wrap: anywhere;
}

.shade {
  position: absolute;
  inset: 0;
  background: linear-gradient(90deg, transparent 10%, #180920db 28% 72%, transparent 90%);
}

.roll,
.end {
  position: absolute;
  left: 10%;
  right: 10%;
}

/* From under the box to above it, in exactly the time you chose. */
.roll {
  top: 100%;
}

.rolling .roll {
  animation: roll calc(var(--length) * 1s) linear calc(var(--passed) * -1s) forwards;
}

/* With less movement: about a boxful at a time. */
.still .roll {
  animation-timing-function: steps(calc(var(--names) / 10 + 3), start);
}

.over .roll {
  visibility: hidden;
}

.end {
  top: 50%;
  transform: translateY(-50%);
  visibility: hidden;
}

.over .end {
  visibility: visible;
  animation: come 0.9s ease-out;
}

p,
h5 {
  margin: 0;
}

.big {
  font-size: 4.6vw;
  font-weight: 800;
  line-height: 1.15;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  text-wrap: balance;
}

.group {
  margin-top: 3.4vw;
}

h5 {
  margin-bottom: 0.9vw;
  font-size: 1.7vw;
  letter-spacing: 0.24em;
  text-transform: uppercase;
  color: var(--ss-accent);
}

/* What ShowSteward writes after a name: "14 months". */
.ss-detail {
  font-size: 1.7vw;
  font-weight: 500;
  opacity: 0.85;
}

.small {
  margin-top: 1.2vw;
}

@keyframes roll {
  to {
    transform: translateY(calc(-100% - 100vh));
  }
}

@keyframes come {
  from {
    opacity: 0;
  }
}
`,
  empty: '<p>{first}</p>\n<div each="group">\n  <p>{label}</p>\n  <p>{names}</p>\n</div>\n<p>{last}</p>\n<p>{time}</p>',
};
