import { BOX, card, label, NO_LABEL, rowIcons, rowIconsCss, type BuiltIn } from "./parts.js";

const ICON_OF = { follow: "heart", sub: "star", gift: "gift", cheer: "zap", raid: "send", donation: "dollar" } as const;

export const EVENT_LIST: BuiltIn = {
  html: `<div class="card">
  <div class="label">{label}</div>
  <div class="event" each="event">
    <svg class="icon" viewBox="0 0 24 24">
${rowIcons("      ", ICON_OF)}
    </svg>
    <span class="name">{name}</span>
    <span class="amount">{amount}</span>
  </div>
</div>`,
  css: `${BOX.replace("align-items: center", "align-items: flex-start")}

${card("\n  width: 100%;").replace("padding: 17px 31px", "padding: 21px 27px 23px")}

/* The same size whatever size the events are. */
${label(23).replace("calc(23px * var(--ss-size))", "23px")}

${NO_LABEL}

.event {
  display: flex;
  align-items: center;
  gap: 15px;
  margin: 0 -12px;
  padding: 9px 12px;
  border-radius: 12px;
  font-size: calc(28px * var(--ss-size));
  font-weight: 600;
  white-space: nowrap;
  animation: come 0.5s ease-out, lit 3s ease-out;
}

.label + .event {
  margin-top: 10px;
}

.event + .event {
  border-top: 2px solid #80808059;
}

${rowIconsCss(ICON_OF, "1.2em")}

.name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  font-weight: 800;
}

.amount {
  margin-left: auto;
  padding-left: 15px;
  font-variant-numeric: tabular-nums;
}

@keyframes come {
  from {
    opacity: 0;
    transform: translateY(-23px);
  }
}

/* The accent colour is behind a new event for 3 seconds. */
@keyframes lit {
  from,
  95% {
    background: color-mix(in srgb, var(--ss-accent) 26%, transparent);
  }
}
`,
  empty: '<p each="event">{name} {amount}</p>',
};
