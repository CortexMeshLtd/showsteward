/**
 * An animation as viewers would see it, on a whole stream in its theme: a still for a tile or a folder, drawn once by the real
 * player and kept (picture-turns.ts), and the one beside the tiles, which plays. Its words are a made-up viewer's.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode, type RefObject } from "react";
import type { AnimationEntry, PlayerTheme } from "@showsteward/protocol";
import { Icon } from "@showsteward/ui";
import type { AlertClock } from "../alert-looks/alert-clock.js";
import { ALERT_WIDGET, AlertStage } from "../alert-looks/alert-stage.js";
import { alertNow, STILL, type AlertTry } from "../alert-looks/alert-view.js";
import { LookStage } from "../overlays/look-preview.js";
import { createKept, createTurns, hasSomething } from "./picture-turns.js";

/** Of the twelve the page that draws them has room for: the ones on a page of their own come first. */
const AT_ONCE = 6;
/** After the last thing said of it: its fonts and pictures are there by then. */
const SETTLE_MS = 400;
/** One with nothing in it yet, such as a video that is still being read, is looked at again so often before the next ones get their turn. */
const LOOKS = 8;
/** Drawn, and still empty, by the end of so many turns: that is what it looks like, so it is kept. */
const TURNS = 3;

const turns = createTurns(AT_ONCE);
/** Their pixels, not canvases: those are empty after a graphics driver has started again. */
const kept = createKept<ImageData>(240);

type Pictured = Pick<AnimationEntry, "id" | "updatedAt" | "forAlert">;
/** What it is tried as: the alert it was made for, or a cheer, which has a name, an amount and a message. */
export const triedAs = ({ id, forAlert }: Pick<Pictured, "id" | "forAlert">): AlertTry => ({ kind: forAlert ?? "cheer", animation: id });

/** True while it is in view, or nearly. */
function useNear(box: RefObject<HTMLElement | null>): boolean {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const seen = new IntersectionObserver((entries) => setNear(entries.at(-1)?.isIntersecting === true), { rootMargin: "300px 0px" });
    seen.observe(box.current!);
    return () => seen.disconnect();
  }, [box]);
  return near;
}

export function AnimationPicture({
  entry,
  theme,
  small = false,
  children,
}: {
  entry: Pictured;
  /** Null until it is known. */
  theme: PlayerTheme | null;
  /** One of several in a picture: drawn small, and never shown bigger. */
  small?: boolean;
  /** Over the picture. */
  children?: ReactNode;
}): ReactElement {
  const box = useRef<HTMLSpanElement>(null);
  const near = useNear(box);
  const key = theme && JSON.stringify([entry.id, entry.updatedAt, small, theme]);
  const [, redraw] = useState(0);
  const picture = key ? kept.get(key) : null;
  const [turn, setTurn] = useState(false);
  /** How often it had nothing to show by the end of its turn, as when this PC has too much to do: it waits for another, behind the others. */
  const [misses, setMisses] = useState({ key, times: 0 });
  const missed = misses.key === key ? misses.times : 0;
  const wanted = near && key !== null && picture === null;
  useEffect(() => {
    if (!wanted) return;
    const over = turns.ask(() => setTurn(true));
    return () => {
      setTurn(false);
      over();
    };
  }, [wanted, key, missed]);

  const keep = (pixels: ImageData): void => {
    kept.put(key!, pixels);
    redraw((n) => n + 1);
  };

  return (
    <span ref={box} className="af-pic stage game" data-drawn={picture ? "" : undefined} aria-hidden="true">
      {picture ? (
        <Still picture={picture} />
      ) : wanted && turn ? (
        <Drawing
          key={`${missed} ${key}`}
          entry={entry}
          theme={theme!}
          onNothing={(empty) => (empty && missed + 1 >= TURNS ? keep(empty) : setMisses({ key, times: missed + 1 }))}
          onDrawn={keep}
        />
      ) : null}
      {children}
    </span>
  );
}

function Still({ picture }: { picture: ImageData }): ReactElement {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const to = canvas.current!;
    to.width = picture.width;
    to.height = picture.height;
    const draw = (): void => to.getContext("2d")?.putImageData(picture, 0, 0);
    draw();
    // A graphics driver that starts again takes with it what was on every canvas.
    to.addEventListener("contextrestored", draw);
    return () => to.removeEventListener("contextrestored", draw);
  }, [picture]);
  return <canvas ref={canvas} className="af-still" />;
}

/** Drawn by the overlay's own page until it has settled, then copied. */
function Drawing({
  entry,
  theme,
  onDrawn,
  onNothing,
}: {
  entry: Pictured;
  theme: PlayerTheme;
  onDrawn: (picture: ImageData) => void;
  /** By the end of its turn; `empty` when it was drawn, with nothing in it. */
  onNothing: (empty: ImageData | null) => void;
}): ReactElement {
  const box = useRef<HTMLSpanElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const done = useRef({ onDrawn, onNothing });
  done.current = { onDrawn, onNothing };
  useEffect(() => () => clearTimeout(timer.current), []);
  const look = (left: number): void => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      let empty: ImageData | null = null;
      const from = box.current?.querySelector<HTMLCanvasElement>("canvas[data-painted]");
      const pen = from && from.width > 1 ? from.getContext("2d") : null;
      if (from && pen) {
        const picture = pen.getImageData(0, 0, from.width, from.height);
        if (hasSomething(picture.data)) return done.current.onDrawn(picture);
        empty = picture;
      }
      if (left > 0) look(left - 1);
      else done.current.onNothing(empty);
    }, SETTLE_MS);
  };
  return (
    <span ref={box}>
      <LookStage
        widget={ALERT_WIDGET}
        look="built-in"
        alert={{ ...STILL, ...triedAs(entry) }}
        view="whole"
        theme={theme}
        label=""
        small
        className="wl-fill"
        onItem={(item) => alertNow(item?.props) && look(LOOKS)}
      />
    </span>
  );
}

/** The one that plays, on a clock of its page's. */
export function AnimationShown({ entry, theme, clock }: { entry: AnimationEntry; theme: PlayerTheme | null; clock: AlertClock }): ReactElement {
  return theme ? (
    <AlertStage look="built-in" ask={triedAs(entry)} clock={clock} theme={theme} label={entry.name} className="af-shown" />
  ) : (
    <div className="stage game af-shown">
      <Icon name="film" size="xl" />
    </div>
  );
}
