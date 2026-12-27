import { card, label, NO_LABEL, type BuiltIn } from "./parts.js";

export const TEXT: BuiltIn = {
  html: `<div class="box">
  <div class="label">{label}</div>
  <div class="text">{text}</div>
</div>`,
  css: `/* Words alone, from the top of the box. */
.box {
  font: 400 calc(48px * var(--ss-size)) / 1.2 var(--ss-font);
  color: var(--ss-card-text);
  text-align: var(--ss-align);
  overflow-wrap: anywhere;
}

/* With a card behind them. */
body.on-card {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: var(--ss-align);
  padding: 46px;
}

${card("").replace(".card {", ".on-card .box {")}

${label(23)}

${NO_LABEL}

.text {
  white-space: pre-wrap;
}
`,
  empty: "<p>{text}</p>",
};
