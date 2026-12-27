/** The built-in looks of a poll and a prediction, as HTML and CSS (packages/player/src/widgets/poll.ts). */
import { barCss, cardCss, FOOT_CSS, LABEL_HTML } from "./card-parts.js";
import type { BuiltIn } from "./parts.js";

const css = (colour: string, extra = ""): string => `${cardCss(35)}

.question {
  margin-top: 0.162em;
  font-size: 1.028em;
  font-weight: 800;
  line-height: 1.25;
}

.choice {
  margin-top: 0.417em;
}

.words {
  display: flex;
  justify-content: space-between;
  gap: 0.69em;
  font-size: 0.806em;
}

.share {
  flex: none;
  font-variant-numeric: tabular-nums;
  opacity: 0.9;
}

/* Only the winner has its mark. */
.mark {
  display: none;
  margin-left: 0.414em;
  font-size: 0.828em;
  font-weight: 800;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: ${colour};
}

.won .mark {
  display: inline;
}

.won .words {
  font-weight: 800;
}

.won .fill {
  box-shadow: 0 0 0.667em ${colour};
}

.lost {
  opacity: 0.5;
}

${barCss("0.556em", colour)}

.bar {
  margin-top: 0.194em;
}
${extra}
${FOOT_CSS}
`;

export const POLL: BuiltIn = {
  html: `<div class="card">
  ${LABEL_HTML}
  <div class="question">{question}</div>
  <div class="choice" each="choice">
    <div class="words">
      <span>{name}<b class="mark">✓ Winner</b></span>
      <span class="share">{share}</span>
    </div>
    <div class="bar">
      <div class="fill"></div>
    </div>
  </div>
  <div class="foot">
    <span>{votes}</span>
    <span>{status}</span>
  </div>
</div>`,
  css: css("var(--ss-accent)"),
  empty: '<p>{question}</p>\n<p each="choice">{name}: {share}</p>\n<p>{status}</p>',
};

/** As the built-in card has them (poll.ts `outcomesFit`). An outcome comes after the label and the question. */
const FIT = [30, 26, 23, 21, 19, 17].map((px, i) => `.card:has(.choice:nth-child(${i + 7})) {\n  font-size: calc(${px}px * var(--ss-size));\n}`).join("\n\n");

export const PREDICTION: BuiltIn = {
  html: `<div class="card">
  ${LABEL_HTML}
  <div class="question">{question}</div>
  <div class="choice" each="outcome">
    <div class="words">
      <span>{name}<b class="mark">✓ Winner</b></span>
      <span class="share">{share}</span>
    </div>
    <div class="bar">
      <div class="fill"></div>
    </div>
    <div class="under">
      <span>{points}</span>
      <span>{people}</span>
    </div>
  </div>
  <div class="foot">
    <span>{points}</span>
    <span>{status}</span>
  </div>
</div>`,
  css: css(
    "var(--colour, var(--ss-accent))",
    `
.under {
  display: flex;
  justify-content: space-between;
  gap: 0.833em;
  margin-top: 0.25em;
  font-size: 0.667em;
  font-variant-numeric: tabular-nums;
  opacity: 0.85;
}

/* With more than four outcomes the card is smaller, so all of them fit. */
${FIT}
`,
  ),
  empty: '<p>{question}</p>\n<p each="outcome">{name}: {share}</p>\n<p>{status}</p>',
};
