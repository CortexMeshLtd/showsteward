/** The widgets of my overlay, and what each one's page sets. All are on the layout every scene has. */
import { expect } from "vitest";
import { currencyChange } from "../../../../apps/desktop/src/renderer/overlays/points-widgets-format.js";
import { topRowsOf } from "../../../../apps/desktop/src/renderer/overlays/stream-widgets-format.js";
import {
  ADDABLE_WIDGET_TYPES,
  EVENT_LIST_KIND_NAMES,
  EVENT_LIST_KINDS,
  STREAM_TOP_NAMES,
  ALERT_ENTRANCE_LABELS,
  isEffects,
  type EventListKind,
  type PlayerWidget,
} from "../../../../packages/protocol/src/index.js";
import { isOn } from "../../run/fields.js";
import { fileCalled } from "../../run/my-files.js";
import { kindNames, namesOf } from "../../run/overlay-page.js";
import { beforeWhen, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { currency } from "./coins.js";
import { orMyText } from "./widgets-on-and-off.js";
import { msOf } from "./words.js";

type Props = Record<string, unknown>;
/** What a setting is, by the page's words for it, and what the page saves for that. `now`: all it has by then. */
type Setting = (is: string, now: Props, world: World) => Props | Promise<Props>;
const text =
  (key: string): Setting =>
  (is) => ({ [key]: is });
const toggle =
  (key: string): Setting =>
  (is) => ({ [key]: isOn(is) });
/** "3", and "3 people". */
const count =
  (key: string): Setting =>
  (is) => ({ [key]: Number.parseInt(is.replaceAll(",", ""), 10) });
/** "£350", or a plain number. */
const money =
  (key: string): Setting =>
  (is) => {
    const [, sign = "", amount = ""] = /^(£|US\$|€)?([\d,.]+)$/.exec(is) ?? [];
    const currencies: Record<string, string> = { "£": "GBP", US$: "USD", "€": "EUR" };
    return { [key]: Number(amount.replaceAll(",", "")), ...(sign ? { currency: currencies[sign] } : {}) };
  };
const seconds =
  (key: string): Setting =>
  (is) => ({ [key]: msOf(is) / 1_000 });
const choice =
  (key: string, choices: Record<string, unknown>): Setting =>
  (is) => {
    if (!(is in choices)) throw new Error(`It can't be "${is}". It can be: ${Object.keys(choices).join(" · ")}`);
    return { [key]: choices[is] };
  };

const kindOfEvent =
  (kind: EventListKind): Setting =>
  (is, { kinds = EVENT_LIST_KINDS }) => ({
    kinds: EVENT_LIST_KINDS.filter((one) => (one === kind ? isOn(is) : (kinds as string[]).includes(one))),
  });
const rowOfTops =
  (index: number): Setting =>
  (is, now) => {
    const kind = Object.entries(STREAM_TOP_NAMES).find(([, name]) => name === is)?.[0];
    if (!kind) throw new Error(`A row can't be "${is}". It can be: ${Object.values(STREAM_TOP_NAMES).join(" · ")}`);
    const rows: { kind: string; label: string }[] = topRowsOf(now.rows).map(({ kind, label }) => ({ kind, label }));
    rows[index] = { kind, label: is };
    return { rows };
  };
const inCurrency: Setting = async (is, now, world) => {
  const id = await currency(world, is);
  const { currencies } = await (await world.client()).request("points.get", {});
  return currencyChange(currencies, typeof now.currency === "string" ? now.currency : null, id) ?? {};
};

/** "40 of 100". */
const soFar: Setting = (is) => {
  const [current, target] = is.split(" of ").map(Number);
  return { current, target };
};
const SETTINGS: Record<string, Record<string, Setting>> = {
  "Event list": {
    Title: text("title"),
    "Events shown": count("count"),
    Newest: choice("newest", { "At the top": "top", "At the bottom": "bottom" }),
    "Show amounts": toggle("amounts"),
    "After a restart": choice("startEmpty", { "Keep the list": false, "Start empty": true }),
    ...Object.fromEntries(EVENT_LIST_KINDS.map((kind) => [EVENT_LIST_KIND_NAMES[kind], kindOfEvent(kind)])),
  },
  "Emote wall": {
    "Emote wall on or off": toggle("on"),
    "On screen at once": count("max"),
    "Per message": count("perMessage"),
    Speed: choice("speed", { Slow: "slow", Normal: "normal", Fast: "fast" }),
    Size: count("size"),
    "Emoji too": toggle("emoji"),
    "Combo burst": toggle("combo"),
    "Starts at": count("comboAt"),
  },
  "Top of the stream": {
    "Row 1": rowOfTops(0),
    "Row 2": rowOfTops(1),
    "Row 3": rowOfTops(2),
    Title: text("title"),
    "Before anyone": text("emptyText"),
    "Empty rows": choice("emptyRows", { "Show it": "show", "Hide the row": "hide" }),
    "Show amounts": toggle("amounts"),
  },
  "Heist card": {
    Title: text("title"),
    "Show who joins": toggle("showNames"),
    "Names at most": count("namesAtMost"),
    "Show amounts": toggle("showAmounts"),
    "How to join": text("joinText"),
    "Show the result for": seconds("resultSeconds"),
  },
  Leaderboard: {
    Currency: inCurrency,
    "How many": count("howMany"),
    Title: text("title"),
    "Show amounts": toggle("showAmounts"),
    "Leave out your mods": toggle("leaveOutMods"),
    "Light up someone who moves up": toggle("lightUpMoves"),
  },
  "Goal bar": {
    ...Object.fromEntries(["Name", "name", "Goal", "label"].map((heading) => [heading, text("label")])),
    "So far": money("current"),
    Target: money("target"),
    amount: soFar,
    says: soFar,
  },
  Chat: {
    "Name colours": (is) => ({ nameColours: is === "Viewer's own" ? "viewer" : "theme" }),
    "Lines shown": count("maxLines"),
    "Text size": count("fontSize"),
    "Hide these bots": (is) => ({ hiddenNames: is.split(", ") }),
  },
  Alerts: {
    "Where they enter from": choice("entrance", Object.fromEntries(Object.entries(ALERT_ENTRANCE_LABELS).map(([entrance, words]) => [words, entrance]))),
    "How long they show": (is) => ({ durationMs: is === "As the animation" ? null : msOf(is) }),
  },
  /** The number it stands at, which isn't in the layout. */
  Counter: {
    says: async (is, { counter }, world) => {
      const one = (await world.counters.all()).find(({ id }) => id === counter);
      if (String(one?.value) !== is) throw new Error(`The counter ${one ? `"${one.name}" is at ${one.value}` : "isn't there"}, and not at ${is}`);
      return { counter };
    },
  },
  Image: {
    Picture: async (is, _now, world) => ({ asset: is === "none" ? "" : (await fileCalled(world, is)).id }),
    "Words under it": text("label"),
  },
  Text: { Text: text("text"), says: text("text"), Label: text("label"), "Text size": count("size"), "On a card": toggle("card") },
};
/** By any name a story has for the widget: "Text label", and "Goal bar: New PC" for the one of that name. */
export function settingOf(widget: string, what: string): Setting {
  const setting = (SETTINGS[widget] ?? SETTINGS[Object.keys(SETTINGS).find((name) => name !== "Alerts" && kindNames(typeOf(widget)).includes(name)) ?? ""])?.[
    what
  ];
  if (!setting) throw new Error(`Say what "${what}" of the widget "${widget}" is, in steps/shared/widgets.ts`);
  return setting;
}

/** One of them, wherever it is. */
interface Widget {
  layout: string;
  id: string;
}
/** "Counter: Deaths" is a counter, by the name it has. */
const NAMED = /^(Counter|Goal bar|Goal|Text): (.+)$/;
export const typeOf = (name: string): (typeof ADDABLE_WIDGET_TYPES)[number] => {
  const [, kind = name] = NAMED.exec(name) ?? [];
  const type = ADDABLE_WIDGET_TYPES.find((one) => kindNames(one).includes(kind === "Goal" ? "Goal bar" : kind));
  if (!type) throw new Error(`There is no widget "${name}". There are: ${ADDABLE_WIDGET_TYPES.map((one) => kindNames(one)[0]).join(" · ")}`);
  return type;
};
const defaultLayout = async (world: World): Promise<string> => (await (await world.client()).request("overlayLayouts.get", {})).defaultLayout;
export const widgetsOf = async (world: World, layout: string): Promise<PlayerWidget[]> =>
  (await (await world.client()).request("overlayWidgets.list", { layout })).widgets;
export async function onMyOverlay(world: World, name: string): Promise<Widget> {
  const layout = await defaultLayout(world);
  const all = await widgetsOf(world, layout);
  const it = all.find((one) => namesOf(one).includes(name));
  if (!it) throw new Error(`"${name}" isn't on my overlay. There are: ${all.map((one) => namesOf(one)[0]).join(" · ")}`);
  return { layout, id: it.id };
}
async function saves(world: World, { layout, id }: Widget, change: (now: Props) => Props | Promise<Props>): Promise<void> {
  const now = (await widgetsOf(world, layout)).find((one) => one.id === id)!;
  const props = await change(now.props);
  await world.puts((client) => client.request("overlayWidgets.setProps", { layout, id, props, merge: true }));
}
/** The rows one after the other, as they are changed on its page. */
export async function sets(world: World, widget: Widget, name: string, rows: Under["rows"]): Promise<void> {
  for (const { what = "", is = "" } of rows) {
    const setting = settingOf(name, what);
    await saves(world, widget, (now) => setting(is, now, world));
  }
}
/** A name that is no kind of widget is a text of mine that says it. */
export const haveWidget = (world: World, name: string): Promise<void> => orMyText(world, name);
Given("I have the widget {string}", haveWidget);
Given("I have the widget {string}, with:", async (world: World, name: string, { rows }: Under) => {
  await haveWidget(world, name);
  const widget = await onMyOverlay(world, name);
  // With these rows, and not the three it comes with.
  if (rows.some(({ what = "" }) => what.startsWith("Row "))) await saves(world, widget, () => ({ rows: [] }));
  await sets(world, widget, name, rows);
});
/** By hand: what it has so far, on the first layout that has it. */
When("the goal {string} goes up to {int}", async (world: World, name: string, to: number) => {
  for (const { id: layout } of (await (await world.client()).request("overlayLayouts.get", {})).layouts) {
    const it = await widgetCalled(world, await widgetsOf(world, layout), name);
    if (it) return saves(world, { layout, id: it.id }, () => ({ current: to }));
  }
  throw new Error(`There is no goal "${name}"`);
});
When("I change the widget {string} to have:", async (world: World, name: string, { rows }: Under) => sets(world, await onMyOverlay(world, name), name, rows));

// ------------------------------------------------------------ layouts

/** Where a widget is, by the layout page's words for it. What it is left out of is as it is when it is added. */
const PLACE: Record<string, (is: string) => { x?: number; y?: number; width?: number; height?: number }> = {
  Across: (is) => ({ x: Number(is) }),
  Down: (is) => ({ y: Number(is) }),
  Width: (is) => ({ width: Number(is) }),
  Height: (is) => ({ height: Number(is) }),
  size: (is) => {
    const [width, height] = is.split(" by ").map(Number);
    return { width, height };
  },
};
export type Place = ReturnType<(typeof PLACE)[string]>;
type Canvas = Record<"width" | "height", number>;
/** The same by the picture's edges: "48 from the left", "54 from the top", "fills it". */
const EDGES: Record<string, (is: string, its: Canvas, canvas: Canvas) => Place> = {
  "side to side": (is, its, canvas) => (is === "fills it" ? { x: 0, width: canvas.width } : { x: fromEdge(is, ["left", "right"], canvas.width - its.width) }),
  "up and down": (is, its, canvas) =>
    is === "fills it" ? { y: 0, height: canvas.height } : { y: fromEdge(is, ["top", "bottom"], canvas.height - its.height) },
  /** Right in a corner: "top left". */
  place: (is, its, canvas) => {
    const [, down, across] = /^(top|bottom) (left|right)$/.exec(is) ?? [];
    if (!down) throw new Error(`Its place is "top left", "bottom right" and so on, and never "${is}"`);
    return { x: across === "left" ? 0 : canvas.width - its.width, y: down === "top" ? 0 : canvas.height - its.height };
  },
};
function fromEdge(is: string, [first, last]: [string, string], room: number): number {
  const [, by = "", edge] = /^(\d+) from the (\w+)$/.exec(is) ?? [];
  if (edge !== first && edge !== last) throw new Error(`It is "48 from the ${first}", "48 from the ${last}" or "fills it", and never "${is}"`);
  return edge === first ? Number(by) : room - Number(by);
}
/** Whether it can be seen there. */
const SHOWN: Record<string, boolean> = { showing: true, hidden: false };
type Row = Under["rows"][number];
/** What a row says of a widget: where it is, and each of its settings. An empty cell says nothing. */
export function readRow({ widget: called = "", is: state = "", ...rest }: Row): {
  called: string;
  place: Place;
  /** Where that is for a widget of this size in a picture of that one. */
  edges: ((its: Canvas, canvas: Canvas) => Place)[];
  settings: { what: string; is: string }[];
  /** Undefined where the row doesn't say. */
  isShown: boolean | undefined;
} {
  const said = Object.entries(rest).filter(([, is]) => is !== "");
  const place = Object.assign({}, ...said.map(([what, is]) => PLACE[what]?.(is))) as Place;
  const edges = said.flatMap(([what, is]) => (what in EDGES ? [(its: Canvas, canvas: Canvas) => EDGES[what]!(is, its, canvas)] : []));
  const settings = said.filter(([what]) => !(what in PLACE) && !(what in EDGES)).map(([what, is]) => ({ what, is }));
  if (state !== "" && !(state in SHOWN)) throw new Error(`"${called}" can be ${Object.keys(SHOWN).join(" or ")}, and not "${state}"`);
  return { called, place, edges, settings, isShown: SHOWN[state] };
}
/** Which of these widgets a story calls this. */
export async function widgetCalled(world: World, widgets: readonly PlayerWidget[], name: string): Promise<PlayerWidget | undefined> {
  const [, kind, own = ""] = NAMED.exec(name) ?? [];
  if (kind !== "Counter") return widgets.find((one) => namesOf(one).includes(kind === "Goal bar" ? `Goal: ${own}` : name));
  const { id } = await world.counters.now(own);
  return widgets.find(({ type, props }) => type === "counter" && props.counter === id);
}
/** One more in the layout, in front of what is there. A counter or a goal bar with a name in it is of that name. */
/** One a story says nothing more of is at 0, and nowhere else on stream. */
async function counterOf(world: World, name: string): Promise<string> {
  if (!(await world.counters.named(name))) await world.counters.have(name, [{ what: "Show on stream", is: "off" }]);
  return (await world.counters.now(name)).id;
}
export async function addTo(world: World, layout: string, name: string, place: Place = {}): Promise<string> {
  const [, kind, own = ""] = NAMED.exec(name) ?? [];
  // The one picture of a story that says nothing more of it.
  const isPicture = name === "a picture";
  const props = kind === "Counter" ? { counter: await counterOf(world, own) } : isPicture ? { asset: (await fileCalled(world, "Castle.png")).id } : undefined;
  const { widget } = await world.puts((client) =>
    client.request("overlayLayout.add", { layout, widget: { type: isPicture ? "image" : typeOf(name), ...place, ...(props && { props }) } }),
  );
  if (kind !== undefined && !props) await sets(world, { layout, id: widget.id }, name, [{ what: kind === "Text" ? "Text" : "Name", is: own }]);
  return widget.id;
}
/** The row's widget is so. `id`: it is in the layout already. */
export async function putSo(world: World, layout: string, row: Row, id?: string): Promise<void> {
  const { called, place, edges, settings, isShown } = readRow(row);
  const puts = (change: Place & { visible?: boolean }): Promise<unknown> =>
    world.puts((client) => client.request("overlayLayout.place", { layout, widgets: [{ id: id!, ...change }] }));
  if (id === undefined) id = await addTo(world, layout, called, place);
  else if (Object.keys(place).length > 0) await puts(place);
  if (edges.length > 0) {
    const { canvas, widgets } = (await (await world.client()).request("overlayLayout.get", { layout })).layout;
    const its = widgets.find((one) => one.id === id)!;
    await puts(Object.assign({}, ...edges.map((edge) => edge(its, canvas))) as Place);
  }
  if (isShown !== undefined) await puts({ visible: isShown });
  await sets(world, { layout, id }, called, settings);
}
/** A layout has these widgets and no others, the first in front: the ones it came with are taken out. Effects are in every one, and stay. */
export async function hasOnly(world: World, layout: string, rows: Under["rows"]): Promise<void> {
  const cameWith = await widgetsOf(world, layout);
  const effects = cameWith.find(isEffects)!;
  for (const { id } of cameWith) if (id !== effects.id) await world.puts((client) => client.request("overlayLayout.remove", { layout, id }));
  for (const row of [...rows].reverse()) if (row.is !== "not in it") await putSo(world, layout, row, row.widget === "Effects" ? effects.id : undefined);
}
Given("I have the layout {string}", (world: World, name: string) => world.overlay.layoutCalled(name));
/** Each as it was when the last When began. */
const asLeft = new WeakMap<World, Map<string, unknown>>();
const layoutNow = async (world: World, name: string): Promise<unknown> => {
  const client = await world.client();
  const found = (await client.request("overlayLayouts.get", {})).layouts.find((one) => one.name === name);
  return found && (await client.request("overlayLayout.get", { layout: found.id })).layout;
};
beforeWhen(/^the layout "(.*)" is as I left it$/, async (world, name) => {
  asLeft.set(world, (asLeft.get(world) ?? new Map<string, unknown>()).set(name, await layoutNow(world, name)));
});
Then("the layout {string} is as I left it", async (world: World, name: string) => {
  const was = asLeft.get(world)?.get(name);
  if (!was) throw new Error(`Nothing before this says how I left the layout "${name}"`);
  await world.time.settle();
  expect(await layoutNow(world, name)).toEqual(was);
});
/** Each is in a scene of its own, and I go from one to the other in OBS. */
When("the layout {string} comes on stream", (world: World, name: string) => world.overlay.comesOn(name));
Given("the layout {string} has no {string}", async (world: World, name: string, widget: string) => {
  const layout = await world.overlay.layoutCalled(name);
  for (const { id, type } of await widgetsOf(world, layout))
    if (type === typeOf(widget)) await world.puts((client) => client.request("overlayLayout.remove", { layout, id }));
  expect((await widgetsOf(world, layout)).map(({ type }) => type)).not.toContain(typeOf(widget));
});
/** A row for each widget; or what the layout has, and what that is. */
Given("I have the layout {string}, with:", async (world: World, name: string, { rows }: Under) => {
  const layout = await world.overlay.layoutCalled(name);
  if (rows.every((row) => "widget" in row)) return hasOnly(world, layout, rows);
  for (const { what = "", is = "" } of rows) {
    if (what !== "Widgets") throw new Error(`Say what "${what}" of a layout is, in steps/shared/widgets.ts`);
    await hasOnly(
      world,
      layout,
      is.split(", ").map((widget) => ({ widget })),
    );
  }
});
