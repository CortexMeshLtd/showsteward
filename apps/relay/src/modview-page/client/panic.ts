/**
 * The panic button for a mod given it (MV-15): held for a second, as on the streamer's deck and dashboard, then the
 * streamer's own panic steps run on their ShowSteward. Let go early and nothing happens. While it is held the page
 * doesn't redraw, so the button under the finger stays the same one.
 */
import { button, h, icon } from "./dom.js";
import { OWN_HOLD } from "./press.js";
import type { Ctl } from "./types.js";

const HOLD_MS = 1000;

export interface Holding {
  /** Set while a press is held: redraws wait until it ends. */
  active: boolean;
}

export function panicButton(ctl: Ctl, holding: Holding, onHint: (on: boolean) => void, wide: boolean): HTMLElement {
  const live = ctl.m.views.live;
  const on = live?.panic.on === true;
  if (on) {
    return wide
      ? h(
          "div",
          { class: "pkey64 on", attrs: { role: "status" } },
          icon("siren", "sm"),
          h("span", null, "Panic is on"),
          button("sm", "Undo", () => void ctl.act({ type: "panic.undo" })),
        )
      : h(
          "div",
          { class: "pkey on", attrs: { role: "status" } },
          icon("siren"),
          h("span", null, "Panic is on"),
          button("sm", "Undo", () => void ctl.act({ type: "panic.undo" })),
        );
  }
  const words = h("span", null, wide ? "Panic" : "Hold for panic");
  const key = h(
    "button",
    {
      class: wide ? "pkey64" : "pkey",
      attrs: { type: "button", title: "Hold for 1 second", "aria-label": "Panic button: hold for 1 second", [OWN_HOLD]: true },
    },
    icon("siren", wide ? "sm" : ""),
    words,
  );
  let started = 0;
  let frame = 0;
  const stop = (done: boolean): void => {
    if (!holding.active) return;
    holding.active = false;
    cancelAnimationFrame(frame);
    key.style.setProperty("--v", "0%");
    words.textContent = wide ? "Panic" : "Hold for panic";
    onHint(false);
    if (done) void ctl.act({ type: "panic.press" });
    else if (performance.now() - started < HOLD_MS) ctl.toast("Hold it for a second to press the panic button");
    ctl.redraw();
  };
  const step = (): void => {
    const held = performance.now() - started;
    key.style.setProperty("--v", `${Math.min(100, (held / HOLD_MS) * 100).toFixed(1)}%`);
    if (held >= HOLD_MS) stop(true);
    else frame = requestAnimationFrame(step);
  };
  const begin = (event: Event): void => {
    event.preventDefault();
    if (holding.active) return;
    holding.active = true;
    started = performance.now();
    words.textContent = "Keep holding";
    onHint(true);
    frame = requestAnimationFrame(step);
  };
  key.addEventListener("pointerdown", (event) => {
    key.setPointerCapture(event.pointerId);
    begin(event);
  });
  for (const end of ["pointerup", "pointercancel", "lostpointercapture"] as const) key.addEventListener(end, () => stop(false));
  key.addEventListener("keydown", (event) => {
    if ((event.key === " " || event.key === "Enter") && !event.repeat) begin(event);
  });
  key.addEventListener("keyup", (event) => {
    if (event.key === " " || event.key === "Enter") stop(false);
  });
  key.addEventListener("contextmenu", (event) => event.preventDefault());
  return key;
}
