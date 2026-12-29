/**
 * A theme shown small in the window (S-O01's cards, S-O03's live preview, S-O06, S-O08, the setup wizard): the same drawing
 * as on the overlay (@showsteward/player looks/sample.ts), standing still, with words that are made up. A stage is a whole
 * 1920 × 1080 stream drawn small: everything on it has the size and the place it has there, so it shows how much of the
 * picture a theme takes. Only an alert's small square in a list is a close-up (AlertPicture).
 */
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from "react";
import {
  ALERT_LOOK_BOX,
  alertCardNow,
  alertThemeOf,
  NOW_PLAYING_SAMPLE,
  overlayTheme,
  SAMPLE_CHAT,
  type OverlayThemeId,
  type PlayerTheme,
} from "@showsteward/protocol";
import type { ThemeKind } from "@showsteward/player/theme-html";
import { loadFace } from "../assets/font-face.js";
import type * as SampleDrawing from "./sample-drawing.js";
import type { Sample, SampleLine, SampleNow } from "./sample-drawing.js";

export interface ThemeLook {
  theme: PlayerTheme;
  /** The set its alerts are of, where that isn't the one of the theme its widgets are shaped like. */
  alertSet?: OverlayThemeId;
  /** S-O09: the picture of a file not yet added, as a data: address. */
  pictureUrl?: string | null;
  /** S-O09: the own font is already in the window (a file not yet added), so it is not fetched from /assets. */
  fontLoaded?: boolean;
}

/** What is behind the overlay: a stand-in for the game picture, a dark scene or a light one (S-O06 "Behind it"). */
export type Backdrop = "game" | "dark" | "light";

const Look = createContext<ThemeLook | null>(null);

function useOwnFont({ theme, fontLoaded }: ThemeLook): void {
  const ownFont = fontLoaded ? null : (theme.own?.font?.asset ?? null);
  useEffect(() => {
    if (ownFont) loadFace({ kind: "asset", asset: ownFont, family: ownFont });
  }, [ownFont]);
}

/** A 16:9 stage over a stand-in for the game picture, with a theme's things on it. */
export function ThemeStage({
  look,
  label,
  className,
  backdrop = "game",
  children,
}: {
  look: ThemeLook;
  label: string;
  className?: string;
  backdrop?: Backdrop;
  children: ReactNode;
}): ReactElement {
  useOwnFont(look);
  return (
    <div className={["stage ovs", backdrop === "game" ? "game" : "ovs-" + backdrop, className].filter(Boolean).join(" ")} role="img" aria-label={label}>
      <Look value={look}>{children}</Look>
    </div>
  );
}

type Drawing = typeof SampleDrawing;
/** Null until the first theme is shown. */
let drawing: Drawing | null = null;
let loading: Promise<Drawing> | undefined;
const loadDrawing = (): Promise<Drawing> => (loading ??= import("./sample-drawing.js").then((m) => (drawing = m)));

/** Left, top, width and height on a 1920 × 1080 stream. */
export type Box = readonly [left: number, top: number, width: number, height: number];

/** One of a theme's things. What it says may need the player to work it out; null: nothing to show. */
export function Themed({
  kind,
  box: [left, top, width, height],
  scale = 1,
  moves = false,
  className,
  now,
}: {
  kind: ThemeKind;
  box: Box;
  /** Drawn this much bigger than on stream, in the same place: a close-up, or a label that is only there to be read. */
  scale?: number;
  moves?: boolean;
  className?: string | undefined;
  now: SampleNow | ((draw: Drawing, theme: PlayerTheme) => SampleNow | null);
}): ReactElement {
  const look = useContext(Look)!;
  const place = useRef<HTMLDivElement>(null);
  const [draw, setDraw] = useState(drawing);
  const sample = useRef<Sample | null>(null);
  const address = useRef<string | null>(null);
  address.current = look.pictureUrl ?? null;
  useEffect(() => {
    if (draw) return;
    let here = true;
    void loadDrawing().then((m) => here && setDraw(m));
    return () => {
      here = false;
    };
  }, [draw]);
  useLayoutEffect(() => {
    if (!draw || !place.current) return;
    const made = draw.drawSample(place.current, kind, { moves, asset: (id) => address.current ?? `/assets/${encodeURIComponent(id)}` });
    sample.current = made;
    return () => {
      sample.current = null;
      made.remove();
    };
  }, [draw, kind, moves]);
  // After every change of the page: the drawing itself leaves alone what is the same.
  useLayoutEffect(() => {
    if (!draw) return;
    const said = typeof now === "function" ? now(draw, look.theme) : now;
    if (said) sample.current?.draw(look.theme, said);
  });
  const at = (of: number, all: number): string => `${(of / all) * 100}%`;
  return (
    <div
      className={["ovs-themed", className].filter(Boolean).join(" ")}
      data-kind={kind}
      data-look={look.theme.look}
      // Its stage has the name; the theme's own drawings have none.
      aria-hidden="true"
      style={{ left: at(left, 1920), top: at(top, 1080), width: at(width, 1920), height: at(height, 1080) }}
    >
      <div ref={place} style={{ "--ovs-by": scale, width: width / scale, height: height / scale } as CSSProperties} />
    </div>
  );
}

/** Where the sets' alerts are on a stream. */
const ALERT_AT: Box = [(1920 - ALERT_LOOK_BOX.width) / 2, 119, ALERT_LOOK_BOX.width, ALERT_LOOK_BOX.height];

/** An alert, "New follower" by mossy_owl unless it is told, where alerts are. */
export function SampleAlert({
  play = 0,
  sub,
  className,
}: {
  /** Counted up by "Play a sample": it comes in again, as the theme has it. */
  play?: number;
  /** S-O06 shows a sub with its message, by this name. */
  sub?: string;
  className?: string;
}): ReactElement {
  const look = useContext(Look)!;
  const theme = alertThemeOf(look.theme, look.alertSet ?? look.theme.look);
  const now = sub
    ? alertCardNow({ alert: "resub", values: { user: sub, months: "7" } }, { title: sub, main: "Subscribed · 7 months", second: "seven months of cosy builds" })
    : alertCardNow({ alert: "follow", values: { user: "mossy_owl" } }, { title: "mossy_owl", main: "New follower", second: "" });
  const ownWay = overlayTheme(theme.look).alertWay !== null;
  return (
    <Look value={{ ...look, theme }}>
      <Themed
        key={play}
        kind="alert"
        box={ALERT_AT}
        moves={play > 0 && ownWay}
        now={now}
        className={[className, play > 0 && !ownWay && "te-play"].filter(Boolean).join(" ")}
      />
    </Look>
  );
}

/** How much bigger an alert is close up: the widest there can be, with bulbs round it, is just inside the picture. */
const CLOSE = 1.85;
const CLOSE_AT: Box = [
  (1920 - ALERT_LOOK_BOX.width * CLOSE) / 2,
  (1080 - ALERT_LOOK_BOX.height * CLOSE) / 2,
  ALERT_LOOK_BOX.width * CLOSE,
  ALERT_LOOK_BOX.height * CLOSE,
];

/** A built-in animation's alert: on a whole stream, or `close` up and by itself where that would be too small to see. */
export function AlertPicture({ look, animation, close }: { look: ThemeLook; animation: string; close: boolean }): ReactElement {
  useOwnFont(look);
  return (
    <Look value={look}>
      <Themed
        kind="alert"
        box={close ? CLOSE_AT : ALERT_AT}
        scale={close ? CLOSE : 1}
        now={(draw) => {
          const said = draw.alertPictureNow(animation);
          // By itself it is in the middle, wherever the animation has it.
          return said && close ? { ...said, classes: said.classes?.filter((c) => c !== "at-top" && c !== "at-right") } : said;
        }}
      />
    </Look>
  );
}

/** The now playing card (S-O01, S-O06): cover, the track and the artist, in the corner it usually has. */
export function SampleNowPlaying({ className }: { className?: string | undefined }): ReactElement {
  return (
    <Themed
      kind="now-playing"
      box={[1370, 914, 520, 130]}
      className={className}
      now={{
        texts: { title: NOW_PLAYING_SAMPLE.title, artist: NOW_PLAYING_SAMPLE.artist, requested: "", cover: "" },
        classes: ["artwork", "at-right"],
        align: "right",
      }}
    />
  );
}

/** The goal bar, half-way to what it is for, in its corner. */
export function SampleGoal(): ReactElement {
  return <SampleWidget kind="goal" props={{ label: "Nether fund", current: 35, target: 100, currency: "GBP" }} box={[1450, 36, 440, 140]} />;
}

/** What else is on a stream while an alert plays: the chat and a goal, in this theme. It fills the stage it is put on. */
export function StreamAround({ look }: { look: ThemeLook }): ReactElement {
  useOwnFont(look);
  return (
    <div className="ovs ovs-around" aria-hidden="true">
      <Look value={look}>
        <SampleChat lines={[SAMPLE_LINES[1]!, SAMPLE_LINES[4]!]} props={{ showBadges: false }} />
        <SampleGoal />
      </Look>
    </div>
  );
}

const TAG_AT: Box = [2, 772, 1244, 300];
/** A name tag (S-O06): who used a command or reward, where they are on a stream. */
export function SampleTag({ box = TAG_AT, name = "tin_can_tom", className }: { box?: Box; name?: string; className?: string | undefined }): ReactElement {
  return <Themed kind="name-tag" box={box} className={className} now={{ texts: { name, verb: "used", what: "!hype" }, classes: ["command"] }} />;
}

/** A widget with made-up settings, as its own page would have them. */
export function SampleWidget({
  kind,
  props,
  ...place
}: {
  kind: ThemeKind;
  props: Readonly<Record<string, unknown>>;
  box: Box;
  className?: string;
}): ReactElement {
  return <Themed kind={kind} {...place} now={(draw, theme) => draw.lookNow(kind, { ...props, look: theme.look })} />;
}

export interface PreviewLine {
  key: string;
  name: string;
  text: string;
  badge: "host" | "mod" | "vip" | "sub" | null;
  /** The viewer's own name colour, or "" for none. */
  colour: string;
}

const BADGES = { host: "broadcaster", mod: "moderator", vip: "vip", sub: "subscriber" } as const;
const BADGE_NAMES = ["host", "mod", "vip", "sub"] as const;
const toLine = ({ key, name, text, badge, colour }: PreviewLine): SampleLine => ({
  key,
  name,
  userId: name,
  ...(colour ? { color: colour } : {}),
  badges: badge ? [BADGES[badge]] : [],
  fragments: [{ text }],
});

/** Chat lines, as the chat box draws them. `props`: the widget's settings. */
export function SampleChat({
  lines,
  props = {},
  box = [48, 486, 900, 540],
  moves = false,
  className,
}: {
  lines: readonly PreviewLine[];
  props?: Readonly<Record<string, unknown>>;
  box?: Box;
  moves?: boolean;
  className?: string | undefined;
}): ReactElement {
  return <Themed kind="chat" box={box} moves={moves} className={className} now={(draw, theme) => draw.chatSampleNow(theme, props, lines.map(toLine))} />;
}

/** The overlay's made-up chat (protocol's widget-samples.ts), but for its lines of emotes: S-O01's cards and S-O03's preview show it when there is no real chat yet. */
export const SAMPLE_LINES: readonly PreviewLine[] = SAMPLE_CHAT.filter((line) => line.fragments.every((f) => !("emote" in f)))
  .slice(0, 6)
  .map(({ name, color, badges, fragments }, i) => ({
    ...{ key: `s${i + 1}`, name, colour: color },
    text: fragments.map((f) => f.text).join(""),
    badge: BADGE_NAMES.find((badge) => badges.some((b) => b === BADGES[badge])) ?? null,
  }));
