/** Looks in a list (S-O51, S-O52, S-O54, S-O59) and on a theme's card (S-O58): their small pictures. */
import type { ReactElement } from "react";
import { LOOK_TYPES, type LookSummary, type LookType, type OwnTheme, type PlayerTheme } from "@showsteward/protocol";
import { Icon } from "@showsteward/ui";
import { lookTheme } from "./arriving-format.js";
import { LookPicture } from "./look-picture.js";

export type LookFrameOf = { readonly look: string; readonly hash: string } | null;

/** A small picture. `frame` null: the built-in one. `off`: there is nothing to show of it. */
export function LookMini({
  type,
  frame,
  theme,
  off = false,
  label,
}: {
  type: LookType | null;
  frame: LookFrameOf;
  theme?: PlayerTheme | undefined;
  off?: boolean;
  label: string;
}): ReactElement {
  if (off || type === null)
    return (
      <div className="lks-mini off" aria-hidden="true">
        <Icon name={off ? "eyeoff" : "layers"} size="sm" />
      </div>
    );
  return (
    <div className="lks-mini">
      <LookPicture type={type} frame={frame} widget={null} theme={theme} label={label} small />
    </div>
  );
}

/** What a theme's drawing shows of its looks. A kind that isn't named has the built-in one. */
export interface ThemeLooksShown {
  readonly theme: PlayerTheme;
  readonly frames: Readonly<Partial<Record<LookType, LookFrameOf>>>;
}

/** The first of the theme's looks: beside the alert there is room for two. One for alerts is drawn as the alert itself. */
export const laidLooks = (looks: ThemeLooksShown | undefined): { type: LookType; frame: LookFrameOf }[] =>
  LOOK_TYPES.filter((type) => type !== "alert")
    .flatMap((type) => (looks && type in looks.frames ? [{ type, frame: looks.frames[type] ?? null }] : []))
    .slice(0, 2);

/** A look of the streamer's own, as it may be drawn: null while it waits to be looked at, or doesn't pass. */
export const frameOf = (look: Pick<LookSummary, "id" | "hash" | "held" | "passes"> | undefined): LookFrameOf =>
  look && !look.held && look.passes ? { look: look.id, hash: look.hash } : null;

/** The same for a theme of the streamer's own. Undefined for one with no looks, whose drawing is as it always was. */
export function themeLooksShown(theme: OwnTheme, looks: readonly LookSummary[]): ThemeLooksShown | undefined {
  const mine = Object.entries(theme.looks ?? {}) as [LookType, string][];
  if (mine.length === 0) return undefined;
  return {
    theme: lookTheme({ look: theme.look, parts: theme.parts, picture: theme.picture?.asset ?? null, font: theme.font }),
    frames: Object.fromEntries(mine.map(([type, id]) => [type, frameOf(looks.find((l) => l.id === id))])),
  };
}
