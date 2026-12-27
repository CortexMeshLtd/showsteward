/**
 * MV-08: live controls, each shown only if given (alerts, read aloud, music, counters, the running order), MV-20's
 * mixer first among them, and MV-15's panic: the button is drawn by the shell (above the tabs on a phone, at the foot of the list on a computer);
 * here is what panic being on looks like, and the "Keep holding" hint.
 */
import { button, h, icon, type Child } from "../dom.js";
import { empty, panel } from "../parts.js";
import type { Screen } from "../screen.js";
import type { Ctl, ViewOf } from "../types.js";
import { minutesSeconds, num, plural } from "../words.js";

type Live = ViewOf<"live">;
type Sound = NonNullable<Live["mixer"]>["sounds"][number];

const mixerOf = (ctl: Ctl, live: Live): Sound[] | null => (ctl.m.ticks.has("live.mixer") ? (live.mixer?.sounds ?? null) : null);

/** Shows what was just done at once: the view that says so comes a moment later, and the slider would jump back until then. */
function heardAs(ctl: Ctl, id: string, change: Partial<Sound>): void {
  const sound = ctl.m.views.live?.mixer?.sounds.find((each) => each.id === id);
  if (sound) Object.assign(sound, change);
}

/** A microphone viewers don't hear: asked about, or the button that asks (MV-20's second and third phones). */
function askRow(ctl: Ctl, sound: Sound, ask: () => void): Child {
  const channel = ctl.m.channel ?? "";
  if (sound.asked === "waiting") return h("span", "small muted", `Waiting for ${channel} to say yes on their PC`);
  return h(
    "div",
    "ask",
    button("sm", "Ask to unmute", ask, { attrs: { "aria-label": `Ask to unmute ${sound.name}` } }),
    sound.asked === "not-now" ? h("span", "small muted", `${channel} said not now`) : null,
  );
}

function soundRow(ctl: Ctl, sound: Sound): HTMLElement {
  const key = `live.mixer.${sound.id}`;
  const typed = ctl.m.drafts.get(key);
  const volume = typed === undefined ? sound.volume : Number(typed);
  const waiting = sound.mustAsk && sound.asked === "waiting";
  const quiet = sound.muted || sound.mustAsk;
  const number = h("span", "num small val", quiet ? "Muted" : String(volume));
  const ask = (): void =>
    void ctl.act({ type: "mixer.askUnmute", soundId: sound.id }).then((ok) => {
      if (ok) heardAs(ctl, sound.id, { asked: "waiting" });
      ctl.redraw();
    });
  const mute = (): void => {
    if (sound.mustAsk) return ask();
    const muted = !sound.muted;
    void ctl.act({ type: "mixer.mute", soundId: sound.id, muted }).then((ok) => {
      if (ok) heardAs(ctl, sound.id, { muted });
      ctl.redraw();
    });
  };
  const slider = (): HTMLElement => {
    const box = h("input", {
      key,
      attrs: { type: "range", min: 0, max: 100, step: 1, "aria-label": `${sound.name}: volume on stream` },
      on: {
        input: (event) => {
          const value = (event.target as HTMLInputElement).value;
          ctl.setDraft(key, value);
          if (!sound.muted) number.textContent = value;
        },
        change: (event) => {
          const percent = Math.max(0, Math.min(100, Math.round(Number((event.target as HTMLInputElement).value))));
          void ctl.act({ type: "mixer.volume", soundId: sound.id, percent }).then((ok) => {
            // A microphone brought down to nothing is muted, which the next view says.
            if (ok && percent > 0) heardAs(ctl, sound.id, { volume: percent });
            ctl.m.drafts.delete(key);
            ctl.redraw();
          });
        },
      },
    });
    box.value = String(volume);
    return box;
  };
  return h(
    "div",
    `mxrow${quiet ? " muted" : ""}`,
    button("icon sm mxmute", icon(sound.icon, "sm"), waiting ? null : mute, {
      key: `${key}.mute`,
      attrs: { "aria-label": `Mute ${sound.name}`, "aria-pressed": quiet ? "true" : "false", title: sound.mustAsk ? "Ask to unmute" : "Mute or unmute" },
    }),
    h(
      "div",
      "grow",
      h("div", "row", h("b", "grow truncate", sound.name), waiting ? h("span", "chip warn", "Asked") : number),
      sound.mustAsk ? askRow(ctl, sound, ask) : slider(),
    ),
  );
}

/** MV-20: what viewers hear in the scene on air. Not there while the mixer is off, or without its tick. */
function mixer(ctl: Ctl, sounds: Sound[]): HTMLElement {
  return panel(
    h("h3", null, "Mixer"),
    [
      sounds.length === 0 ? empty("No sound is heard in the scene on air.") : sounds.map((sound) => soundRow(ctl, sound)),
      h("div", "mxfoot small dim", `What viewers hear, in the scene on air. ${ctl.m.channel ?? "The streamer"}'s headphones don't change.`),
    ],
    { head: [h("span", "spacer"), h("span", "chip", plural(sounds.length, "sound", "sounds"))], flush: true },
  );
}

function alerts(ctl: Ctl, live: Live): Child {
  if (!ctl.m.ticks.has("live.alerts")) return null;
  const a = live.alerts;
  const canReplay = ctl.m.ticks.has("live.activity") && typeof a.lastEntryId === "string";
  return panel(
    h("h3", null, "Alerts"),
    [
      h(
        "div",
        "row",
        a.paused ? h("span", "chip warn", "Paused") : a.playing ? h("span", "chip accent", "Playing") : h("span", "chip", "Nothing playing"),
        h("span", "truncate grow", a.playing ?? ""),
      ),
      h(
        "div",
        { class: "row", style: { gap: "8px" } },
        button(
          `grow${a.paused ? " on" : ""}`,
          [icon(a.paused ? "play" : "pause", "sm"), a.paused ? " Resume" : " Pause"],
          () => void ctl.act({ type: "alerts.pause", paused: !a.paused }),
          {
            attrs: { "aria-pressed": a.paused ? "true" : "false" },
          },
        ),
        button("grow", [icon("skip", "sm"), " Skip"], a.playing ? () => void ctl.act({ type: "alerts.skip" }) : null),
        ctl.m.ticks.has("live.activity")
          ? button("grow", [icon("history", "sm"), " Replay"], canReplay ? () => void ctl.act({ type: "activity.replay", entryId: a.lastEntryId! }) : null, {
              attrs: { title: "Replay the last alert" },
            })
          : null,
      ),
    ],
    { head: [h("span", "spacer"), a.waiting > 0 ? h("span", "chip", `${num(a.waiting)} waiting`) : null], bodyClass: "col tight" },
  );
}

function readAloud(ctl: Ctl, live: Live): Child {
  if (!ctl.m.ticks.has("live.readAloud")) return null;
  const r = live.readAloud;
  return panel(
    h("h3", null, "Read aloud"),
    [
      r.reading ? h("span", "small", r.reading) : h("span", "small dim", r.paused ? "Paused. Nothing is read until it is resumed." : "Nothing being read."),
      h(
        "div",
        "row wrap fit",
        button("grow", [icon("skip", "sm"), " Skip now"], r.reading ? () => void ctl.act({ type: "readAloud.skip" }) : null),
        button(
          `grow${r.paused ? " on" : ""}`,
          [icon(r.paused ? "play" : "pause", "sm"), r.paused ? " Resume read aloud" : " Pause read aloud"],
          () => void ctl.act({ type: "readAloud.pause", paused: !r.paused }),
          {
            attrs: { "aria-pressed": r.paused ? "true" : "false" },
          },
        ),
      ),
    ],
    { head: [h("span", "spacer"), r.paused ? h("span", "chip warn", "Paused") : r.reading ? h("span", "chip", "Reading") : null], bodyClass: "col tight" },
  );
}

/** `mixed`: its volume is the mixer's Music row, so there is one slider for it (MV-20). */
function music(ctl: Ctl, live: Live, wide: boolean, mixed: boolean): Child {
  if (!ctl.m.ticks.has("live.music")) return null;
  const m = live.music;
  if (m === null) return panel("Music", h("span", "small dim", "No music playing."), { bodyClass: "col tight" });
  const key = "live.volume";
  const typed = ctl.m.drafts.get(key);
  const volume = typed === undefined ? m.volume : Number(typed);
  const slider = h("input", {
    class: "grow",
    key,
    attrs: { type: "range", min: 0, max: 100, step: 1, "aria-label": "The volume on stream" },
    on: {
      input: (event) => {
        const value = (event.target as HTMLInputElement).value;
        ctl.setDraft(key, value);
        const shown = document.getElementById("live-volume");
        if (shown) shown.textContent = value;
      },
      change: (event) => {
        const percent = Math.max(0, Math.min(100, Math.round(Number((event.target as HTMLInputElement).value))));
        void ctl.act({ type: "music.volume", percent }).then(() => {
          ctl.m.drafts.delete(key);
          ctl.redraw();
        });
      },
    },
  });
  slider.value = String(volume);
  const art = h("div", "art", icon("music"));
  const play = (): void => void ctl.act({ type: "music.control", do: m.playing ? "pause" : "play" });
  const next = (): void => void ctl.act({ type: "music.control", do: "next" });
  const place = `${m.detail ? `${m.detail} · ` : ""}${minutesSeconds(m.positionSeconds)} of ${minutesSeconds(m.lengthSeconds)}`;
  return panel(
    "Music",
    wide || mixed
      ? [
          h(
            "div",
            "np",
            art,
            h("div", { class: "grow", style: { "min-width": "0" } }, h("b", null, m.title), h("div", "small muted", place)),
            button("icon", icon(m.playing ? "pause" : "play"), play, { attrs: { "aria-label": m.playing ? "Pause" : "Play" } }),
            button("icon", icon("next"), next, { attrs: { "aria-label": "Skip" } }),
          ),
          mixed
            ? null
            : h(
                "div",
                "row",
                h("span", "small muted", "On stream"),
                slider,
                h("span", { class: "num small", attrs: { id: "live-volume" }, style: { width: "24px" } }, String(volume)),
              ),
        ]
      : [
          h(
            "div",
            "np",
            art,
            h(
              "div",
              { class: "grow", style: { "min-width": "0" } },
              h("b", { class: "truncate", style: { display: "block" } }, m.title),
              h("span", "small muted", place),
            ),
          ),
          h(
            "div",
            { class: "row", style: { gap: "8px" } },
            button("grow", [icon(m.playing ? "pause" : "play", "sm"), m.playing ? " Pause" : " Play"], play),
            button("grow", [icon("next", "sm"), " Skip"], next),
          ),
          h(
            "div",
            "row",
            icon("volume", "sm dim"),
            slider,
            h("span", { class: "num small", attrs: { id: "live-volume" }, style: { width: "24px" } }, String(volume)),
          ),
          h("span", "small dim", "The volume on stream"),
        ],
    { bodyClass: "col tight" },
  );
}

function counters(ctl: Ctl, live: Live): Child {
  if (!ctl.m.ticks.has("live.counters")) return null;
  return panel(
    "Counters",
    live.counters.length === 0
      ? empty("No counters yet.")
      : live.counters.map((counter) =>
          h(
            "div",
            "ctrrow",
            h("span", "grow", counter.name),
            button("", "−", () => void ctl.act({ type: "counters.change", counterId: counter.id, by: -1 }), {
              attrs: { "aria-label": `${counter.name}: take one away` },
            }),
            h("b", null, num(counter.value)),
            button("", "+", () => void ctl.act({ type: "counters.change", counterId: counter.id, by: 1 }), {
              attrs: { "aria-label": `${counter.name}: add one` },
            }),
          ),
        ),
    { flush: true },
  );
}

function runningOrder(ctl: Ctl, live: Live): Child {
  if (!ctl.m.ticks.has("live.runningOrder")) return null;
  const show = live.show;
  if (show === null) return panel("Running order", h("span", "small dim", "No show running."), { bodyClass: "col tight" });
  const left = show.leftSeconds;
  const length = show.partSeconds ?? null;
  const done = left !== null && length !== null && length > 0 ? Math.max(0, Math.min(100, (1 - left / length) * 100)) : null;
  const bar = done === null ? null : h("div", "progress", h("i", { style: { "--v": `${done.toFixed(0)}%`, width: `${done.toFixed(0)}%` } }));
  return panel(
    h("h3", null, "Running order"),
    [
      h(
        "div",
        "ro",
        h("div", "nm", show.part),
        h("div", "t", left === null ? "" : minutesSeconds(left)),
        h("span", "small muted", show.showName ?? ""),
        h("span", { class: "small muted", style: { "text-align": "right" } }, length === null ? "" : `left of ${Math.round(length / 60)} min`),
      ),
      bar,
      h(
        "div",
        "twobtn",
        button("", [icon("left", "sm"), " Back"], show.index > 0 ? () => void ctl.act({ type: "shows.move", to: "back", from: show.partId }) : null),
        button(
          "primary",
          show.next === null ? "End show" : [h("span", null, `Next: ${show.next}`), icon("right", "sm")],
          () => void ctl.act({ type: "shows.move", to: "next", from: show.partId }),
        ),
      ),
    ],
    { head: [h("span", "spacer"), h("span", "small muted", `Part ${show.index + 1} of ${show.parts}`)], bodyClass: "col tight" },
  );
}

/** MV-15's second phone: panic is on, and who pressed it. */
function panicOn(ctl: Ctl, live: Live): Child {
  if (!live.panic.on) return null;
  const channel = ctl.m.channel ?? "";
  const me = ctl.m.user?.name ?? "";
  const by = live.panic.by;
  const card = h(
    "div",
    { class: "card col", style: { gap: "8px", "border-color": "var(--bad)" } },
    h("b", { style: { color: "var(--bad)" } }, "Panic is on"),
    h("span", "small muted", by === null ? `${channel}'s dashboard says so.` : `${by === me ? "You" : by} pressed it. ${channel}'s dashboard says so.`),
  );
  return [card, h("span", "small dim", `The steps are ${channel}'s own (Studio › Panic button).`)];
}

export const liveScreen: Screen = {
  top: (ctl) => ({ title: "Live controls", sub: ctl.m.views.live?.panic.on ? "Panic is on" : "ShowSteward on" }),
  body(ctl) {
    const live = ctl.m.views.live;
    if (!live) return empty("Getting the live controls…");
    const wide = !ctl.m.phone;
    const sounds = mixerOf(ctl, live);
    const mixed = sounds?.some((sound) => sound.id === "music") ?? false;
    const playing = music(ctl, live, wide, mixed);
    const rest = [readAloud(ctl, live), counters(ctl, live), runningOrder(ctl, live)];
    // With the mixer, the music comes after it on a phone, and everything else is beside it on a computer (MV-20).
    const parts =
      sounds === null
        ? [alerts(ctl, live), rest[0], playing, rest[1], rest[2]]
        : wide
          ? [mixer(ctl, sounds), h("div", { class: "col", style: { gap: "16px" } }, alerts(ctl, live), playing, rest)]
          : [mixer(ctl, sounds), playing, alerts(ctl, live), rest];
    const hint = h(
      "div",
      { class: "small dim", attrs: { id: "panic-hint", hidden: true }, style: { "text-align": "center", "margin-top": "auto" } },
      "Keep holding. Let go to cancel.",
    );
    if (wide) return [h("h1", null, "Live controls"), panicOn(ctl, live), h("div", "g2c", parts)];
    return [panicOn(ctl, live), parts, hint];
  },
};
