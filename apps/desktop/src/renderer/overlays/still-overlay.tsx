/**
 * The overlay itself on Overlay layouts' canvas, standing still (S-O02, decision 93): the player OBS has (preview-player.ts
 * mountStill) with every widget's sample, where it is and as big as it is. It is given a new state when a widget has been
 * put somewhere, and nothing at all while one is being dragged, so the page keeps the screen's own frame rate.
 *
 * A widget with HTML of the streamer's own is drawn over the player's, in its box, by the hidden page that makes pictures
 * of it (look-preview.tsx): a closed frame for each would be slow to have on a page that is being worked on.
 *
 * "Play" goes through a few of the streamer's alerts in turn, without a sound, until it is stopped.
 */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactElement } from "react";
import {
  NOW_PLAYING_WIDGET,
  nowPlayingAt,
  nowPlayingRoom,
  OVERLAY_WIDGET_EVENTS,
  SAMPLE_CHAT,
  sampleChatLine,
  type LayoutDrawing,
  type PlayerLayout,
} from "@showsteward/protocol";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { LookStage, type PreviewedItem } from "./look-preview.js";
import { widgetName } from "./overlays-format.js";
import type { ThemeData } from "./own-themes-data.js";
import type * as PreviewPlayerModule from "./preview-player.js";
import type { StillPlayer } from "./preview-player.js";
import { ALERT_GAP_MS, alertLength, drawingKey, ownDrawn, stillState, type AlertShown, type OwnDrawn } from "./still-overlay-format.js";

type PlayerModule = Pick<typeof PreviewPlayerModule, "mountStill" | "slotOf">;
let loading: Promise<PlayerModule> | null = null;
/** The player is loaded when the page first opens, so it costs the window nothing before. */
const loadPlayer = (): Promise<PlayerModule> => (loading ??= import("./preview-player.js"));

/** The Core's drawing of a layout in a theme (null: the one it has on stream), made again when something in it changes. */
export function useLayoutDrawing(
  connection: ConnectionState | null,
  layout: PlayerLayout | null,
  theme: string | null,
  { settings, own }: Pick<ThemeData, "settings" | "own">,
): { drawing: LayoutDrawing | null; failed: boolean } {
  const bridge = useBridge();
  const [made, setMade] = useState<{ drawing: LayoutDrawing; layout: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const id = layout?.id ?? null;
  const key = useMemo(() => layout && drawingKey(layout), [layout]);
  // The streamer's alerts, and their own HTML.
  const alerts = useTopic("alertLooks.state");
  const looks = useTopic("widgetLooks.state");
  const others = useMemo(() => JSON.stringify([alerts, looks]), [alerts, looks]);

  useEffect(() => {
    if (id === null || connection !== "connected") return;
    let live = true;
    bridge.request("layoutDemo.drawing", { layout: id, theme }).then(
      (drawing) => {
        if (!live) return;
        setMade({ drawing, layout: id });
        setFailed(false);
      },
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [bridge, connection, id, key, theme, others, settings, own]);

  return { drawing: made !== null && made.layout === id ? made.drawing : null, failed };
}

const STILL: AlertShown = { index: 0, playing: false, turn: 0 };

/** The alert that shows: the first, still, or each in its turn while they play. */
function useAlertShown(drawing: LayoutDrawing | null, playing: boolean): AlertShown {
  const [shown, setShown] = useState(STILL);
  const count = drawing?.alerts.length ?? 0;
  const lengths = useRef<LayoutDrawing | null>(null);
  lengths.current = drawing;
  useEffect(() => {
    if (!playing || count === 0) {
      setShown((was) => (was.playing || was.index !== 0 ? { index: 0, playing: false, turn: was.turn + 1 } : was));
      return;
    }
    let next: ReturnType<typeof setTimeout>;
    const show = (index: number): void => {
      setShown((was) => ({ index, playing: true, turn: was.turn + 1 }));
      const length = lengths.current ? alertLength(lengths.current, index) : 0;
      next = setTimeout(() => show((index + 1) % count), length + ALERT_GAP_MS);
    };
    show(0);
    return () => clearTimeout(next);
  }, [playing, count]);
  return shown.index < count || count === 0 ? shown : STILL;
}

const OWN = { position: "absolute", pointerEvents: "none" } as const;
const FILLED: CSSProperties = { ...OWN, inset: 0 };

/** Now playing's card may be bigger than its box, out from its corner of the canvas, as the overlay draws it (widgets/now-playing.ts). */
function roomOf({ widget }: OwnDrawn, canvas: { width: number; height: number }): CSSProperties {
  if (widget.type !== NOW_PLAYING_WIDGET) return FILLED;
  const { side, edge } = nowPlayingAt((widget.x + widget.width / 2) / canvas.width, (widget.y + widget.height / 2) / canvas.height);
  return {
    ...OWN,
    ...nowPlayingRoom(widget),
    [edge]: 0,
    ...(side === "centre" ? { left: "50%", transform: "translateX(-50%)" } : { [side]: 0 }),
  };
}

export const StillOverlay = memo(function StillOverlay({
  drawing,
  layout,
  moving,
  playing,
  onTooLong,
}: {
  drawing: LayoutDrawing;
  /** The layout as the page has it, with a widget where it has just been put. */
  layout: PlayerLayout;
  /** The widget being dragged or sized. */
  moving: string | null;
  playing: boolean;
  /** A widget has more words than there is room for in its box, even at the smallest, or no longer has. It stays the same function. */
  onTooLong: (widget: string, is: boolean) => void;
}): ReactElement {
  const host = useRef<HTMLDivElement>(null);
  const [still, setStill] = useState<{ player: StillPlayer; slotOf: PlayerModule["slotOf"] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [scale, setScale] = useState(0);
  const shown = useAlertShown(drawing, playing);
  const { widgets, canvas } = layout;
  // What is said in chat comes once, and the emotes in it only float up a wall that is there.
  const wall = widgets.some((w) => w.type === "emote-wall" && w.visible);

  useEffect(() => {
    let mounted: StillPlayer | null = null;
    let live = true;
    void loadPlayer().then(
      (m) => {
        if (!live || !host.current) return;
        mounted = m.mountStill(host.current, onTooLong);
        setStill({ player: mounted, slotOf: m.slotOf });
      },
      () => live && setFailed(true),
    );
    return () => {
      live = false;
      mounted?.dispose();
      setStill(null);
    };
  }, [wall, onTooLong]);

  useLayoutEffect(() => {
    const box = host.current!;
    const measure = (): void => setScale(box.clientWidth / canvas.width);
    measure();
    const sizes = new ResizeObserver(measure);
    sizes.observe(box);
    return () => sizes.disconnect();
  }, [canvas.width]);

  const spoken = useRef<StillPlayer | null>(null);
  const state = useMemo(() => stillState(drawing, widgets, shown), [drawing, widgets, shown]);
  // Before it is painted: a widget that has been put down is drawn there in the same frame as its box goes.
  useLayoutEffect(() => {
    if (!still) return;
    const { player } = still;
    player.setNow(drawing.at);
    player.run(shown.playing);
    setFailed(!player.player.applyState(state).ok);
    if (spoken.current === player) return;
    spoken.current = player;
    SAMPLE_CHAT.forEach((_, n) =>
      player.player.emit({
        ...{ id: `sample-event-${n}`, type: OVERLAY_WIDGET_EVENTS.chatMessage, timestamp: drawing.at, source: "overlay" },
        payload: sampleChatLine(n, `sample-chat-${n}`),
      }),
    );
  }, [still, state, drawing.at, shown.playing]);

  useLayoutEffect(() => still?.player.moving(moving), [still, moving]);

  const own = useMemo(() => ownDrawn(drawing, widgets, shown), [drawing, widgets, shown]);
  /** Those the hidden page has a picture of, by the version it is of. */
  const [drawn, setDrawn] = useState<ReadonlyMap<string, string>>(new Map());
  const covered = useMemo(() => new Set(own.filter((o) => drawn.get(o.widget.id) === o.look.hash).map((o) => o.widget.id)), [own, drawn]);
  useLayoutEffect(() => still?.player.cover(covered), [still, covered]);
  const heard = useCallback((id: string, item: PreviewedItem | null): void => {
    const hash = item?.drawn?.state === "shown" ? item.drawn.hash : null;
    setDrawn((was) => {
      if ((was.get(id) ?? null) === hash) return was;
      const next = new Map(was);
      if (hash === null) next.delete(id);
      else next.set(id, hash);
      return next;
    });
  }, []);

  return (
    <div className="ol-still" aria-hidden="true">
      <div ref={host} className="op-player">
        {still &&
          scale > 0 &&
          own.map((o) => (
            <div key={o.widget.id} slot={still.slotOf(o.widget.id)} style={roomOf(o, canvas)}>
              <LookStage
                bare
                fit={1}
                view="whole"
                layout={layout.id}
                widget={o.widget}
                look={o.look}
                alert={o.alert}
                theme={drawing.state.theme}
                pixels={scale}
                label={widgetName(o.widget)}
                onItem={(item) => heard(o.widget.id, item)}
              />
            </div>
          ))}
      </div>
      {failed && <p className="op-note">The overlay could not be drawn here. Close the Studio and open it again.</p>}
    </div>
  );
});
