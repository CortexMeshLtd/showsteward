/**
 * How a widget is drawn with a look that isn't one of the streamer's own yet, as one small agreement with whatever draws it:
 * one an assistant suggests (S-O36), or one in a file being imported (S-O38, S-O53). ./look-picture.tsx does. A look somebody else wrote may only
 * be drawn in the closed frame through the overlay's own page (decision 72), so a preview has to be that page, never HTML
 * put into this window.
 */
import type { ComponentType } from "react";
import type { LookStepId, LookType, PlayerTheme } from "@showsteward/protocol";
import type { PreviewedItem } from "../overlays/look-preview.js";

/** "Try on both": what the widget is shown with. */
export type LookSample = "usual" | "follow" | "count" | "reached" | "message" | "mod" | LookStepId;

export interface LookPreviewProps {
  readonly type: LookType;
  /**
   * What the overlay page is told of a widget (`lookFrame`): a look's id, a suggestion's, or that of one being imported
   * (`frame` of ArrivedLookInfo), and the hash of the version. Null: the built-in look.
   */
  readonly frame: { readonly look: string; readonly hash: string } | null;
  /** A widget that has this look now, for its box and the values it shows; null where none has it, as with every new look. */
  readonly widget: { readonly layout: string; readonly widget: string } | null;
  /** Left out: "usual". */
  readonly sample?: LookSample;
  /** Another number is another press of the same button: play it again. */
  readonly turn?: number;
  /** What it is, for a screen reader: "Nether bar on stream now". */
  readonly label: string;
  /** A thumbnail: it gives way to a big one, and says nothing over its picture. */
  readonly small?: boolean;
  /** On a stage that is all of a stream, where on it the widget is. Left out: a close-up. */
  readonly whole?: readonly [x: number, y: number] | undefined;
  /** The theme to draw it in: the one it comes with, or one being edited. Left out: the theme in use. */
  readonly theme?: PlayerTheme | undefined;
  /** What the preview says of it, whenever that changes: drawn or not, and how quickly. */
  readonly onDrawn?: (item: PreviewedItem | null) => void;
}
export type LookPreview = ComponentType<LookPreviewProps>;
