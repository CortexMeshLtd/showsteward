/**
 * A layout with every widget there is (decision record 47; owner, 2026-12-19: taking away is easier than
 * adding): one of each kind, spread over the canvas so that
 * none covers another, with the settings a widget already has in another layout.
 *
 * The places are for a 1920 x 1080 canvas. Some cards are drawn smaller than their usual size to make
 * room; their own text size is set to match. What has nothing to show yet (a picture not chosen, a
 * countdown not started, no poll running) stays off the stream by itself, so a text label starts empty
 * here instead of with "Your words here".
 */
import type { AddableWidgetType, PlayerLayout, PlayerWidget } from "@showsteward/protocol";
import { NEW_WIDGETS, scaled } from "./layout-edit.js";

interface Spot {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly layer: number;
  /** The widget's own size setting and the most it can be without spilling out of this box. */
  readonly size?: readonly [key: "fontSize" | "textSize", most: number];
}

/**
 * Down the left: who, the goal, the words and chat. Down the right: the tops, the events, what is playing
 * and a picture.
 * Between them: what comes and goes. Each box has room for its card's glow.
 */
// End credits (O-26) are left out: they roll over the whole canvas, and are made for the Ending scene alone.
// So are the heist card and the leaderboard (O-28, O-29): they are for a streamer who has switched the games
// on (S-51) or wants the board on stream, and the canvas has no room left for them without covering another.
// The Sounds widget (O-31) too: the corner it is drawn in is taken by Now playing and the picture, and without
// it a video sound still plays its sound. "Add widget" puts it bottom right.
// The Giveaway card (O-32) too: it is for a streamer who runs giveaways, the top right it is drawn in is taken by
// the tops and the events, and without it a giveaway still runs in chat. "Add widget" puts it top right.
const SPOTS: Readonly<
  Record<
    Exclude<AddableWidgetType, "animation-stage" | "emote-wall" | "end-credits" | "wheel" | "heist-card" | "leaderboard" | "sounds" | "giveaway-card">,
    Spot
  >
> = {
  "latest-follower": { x: 8, y: 8, width: 560, height: 204, layer: 1 },
  "latest-donation": { x: 8, y: 212, width: 560, height: 204, layer: 1 },
  goal: { x: 8, y: 416, width: 560, height: 206, layer: 2 },
  "text-label": { x: 24, y: 626, width: 536, height: 64, layer: 4, size: ["fontSize", 40] },
  chat: { x: 24, y: 694, width: 536, height: 370, layer: 5 },
  "hype-train": { x: 576, y: 8, width: 720, height: 170, layer: 7, size: ["textSize", 50] },
  poll: { x: 576, y: 182, width: 360, height: 392, layer: 7, size: ["textSize", 50] },
  prediction: { x: 940, y: 182, width: 360, height: 392, layer: 7, size: ["textSize", 50] },
  "chat-highlight": { x: 576, y: 578, width: 720, height: 150, layer: 6, size: ["fontSize", 22] },
  "next-stream": { x: 576, y: 732, width: 720, height: 164, layer: 3, size: ["fontSize", 32] },
  countdown: { x: 568, y: 900, width: 400, height: 176, layer: 3, size: ["fontSize", 36] },
  counter: { x: 968, y: 900, width: 336, height: 176, layer: 3, size: ["fontSize", 38] },
  "stream-tops": { x: 1304, y: 8, width: 612, height: 456, layer: 2 },
  "event-list": { x: 1304, y: 468, width: 612, height: 412, layer: 2, size: ["fontSize", 20] },
  "now-playing": { x: 1304, y: 888, width: 430, height: 184, layer: 8, size: ["textSize", 60] },
  image: { x: 1738, y: 888, width: 176, height: 176, layer: 1 },
};
const WALL_LAYER = 9;
const STAGES = [
  { lane: "alerts", id: "alert-animations", layer: 10 },
  { lane: "effects", id: "effect-animations", layer: 11 },
] as const;

const laneOf = (w: PlayerWidget): unknown => w.props.lane ?? "alerts";

/** What `everything` needs of the overlay: the layouts there are, whose widgets lend their settings. */
export interface EverythingFrom {
  readonly canvas: PlayerLayout["canvas"];
  readonly layouts: readonly { readonly id: string; readonly widgets: readonly PlayerWidget[] }[];
  readonly defaultLayout: string;
}

export function everything({ canvas, layouts, defaultLayout }: EverythingFrom): PlayerWidget[] {
  // The default layout's widgets first: those are the ones the streamer set up first.
  const others = [...layouts].sort((a, b) => Number(b.id === defaultLayout) - Number(a.id === defaultLayout)).flatMap((l) => l.widgets);
  const used = new Set<string>();
  /** The same id as that widget elsewhere, so it is the same one to the page; else a plain name of its own. */
  const idFor = (found: PlayerWidget | undefined, name: string): string => {
    let id = found?.id ?? name;
    for (let n = 2; used.has(id) || (id !== found?.id && others.some((w) => w.id === id)); n++) id = `${name}-${n}`;
    used.add(id);
    return id;
  };
  const whole = { x: 0, y: 0, width: canvas.width, height: canvas.height };

  const stages = STAGES.map(({ lane, id, layer }): PlayerWidget => {
    const found = others.find((w) => w.type === "animation-stage" && laneOf(w) === lane);
    return { id: idFor(found, id), type: "animation-stage", ...whole, layer, visible: true, props: { ...found?.props, lane } };
  });
  const wall = others.find((w) => w.type === "emote-wall");
  const wheel = others.find((w) => w.type === "wheel");
  const widgets = (Object.entries(SPOTS) as [keyof typeof SPOTS, Spot][]).map(([type, spot]): PlayerWidget => {
    const found = others.find((w) => w.type === type);
    const props = { ...(found?.props ?? (type === "text-label" ? { text: "" } : NEW_WIDGETS[type].props)) };
    if (spot.size) {
      const [key, most] = spot.size;
      props[key] = typeof props[key] === "number" ? Math.min(props[key], most) : most;
    }
    return { id: idFor(found, type), type, ...scaled(spot, canvas), layer: spot.layer, visible: true, props };
  });
  return [
    ...stages,
    { id: idFor(wall, "emote-wall"), type: "emote-wall", ...whole, layer: WALL_LAYER, visible: true, props: { ...wall?.props } },
    // O-25: over the canvas like the wall, shown only while a wheel spins, so it covers the rest for a few seconds.
    { id: idFor(wheel, "wheel"), type: "wheel", ...whole, layer: WALL_LAYER, visible: true, props: { ...wheel?.props } },
    ...widgets,
  ];
}

/**
 * Decision 61: a new layout, and the first one on a new install, starts with just Alerts, in its usual
 * place over the whole canvas, with the settings it has in another layout (the default one's first). The
 * stage effects play on comes too: it is always there, as S-O02's Effects row.
 */
export const justAlerts = (from: EverythingFrom): PlayerWidget[] => everything(from).filter((w) => w.type === "animation-stage");
