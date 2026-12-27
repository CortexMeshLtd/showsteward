/**
 * The property inspector: the pane the Stream Deck app shows beside a ShowSteward key, to
 * choose what the button points at and to say whether ShowSteward is connected. Plain DOM, no library and no
 * CDN; scripts/build.mjs bundles it into ui/inspector.js beside ui/inspector.html.
 *
 * It speaks the Stream Deck app's own WebSocket protocol (connectElgatoStreamDeckSocket): it saves
 * the button's settings, and asks the plugin for the view (the lists and
 * the status line), because only the plugin talks to ShowSteward.
 */
import type { InspectorChoice, InspectorView } from "../inspector-messages.js";

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
type Settings = { [key: string]: Json };

interface Socket {
  send(text: string): void;
}

let socket: Socket | null = null;
let actionUuid = "";
let context = "";
let settings: Settings = {};
let view: InspectorView | null = null;

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} is missing from inspector.html`);
  return el as T;
};

function send(message: Record<string, Json>): void {
  socket?.send(JSON.stringify(message));
}

function saveSettings(patch: Settings): void {
  settings = { ...settings, ...patch };
  for (const [k, v] of Object.entries(patch)) if (v === null) delete settings[k];
  send({ event: "setSettings", context, payload: settings });
}

const askForView = (): void => send({ event: "sendToPlugin", action: actionUuid, context, payload: { type: "view" } });

// ---------------------------------------------------------------- drawing

function option(value: string, label: string, selected: boolean): HTMLOptionElement {
  const o = document.createElement("option");
  o.value = value;
  o.textContent = label;
  o.selected = selected;
  return o;
}

/** What each list was last filled with: one that has not changed is left alone, so it never closes or jumps while open. */
const filled = new WeakMap<HTMLSelectElement, string>();

function fillSelect(
  select: HTMLSelectElement,
  list: InspectorChoice[] | null,
  current: string | undefined,
  placeholder: string,
  optional: string | null,
  /** What to call a saved choice the list no longer has; the target's saved name by default. */
  missing: string | null = typeof settings.targetName === "string" ? settings.targetName : null,
): void {
  const now = JSON.stringify([list, current ?? null, placeholder, optional, missing]);
  if (filled.get(select) === now) return;
  filled.set(select, now);
  select.replaceChildren();
  select.append(option("", optional ?? placeholder, !current));
  if (!optional) select.options[0]!.disabled = true;
  const known = list ?? [];
  for (const c of known) select.append(option(c.value, c.label, c.value === current));
  if (current && !known.some((c) => c.value === current)) {
    const name = missing ?? current;
    select.append(option(current, list ? `${name} (not found in ShowSteward)` : name, true));
  }
  select.disabled = list === null && !current;
}

const show = (id: string, on: boolean): void => {
  $(id).hidden = !on;
};

function draw(): void {
  if (!view) return;
  const { action, connection } = view;
  $("title").textContent = action.label;

  // The connection.
  $("status").textContent = connection.message;
  $("status").dataset.kind = connection.kind;

  // What it points at.
  const target = action.target;
  show("target-row", target?.how === "pick");
  show("filter-rows", target?.how === "text");
  show("poll-rows", target?.how === "poll" || target?.how === "prediction");
  if (target?.how === "pick") {
    $("target-label").textContent = target.words.charAt(0).toUpperCase() + target.words.slice(1);
    const optional = target.kind === "input" && target.optional ? "OBS's first microphone" : null;
    fillSelect($<HTMLSelectElement>("target"), view.choices, str(settings.target), `Choose a ${target.words}`, optional);
    show("target-offline", view.choices === null);
  }
  if (target?.how === "text") {
    const filter = $<HTMLInputElement>("filter");
    if (document.activeElement !== filter) filter.value = str(settings.target) ?? "";
    fillSelect($<HTMLSelectElement>("source"), view.sources, str(settings.source), "Choose the scene or source it is on", null);
  }
  if (target?.how === "poll" || target?.how === "prediction") drawDraft(target.how);

  // Its number.
  const value = action.value;
  show("value-row", value !== null);
  if (value) {
    $("value-label").textContent = action.kind === "slider" ? `${value.label} when pressed` : value.label;
    const input = $<HTMLInputElement>("value");
    input.min = String(value.min);
    input.max = String(value.max);
    input.placeholder = value.default === null ? `${value.min} to ${value.max}` : String(value.default);
    if (document.activeElement !== input) input.value = typeof settings.value === "number" ? String(settings.value) : "";
    const blank = value.blank ?? (value.default === null ? null : `${value.default}.`);
    $("value-hint").textContent = `From ${value.min} to ${value.max}.${blank === null ? "" : ` Left empty: ${blank}`}`;
  }
  // The overlay's keys: which layout, and what a press does.
  show("layout-row", action.shows === "widget");
  if (action.shows === "widget") {
    const widget = str(settings.target);
    const layouts = view.layouts?.filter((l) => !widget || l.widgets.includes(widget)) ?? null;
    fillSelect($<HTMLSelectElement>("layout"), layouts, str(settings.layout), "", "Every layout that has it", "A layout");
  }
  show("show-row", action.shows !== null);
  if (action.shows) {
    const does = $<HTMLSelectElement>("show");
    const order: [string, string][] =
      action.shows === "widget"
        ? [
            ["", "Switch it: show it, then hide it"],
            ["true", "Show it"],
            ["false", "Hide it"],
          ]
        : [
            ["", "Switch it: hide it, then show it"],
            ["false", "Hide it"],
            ["true", "Show it"],
          ];
    const now = typeof settings.show === "boolean" ? String(settings.show) : "";
    if (does.options.length === 0 || does.options[0]!.textContent !== order[0]![1]) does.replaceChildren(...order.map(([v, l]) => option(v, l, v === now)));
    does.value = now;
  }

  show("step-row", action.dial);
  if (action.dial) $<HTMLSelectElement>("step").value = String(typeof settings.step === "number" ? settings.step : 2);

  show("ask-note", action.askFirst);
  show("hold-note", action.kind === "hold");
  show("problem", view.lastProblem !== null);
  $("problem").textContent = view.lastProblem ? `Last press: ${view.lastProblem}` : "";
}

const str = (v: Json | undefined): string | undefined => (typeof v === "string" && v ? v : undefined);

function drawDraft(kind: "poll" | "prediction"): void {
  const draft = settings[kind];
  const d = draft && typeof draft === "object" && !Array.isArray(draft) ? draft : {};
  const lines = (kind === "poll" ? d.choices : d.outcomes) as Json;
  $("draft-options-label").textContent = kind === "poll" ? "Choices, one per line" : "Outcomes, one per line";
  for (const [id, value] of [
    ["question", typeof d.question === "string" ? d.question : ""],
    ["options", Array.isArray(lines) ? lines.filter((x) => typeof x === "string").join("\n") : ""],
    ["seconds", typeof d.seconds === "number" ? String(d.seconds) : ""],
  ] as const) {
    const el = $<HTMLInputElement | HTMLTextAreaElement>(id);
    if (document.activeElement !== el) el.value = value;
  }
}

function saveDraft(): void {
  const kind = view?.action.target?.how;
  if (kind !== "poll" && kind !== "prediction") return;
  const question = $<HTMLInputElement>("question").value.trim().slice(0, 200);
  const options = $<HTMLTextAreaElement>("options")
    .value.split("\n")
    .map((l) => l.trim().slice(0, 100))
    .filter(Boolean)
    .slice(0, kind === "poll" ? 10 : 20);
  const seconds = Math.max(0, Math.min(86_400, Math.round(Number($<HTMLInputElement>("seconds").value) || (kind === "poll" ? 120 : 300))));
  saveSettings(
    kind === "poll" ? { poll: { question, choices: options, seconds, pointsPerVote: null } } : { prediction: { question, outcomes: options, seconds } },
  );
}

// ---------------------------------------------------------------- inputs

function wire(): void {
  $<HTMLSelectElement>("target").addEventListener("change", (e) => {
    const select = e.target as HTMLSelectElement;
    const label = select.selectedOptions[0]?.textContent ?? "";
    // A widget key kept to one layout starts again at every layout: the old one may not have the new widget.
    const layout: Settings = view?.action.shows === "widget" ? { layout: null } : {};
    saveSettings(select.value ? { target: select.value, targetName: label, ...layout } : { target: null, targetName: null, ...layout });
  });
  $<HTMLInputElement>("filter").addEventListener("change", (e) => {
    const name = (e.target as HTMLInputElement).value.trim();
    saveSettings(name ? { target: name, targetName: name } : { target: null, targetName: null });
  });
  $<HTMLSelectElement>("source").addEventListener("change", (e) => {
    const v = (e.target as HTMLSelectElement).value;
    saveSettings({ source: v || null });
  });
  $<HTMLInputElement>("value").addEventListener("change", (e) => {
    const raw = (e.target as HTMLInputElement).value.trim();
    const n = Number(raw);
    saveSettings({ value: raw === "" || !Number.isFinite(n) ? null : n });
  });
  $<HTMLSelectElement>("layout").addEventListener("change", (e) => saveSettings({ layout: (e.target as HTMLSelectElement).value || null }));
  $<HTMLSelectElement>("show").addEventListener("change", (e) => {
    const v = (e.target as HTMLSelectElement).value;
    saveSettings({ show: v === "" ? null : v === "true" });
  });
  $<HTMLSelectElement>("step").addEventListener("change", (e) => saveSettings({ step: Number((e.target as HTMLSelectElement).value) }));
  for (const id of ["question", "options", "seconds"]) $(id).addEventListener("change", saveDraft);
}

// ---------------------------------------------------------------- the Stream Deck app

interface ActionInfo {
  action: string;
  context: string;
  payload?: { settings?: Settings };
}

function onMessage(data: string): void {
  let message: { event?: string; payload?: { settings?: Settings } & Partial<InspectorView> };
  try {
    message = JSON.parse(data) as typeof message;
  } catch {
    return;
  }
  if (message.event === "didReceiveSettings") {
    settings = message.payload?.settings ?? {};
    draw();
  } else if (message.event === "sendToPropertyInspector" && message.payload?.type === "view") {
    view = message.payload as InspectorView;
    draw();
  }
}

declare global {
  interface Window {
    connectElgatoStreamDeckSocket(port: string, uuid: string, event: string, info: string, actionInfo: string): void;
  }
}

window.connectElgatoStreamDeckSocket = (port, uuid, event, _info, actionInfo) => {
  const info = JSON.parse(actionInfo) as ActionInfo;
  actionUuid = info.action;
  context = info.context;
  settings = info.payload?.settings ?? {};
  const ws = new WebSocket(`ws://127.0.0.1:${port}`);
  ws.onopen = () => {
    socket = ws;
    send({ event, uuid });
    askForView();
  };
  ws.onmessage = (e: MessageEvent) => {
    if (typeof e.data === "string") onMessage(e.data);
  };
};

wire();
