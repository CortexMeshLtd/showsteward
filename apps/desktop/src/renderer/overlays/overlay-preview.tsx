/**
 * The overlay drawn small in the window, in a theme (S-O01's cards, S-O03's live preview).
 *
 * The window cannot show the overlay page itself (its content rules load nothing from the overlay
 * server, and it has none of the page's styles), so these are drawn with the window's own CSS
 * (app.css, "Overlay settings screens"), from the approved mock-ups' theme looks. Sizes are in
 * container units, so they scale with the stage, as on a 1080p canvas.
 *
 * A theme of the streamer's own (decision 37) draws from the same custom properties the overlay page
 * reads (protocol ownThemeCssVars), set on the stage, with its picture and font from /assets.
 */
import { useEffect, type CSSProperties, type ReactElement, type ReactNode } from "react";
import type { OverlayThemeFont, OverlayThemeId, PlayerOwnLook } from "@showsteward/protocol";
import { Icon, type IconName } from "@showsteward/ui";
import { loadFace } from "../animations/editor/text/text-fonts.js";
import { ownPreviewVars } from "./own-themes-format.js";

export interface ThemeLook {
  theme: OverlayThemeId;
  accent: string;
  font: OverlayThemeFont;
  /** A theme of the streamer's own: each part's look. `theme` is then the look its shapes come from. */
  own?: PlayerOwnLook | null;
  /** S-O09: the picture of a file not yet added, as a data: address. */
  pictureUrl?: string | null;
  /** S-O09: the own font is already in the window (a file not yet added), so it is not fetched from /assets. */
  fontLoaded?: boolean;
}

/** What is behind the overlay: a stand-in for the game picture, a dark scene or a light one (S-O06 "Behind it"). */
export type Backdrop = "game" | "dark" | "light";

/** A 16:9 stage over a stand-in for the game picture, drawn in a theme. */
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
  const own = look.own ?? null;
  const ownFont = look.fontLoaded ? null : (own?.font?.asset ?? null);
  const usesBungee = own ? Object.values(own.parts).some((p) => p.font === "bungee") : false;
  useEffect(() => {
    if (ownFont) loadFace({ kind: "asset", asset: ownFont, family: ownFont });
  }, [ownFont]);
  useEffect(() => {
    if (!own) return;
    loadFace({ kind: "built-in", id: "nunito" });
    if (usesBungee) loadFace({ kind: "built-in", id: "bungee" });
  }, [own, usesBungee]);
  const style = { "--ovs-ac": look.accent, ...(own ? ownPreviewVars(own, look.pictureUrl ?? null) : {}) } as CSSProperties;
  return (
    <div
      className={["stage ovs", backdrop === "game" ? "game" : "ovs-" + backdrop, className].filter(Boolean).join(" ")}
      data-ovs-theme={look.theme}
      data-ovs-font={own ? undefined : look.font}
      data-ovs-own={own ? "" : undefined}
      style={style}
      role="img"
      aria-label={label}
    >
      {children}
    </div>
  );
}

/** The sample alert in S-O01's cards: "New follower · mossy_owl"; S-O06 shows a sub with its message. */
export function SampleAlert({
  className,
  icon = "heart",
  label = "New follower",
  name = "mossy_owl",
  message,
}: {
  className?: string;
  icon?: IconName;
  label?: string;
  name?: string;
  message?: string;
} = {}): ReactElement {
  return (
    <div className={["ovs-alert", className].filter(Boolean).join(" ")}>
      <div className="ovs-a">
        <Icon name={icon} size="sm" /> {label}
      </div>
      <div className="ovs-n">{name}</div>
      {message && <div className="ovs-m">{message}</div>}
    </div>
  );
}

/** The now playing card (S-O01, S-O06): cover, "Now playing", the track and the artist. */
export function PreviewNowPlaying({ className, bars = false }: { className?: string; bars?: boolean }): ReactElement {
  return (
    <div className={["ovs-np", className].filter(Boolean).join(" ")}>
      <span className="ovs-np-art" aria-hidden="true">
        <Icon name="music" />
      </span>
      <span className="ovs-np-text">
        <span className="ovs-lab">Now playing</span>
        Paperweight Waltz
        <span className="ovs-np-by">Hold Music Heroes</span>
      </span>
      {bars && (
        <span className="ovs-eq" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      )}
    </div>
  );
}

/** A name tag (S-O06): who used a command or reward. */
export function PreviewTag({ className, name = "tin_can_tom" }: { className?: string; name?: string }): ReactElement {
  return (
    <div className={["ovs-tag", className].filter(Boolean).join(" ")}>
      <Icon name="command" /> <b>{name}</b> used !hype
    </div>
  );
}

export interface PreviewLine {
  key: string;
  name: string;
  text: string;
  badge: "host" | "mod" | "vip" | "sub" | null;
  /** The viewer's own name colour, or "" for none. */
  colour: string;
  emote?: boolean;
  /** About to fade. */
  fading?: boolean;
}

const BADGE_WORDS: Readonly<Record<NonNullable<PreviewLine["badge"]>, string>> = { host: "host", mod: "mod", vip: "vip", sub: "sub" };

export interface ChatLook {
  showBadges: boolean;
  showEmotes: boolean;
  nameColours: "theme" | "viewer";
  newest: "bottom" | "top";
  /** Text size on a 1080p canvas, in canvas pixels. */
  fontSize?: number;
  /**
   * Decision 37: the size is the streamer's own (the player's chatSizeIsOwn), so a theme of their own
   * leaves it alone; otherwise the theme's text size scales it (--ss-own-chat-scale, 1 outside one).
   */
  ownSize?: boolean;
}

/** Chat lines as the chat widget draws them. */
export function PreviewChat({ lines, look, className }: { lines: readonly PreviewLine[]; look: ChatLook; className?: string }): ReactElement {
  const ordered = look.newest === "top" ? [...lines].reverse() : lines;
  // 1080 canvas pixels across a stage 1920 wide: one canvas pixel is 100/1920 of the stage's width.
  const base = look.fontSize ? `${(look.fontSize * 100) / 1920}cqw` : null;
  const size = base ? { fontSize: look.ownSize ? base : `calc(${base} * var(--ss-own-chat-scale, 1))` } : undefined;
  return (
    <div className={["ovs-chat", look.newest === "top" ? "is-top" : "", className].filter(Boolean).join(" ")} style={size}>
      {ordered.map((line) => (
        <p key={line.key} className={line.fading ? "is-fading" : undefined}>
          {look.showBadges && line.badge && <span className={`badge ${line.badge === "host" ? "mod" : line.badge}`}>{BADGE_WORDS[line.badge]}</span>}{" "}
          <b style={look.nameColours === "viewer" && line.colour ? { color: line.colour } : undefined}>{line.name}</b> {line.text}
          {line.emote && (look.showEmotes ? <span className="emote" aria-hidden="true" /> : " Kappa")}
        </p>
      ))}
    </div>
  );
}

/** A card widget: small label above, the content below (countdown, goal, latest, image, text). */
export function PreviewCard({
  label,
  align = "left",
  className,
  children,
}: {
  label: string;
  align?: "left" | "center" | "right";
  className?: string;
  children: ReactNode;
}): ReactElement {
  return (
    <div className={["ovs-w", `is-${align}`, className].filter(Boolean).join(" ")}>
      {label && <span className="ovs-lab">{label}</span>}
      {children}
    </div>
  );
}

/** An icon tile, standing in for a picture. */
export function PreviewArt({ icon }: { icon: IconName }): ReactElement {
  return (
    <div className="ovs-art" aria-hidden="true">
      <Icon name={icon} />
    </div>
  );
}

/** The samples S-O01's cards and S-O03's preview show when there is no real chat yet. */
export const SAMPLE_LINES: readonly PreviewLine[] = [
  { key: "s1", name: "PixelWarden", text: "welcome in everyone", badge: "mod", colour: "#5fd38d" },
  { key: "s2", name: "alexplays", text: "that creeper had a plan", badge: "sub", colour: "#ff8fc4", emote: true },
  { key: "s3", name: "mossy_owl", text: "hi, just found the stream", badge: null, colour: "#9d7bff" },
  { key: "s4", name: "Rookwood", text: "it's Create with a few extras", badge: "vip", colour: "#f2b84b" },
  { key: "s5", name: "mossy_owl", text: "this is the cosiest stream", badge: null, colour: "#9d7bff" },
  { key: "s6", name: "DeeDeeBricks", text: "are we doing the nether tonight?", badge: "sub", colour: "#6fd8ee" },
];
