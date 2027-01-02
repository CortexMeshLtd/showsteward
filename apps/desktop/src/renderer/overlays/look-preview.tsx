/**
 * A widget drawn with a look, as viewers would see it, on a stage in the Studio (S-O31 to S-O35, decision 72). Nothing
 * of a look is ever in this page: the window process has the overlay's own page draw it where nobody sees it
 * (bridge/look-preview-api.ts), and what arrives here is pixels, put on a canvas over the Studio's stand-in for the game.
 *
 * Every stage in the window shares one such page and one sheet (look-sheet-format.ts). The Core is told what is on it
 * (`widgetLooks.showPreview`) and fills in the widget's settings, live values and theme; the window process is told how
 * big it is. What the page says back (drawn or not, how quickly, what is cut off) comes with `widgetLooks.preview`.
 *
 * An alert (S-O62 to S-O71) is drawn on a stage as big as the one on stream, and its picture shows all of that or only the
 * card (alert-looks/alert-view.ts).
 */
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactElement, type ReactNode } from "react";
import {
  ALERT_STAGE,
  isLookType,
  lookIsPlayed,
  LOOK_LIMITS,
  LOOK_REPORTS_MAX,
  type AlertSampleAsk,
  NOW_PLAYING_WIDGET,
  nowPlayingRoom,
  type LookPreviewItem,
  type LookPreviewState,
  type LookTest,
  type LookTrial,
  type LookType,
  type PlayerTheme,
} from "@showsteward/protocol";
import type { ShowStewardBridge } from "../../bridge/api.js";
import type { LookPainting } from "../../bridge/look-preview-api.js";
import { alertNow, restingAt, seenOf, STILL, type AlertView } from "../alert-looks/alert-view.js";
import { useBridge } from "../bridge.js";
import { canvasPixels, chosenStages, fitScale, packSheet, sameSheet, type PackedSheet, type SheetPlace } from "./look-sheet-format.js";
import { previewWords, type Props } from "./looks-format.js";

/** A few changes at once (a list that opens, a window being resized) are one new sheet. */
const GATHER_MS = 40;
/** Changes that go on coming, as from a time line being dragged, don't wait for the last of them. */
const GATHER_MOST_MS = 100;
/** Alerts, a sound's too, drawn with a look at once: one that changes has two frames open for a moment. */
const ALERT_FRAMES = LOOK_LIMITS.alerts.open - 2;
/** After the last stage has gone: moving between two pages with a preview keeps the page that draws it. */
const CLOSE_MS = 2_500;
const AGAIN_MS = 3_000;
/** With more stages in view than a sheet takes, the next ones get their turn: once the pictures of these have come, and by then at the latest. */
const TURN_MS = 1_500;
/** From a look being ready to its picture having come. */
const PICTURE_MS = 400;

export type PreviewedItem = LookPreviewState["items"][number];
export type PreviewedLook = LookPreviewItem["look"];

interface Want {
  readonly layout?: string;
  readonly widget?: string;
  readonly type?: LookType;
  readonly look: PreviewedLook;
  readonly test?: LookTest;
  readonly alert?: AlertSampleAsk;
  readonly trial?: LookTrial;
  readonly measure?: boolean;
  readonly theme?: PlayerTheme;
  readonly width: number;
  readonly height: number;
}

interface StageState {
  readonly key: string;
  readonly canvas: HTMLCanvasElement;
  readonly main: boolean;
  want: Want;
  /** The screen's pixels for each of the canvas's; 0 while it has no size. */
  scale: number;
  /** The part of it that shows. Left out: all of it. */
  crop?: SheetPlace | undefined;
  seen: boolean;
  painted: boolean;
  /** When the page said its look was ready, by performance.now(); 0 before that. */
  readyAt: number;
  /** The page has painted it since then. */
  drawn: boolean;
}

/** Its look is in its picture. A picture of the scene alone, painted while the look was being made ready, doesn't count. */
const hasPicture = (s: StageState): boolean => s.painted && (typeof s.want.look !== "object" || (s.readyAt > 0 && performance.now() - s.readyAt >= PICTURE_MS));

interface Sheet {
  readonly number: number;
  readonly packed: PackedSheet;
  readonly picture: CanvasRenderingContext2D;
}

interface Sheets {
  add(stage: Omit<StageState, "painted" | "readyAt" | "drawn">): {
    changed(change: Partial<Pick<StageState, "want" | "scale" | "crop" | "seen">>): void;
    gone(): void;
  };
  readonly subscribe: (listener: () => void) => () => void;
  item(key: string): PreviewedItem | null;
  /** Why nothing can be drawn now, or null. */
  readonly problem: () => string | null;
}

/** Exported for its tests. */
export function createSheets(bridge: Pick<ShowStewardBridge, "request" | "subscribe" | "onConnectionChange" | "lookPreview">): Sheets {
  const stages = new Map<string, StageState>();
  const listeners = new Set<() => void>();
  let items: ReadonlyMap<string, PreviewedItem> = new Map();
  let problem: string | null = null;
  let sheet: Sheet | null = null;
  let numbers = 0;
  let asked = "";
  let stops: (() => void)[] = [];
  let gathering: ReturnType<typeof setTimeout> | undefined;
  /** When `gathering` goes off, by performance.now(); there is only ever that one. */
  let due = Infinity;
  let gatheringSince = 0;
  /** More stages in view wait for their turn. */
  let othersWait = false;
  let closing: ReturnType<typeof setTimeout> | undefined;

  const tell = (): void => [...listeners].forEach((listener) => listener());
  const say = (next: string | null): void => {
    if (problem === next) return;
    problem = next;
    tell();
  };

  const arrangeIn = (ms: number): void => {
    clearTimeout(gathering);
    due = performance.now() + ms;
    gathering = setTimeout(arrange, ms);
  };
  /** Something has changed. */
  const later = (): void => {
    const now = performance.now();
    if (gatheringSince === 0) gatheringSince = now;
    arrangeIn(Math.max(0, Math.min(GATHER_MS, gatheringSince + GATHER_MOST_MS - now)));
  };
  /** To try again, or for the next ones' turn: the sooner of that and what is waiting already, which does for both. */
  const again = (ms: number): void => {
    if (performance.now() + ms < due) arrangeIn(ms);
  };
  /**
   * The others' turn is as soon as these have their pictures. One whose look the page hasn't been seen to paint may have been
   * painted before it was said to be ready, or be late: then it is after the whole of TURN_MS.
   */
  const turnOver = (on: Sheet): void => {
    const these = [...on.packed.places.keys()].flatMap((key) => stages.get(key) ?? []);
    if (!othersWait || !these.every((s) => (typeof s.want.look === "object" ? s.drawn : s.painted))) return;
    again(Math.max(0, Math.max(...these.map((s) => s.readyAt)) + PICTURE_MS - performance.now()) + 1);
  };

  function paintStage(stage: StageState, from: Sheet): void {
    const at = from.packed.places.get(stage.key);
    const out = stage.canvas.getContext("2d");
    if (!at || !out || stage.scale <= 0) return;
    // Its place is in the sheet's pixels, and what is cropped in its own, drawn smaller.
    const { scale } = from.packed;
    const own = scale * at.zoom;
    const crop = stage.crop ?? { x: 0, y: 0, width: at.width, height: at.height };
    const width = Math.max(1, Math.round(crop.width * stage.scale));
    const height = Math.max(1, Math.round(crop.height * stage.scale));
    if (stage.canvas.width !== width) stage.canvas.width = width;
    if (stage.canvas.height !== height) stage.canvas.height = height;
    out.clearRect(0, 0, width, height);
    out.imageSmoothingQuality = "high";
    out.drawImage(from.picture.canvas, at.x * scale + crop.x * own, at.y * scale + crop.y * own, crop.width * own, crop.height * own, 0, 0, width, height);
    stage.painted = true;
    stage.canvas.dataset.painted = "";
  }

  function painted({ sheet: number, parts }: LookPainting): void {
    if (sheet?.number !== number) return;
    const whole = parts.filter(({ width, height, pixels }) => pixels.length === width * height * 4);
    for (const { x, y, width, height, pixels } of whole) sheet.picture.putImageData(new ImageData(canvasPixels(pixels), width, height), x, y);
    const { scale, places } = sheet.packed;
    for (const [key, at] of places) {
      const stage = stages.get(key);
      const [left, top, right, bottom] = [at.x, at.y, at.x + at.width * at.zoom, at.y + at.height * at.zoom].map((n) => n * scale) as [
        number,
        number,
        number,
        number,
      ];
      if (!stage || !whole.some((p) => left < p.x + p.width && right > p.x && top < p.y + p.height && bottom > p.y)) continue;
      paintStage(stage, sheet);
      stage.drawn = stage.painted && stage.readyAt > 0;
    }
    turnOver(sheet);
  }

  function show(canvas: { width: number; height: number }, list: LookPreviewItem[]): void {
    const text = JSON.stringify([canvas, list]);
    if (text === asked) return;
    asked = text;
    bridge.request("widgetLooks.showPreview", { canvas, items: list }).catch(() => {
      // Asked again when the background service is back, and in a while in case it is there.
      if (asked === text) asked = "";
      if (stages.size > 0) again(AGAIN_MS);
    });
  }

  function open(): void {
    clearTimeout(closing);
    closing = undefined;
    if (stops.length > 0) return;
    stops = [
      bridge.lookPreview.onPainted(painted),
      bridge.subscribe("widgetLooks.preview", (state) => {
        // One that says the same is the same, so what is worked out from it is too.
        items = new Map(
          state.items.map((item) => {
            const was = items.get(item.key);
            return [item.key, was && JSON.stringify(was) === JSON.stringify(item) ? was : item];
          }),
        );
        for (const stage of stages.values()) {
          const { look } = stage.want;
          const drawn = items.get(stage.key)?.drawn;
          if (stage.readyAt === 0 && typeof look === "object" && drawn?.hash === look.hash && drawn.state !== "loading") stage.readyAt = performance.now();
        }
        tell();
      }),
      bridge.onConnectionChange((state) => {
        if (state !== "connected") return;
        asked = "";
        later();
      }),
    ];
  }

  function close(): void {
    closing = undefined;
    if (stages.size > 0) return;
    clearTimeout(gathering);
    due = Infinity;
    stops.forEach((stop) => stop());
    stops = [];
    sheet = null;
    items = new Map();
    if (asked !== "") bridge.request("widgetLooks.showPreview", { canvas: { width: 1, height: 1 }, items: [] }).catch(() => undefined);
    asked = "";
    problem = null;
    bridge.lookPreview.close();
  }

  /**
   * A graphics driver that starts again takes with it what was on every canvas, and the page paints only what changes: so the
   * whole sheet is asked for again. Every canvas says so, one after another, and that is one new sheet.
   */
  const restored = (): void => {
    sheet = null;
    later();
  };

  function arrange(): void {
    clearTimeout(gathering);
    due = Infinity;
    gatheringSince = 0;
    const inView = [...stages.values()].filter((s) => s.seen && s.scale > 0);
    const chosen = chosenStages(
      inView.map((s) => ({ ...s, painted: hasPicture(s), frame: s.want.type !== undefined && lookIsPlayed(s.want.type) && typeof s.want.look === "object" })),
      LOOK_REPORTS_MAX,
      ALERT_FRAMES,
    );
    const packed = packSheet(chosen.map(({ key, want, scale }) => ({ key, width: want.width, height: want.height, scale })));
    if (!packed) return;
    show(
      { width: packed.width, height: packed.height },
      chosen.flatMap(({ key, want: { width: _w, height: _h, ...want } }) => {
        const at = packed.places.get(key);
        return at ? [{ key, ...want, x: at.x, y: at.y }] : [];
      }),
    );
    if (!sheet || !sameSheet(sheet.packed, packed)) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(packed.width * packed.scale));
      canvas.height = Math.max(1, Math.round(packed.height * packed.scale));
      const picture = canvas.getContext("2d", { willReadFrequently: true });
      if (!picture) return;
      canvas.addEventListener("contextrestored", () => sheet?.picture === picture && restored());
      const mine: Sheet = { number: ++numbers, packed, picture };
      sheet = mine;
      bridge.lookPreview
        .arrange({
          number: mine.number,
          width: packed.width,
          height: packed.height,
          scale: packed.scale,
          widgets: [...packed.places].map(([id, at]) => ({ id, ...at })),
        })
        .then(
          () => {
            if (sheet === mine) say(null);
          },
          (err: unknown) => {
            if (sheet !== mine) return;
            sheet = null;
            say(err instanceof Error && err.message ? err.message : "The preview can't be drawn just now.");
            again(AGAIN_MS);
          },
        );
    }
    othersWait = chosen.length < inView.length && !inView.every(hasPicture);
    if (othersWait) again(TURN_MS);
  }

  return {
    add(first) {
      const stage: StageState = { ...first, painted: false, readyAt: 0, drawn: false };
      stages.set(stage.key, stage);
      stage.canvas.addEventListener("contextrestored", restored);
      open();
      later();
      return {
        changed(change) {
          if (change.want && JSON.stringify(change.want.look) !== JSON.stringify(stage.want.look)) Object.assign(stage, { readyAt: 0, drawn: false });
          Object.assign(stage, change);
          // Straight away from what is there, so a stage that grows isn't blurred until the page has painted again.
          if ((change.scale !== undefined || change.crop !== undefined) && stage.painted && sheet?.packed.places.has(stage.key)) paintStage(stage, sheet);
          later();
        },
        gone() {
          stages.delete(stage.key);
          stage.canvas.removeEventListener("contextrestored", restored);
          if (stages.size > 0) later();
          else {
            clearTimeout(closing);
            closing = setTimeout(close, CLOSE_MS);
          }
        },
      };
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    item: (key) => items.get(key) ?? null,
    problem: () => problem,
  };
}

/** One for the window: every stage shares the page that draws them. */
const sheets = new WeakMap<ShowStewardBridge, Sheets>();
function sheetsOf(bridge: ShowStewardBridge): Sheets {
  const made = sheets.get(bridge) ?? createSheets(bridge);
  sheets.set(bridge, made);
  return made;
}

let stageNumbers = 0;

export interface LookStageProps {
  /** Left out with the widget's id: drawn with a made-up widget of its kind. */
  layout?: string | undefined;
  widget: { readonly id?: string | undefined; readonly type: string; readonly width: number; readonly height: number; readonly props?: Props };
  look: PreviewedLook;
  /** "Goal bar, with Nether bar": what it says is added in words. */
  label: string;
  /** Data for this preview only. */
  test?: LookTest | undefined;
  /** For an alert: which made-up one, and where on its time line. Left out: one that rests in its middle. */
  alert?: AlertSampleAsk | undefined;
  /** For an alert: only the card, or the whole screen. */
  view?: AlertView;
  trial?: LookTrial;
  /** Also find out how quickly it draws, and what its box cuts off. */
  measure?: boolean;
  /** Drawn in this theme. Left out: the one in use. */
  theme?: PlayerTheme | undefined;
  /** How much of the stage's width it takes. */
  fit?: number;
  /** Where on a 1920 x 1080 stream it is, for a stage that is all of one. Left out: a close-up in the middle of its stage. */
  whole?: readonly [x: number, y: number] | undefined;
  /** A small one in a list gives way to a big one. */
  small?: boolean;
  /** Just the widget, in the box it is put in: no stage and no game behind it. */
  bare?: boolean;
  /** How many of the page's pixels one of its own is, where it is on something drawn smaller. */
  pixels?: number;
  className?: string;
  /** What is known of it, whenever that changes. */
  onItem?: (item: PreviewedItem | null) => void;
  /** Over the picture. */
  children?: ReactNode;
}

export function LookStage({
  layout,
  widget,
  look,
  label,
  test,
  alert,
  view = "close",
  trial,
  measure,
  theme,
  fit = 0.9,
  whole,
  small = false,
  bare = false,
  pixels = 1,
  className,
  onItem,
  children,
}: LookStageProps): ReactElement {
  const shared = sheetsOf(useBridge());
  const [key] = useState(() => `stage-${++stageNumbers}`);
  const describedBy = useId();
  const [x, y] = whole ?? [];
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const handle = useRef<ReturnType<Sheets["add"]> | null>(null);
  const item = useSyncExternalStore(shared.subscribe, () => shared.item(key));
  const problem = useSyncExternalStore(shared.subscribe, shared.problem);

  const type = isLookType(widget.type) ? widget.type : undefined;
  const { width, height } = type === "alert" ? ALERT_STAGE : widget.type === NOW_PLAYING_WIDGET ? nowPlayingRoom(widget) : widget;
  const now = type === "alert" ? alertNow(item?.props) : null;
  const made = type === "alert" ? (small ? restingAt(alert ?? STILL, now) : (alert ?? STILL)) : undefined;
  /** As one value that only differs when what shows does. */
  const seen = type === "alert" ? `${view} ${JSON.stringify(now?.box)}` : null;
  const text = JSON.stringify({
    layout,
    widget: type === "alert" ? undefined : widget.id,
    type,
    look,
    test,
    alert: made,
    trial,
    measure,
    theme,
    width,
    height,
  } satisfies {
    [K in keyof Want]: unknown;
  });
  const want = useRef(text);
  want.current = text;

  useLayoutEffect(() => {
    const box = canvas.current!;
    const added = shared.add({ key, canvas: box, main: !small, want: JSON.parse(want.current) as Want, scale: 0, seen: false });
    handle.current = added;
    return () => {
      handle.current = null;
      added.gone();
    };
  }, [shared, key, small]);

  useLayoutEffect(() => handle.current?.changed({ want: JSON.parse(text) as Want }), [text, small]);

  useLayoutEffect(() => {
    const frame = stage.current!;
    const box = canvas.current!;
    const place = (): void => {
      if (frame.clientWidth === 0) return;
      const room = { width: frame.clientWidth, height: frame.clientHeight };
      if (seen !== null) {
        const { left, top, scale, ...crop } = seenOf(view, now?.box ?? (now ? null : undefined), room);
        Object.assign(box.style, { width: `${crop.width * scale}px`, height: `${crop.height * scale}px`, left: `${left}px`, top: `${top}px` });
        handle.current?.changed({ scale: scale * devicePixelRatio * pixels, crop });
        return;
      }
      const scale = x === undefined ? fitScale({ width, height }, room, fit) : room.width / ALERT_STAGE.width;
      Object.assign(box.style, {
        width: `${width * scale}px`,
        height: `${height * scale}px`,
        left: `${x === undefined ? (room.width - width * scale) / 2 : x * scale}px`,
        top: `${y === undefined ? (room.height - height * scale) / 2 : y * scale}px`,
      });
      handle.current?.changed({ scale: scale * devicePixelRatio * pixels });
    };
    const see = (): void => {
      const { top, bottom } = frame.getBoundingClientRect();
      handle.current?.changed({ seen: bottom > 0 && top < innerHeight });
    };
    place();
    see();
    const sizes = new ResizeObserver(place);
    sizes.observe(frame);
    const inSight = new IntersectionObserver((entries) => handle.current?.changed({ seen: entries.at(-1)!.isIntersecting }), { rootMargin: "60px" });
    inSight.observe(frame);
    return () => {
      sizes.disconnect();
      inSight.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `seen` is all it goes by of `view` and `now`, which is another object with each moment
  }, [width, height, fit, x, y, small, seen, pixels]);

  const tellItem = useRef(onItem);
  tellItem.current = onItem;
  // Braces: what somebody's own function gives back is no clean-up.
  useEffect(() => {
    tellItem.current?.(item);
  }, [item]);

  const words = now ? [now.texts.title, now.texts.main, now.texts.second].filter(Boolean).join(", ") : item ? previewWords(widget.type, item.props) : "";
  return (
    <div
      ref={stage}
      className={[bare ? "wl-bare" : "stage game wl-stage", className].filter(Boolean).join(" ")}
      role="img"
      aria-label={words ? `${label}: ${words}` : label}
      aria-describedby={problem && !small ? describedBy : undefined}
      data-stage={key}
      data-state={item ? (item.drawn?.state ?? "built-in") : undefined}
      data-hash={item?.drawn?.hash}
    >
      <canvas ref={canvas} className="wl-picture" />
      {problem && !small && (
        <span className="wl-none" id={describedBy}>
          {problem} ShowSteward keeps trying.
        </span>
      )}
      {children}
    </div>
  );
}
