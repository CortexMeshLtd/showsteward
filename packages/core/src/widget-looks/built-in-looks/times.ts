import { BOX, card, label, NO_LABEL, type BuiltIn } from "./parts.js";

export const NEXT_STREAM: BuiltIn = {
  html: `<div class="card">
  <div class="label">{label}</div>
  <div class="when">{when}</div>
  <div class="what">{what}</div>
</div>`,
  css: `${BOX.replace("padding: 46px", "padding: calc(46px * min(1, var(--ss-size)))")}

/* Everything on the card goes with the size of the time. */
${card("\n  text-align: var(--ss-align);")
  .replace("17px 31px", "0.435em 0.87em 0.478em")
  .replace("calc(35px * var(--ss-size))", "calc(88px * var(--ss-size))")
  .replace("0 0 46px", "0 0 calc(46px * min(1, var(--ss-size)))")}

${label(23).replace("calc(23px * var(--ss-size))", "0.326em")}

${NO_LABEL}

.when {
  font-weight: 800;
  line-height: 1.15;
  font-variant-numeric: tabular-nums;
  text-wrap: balance;
}

.what {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  margin-top: 0.3em;
  overflow: hidden;
  font-size: 0.435em;
  font-weight: 600;
  opacity: 0.92;
}

.what:empty {
  display: none;
}
`,
  empty: "<p>{when}</p>\n<p>{what}</p>",
};

export const COUNTDOWN: BuiltIn = {
  html: `<div class="card">
  <div class="label">{label}</div>
  <div class="time">{time}</div>
</div>`,
  css: `${BOX}

${card("\n  text-align: var(--ss-align);")}

${label(23)}

${NO_LABEL}

.time {
  font-size: calc(64px * var(--ss-size));
  line-height: 1.1;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

/* For a bar that runs down: width: calc(var(--percent) * 1%). */
`,
  empty: "<p>{label}</p>\n<p>{time}</p>",
};
