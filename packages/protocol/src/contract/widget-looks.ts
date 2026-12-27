/** The app's contract, one subject: decisions 72 and 76, a widget's own HTML and CSS (S-O31 to S-O38, S-O75 to S-O79, O-34). Joined in app-contract.ts. */
import { defineMethod, defineTopic } from "../contract.js";
import { leavingLookSchema, lookExportParamsSchema, lookExportResultSchema, lookFileImportParamsSchema, lookFileInspectionSchema } from "../look-arriving.js";
import {
  lookAcceptParamsSchema,
  lookChangedTargetSchema,
  lookCheckParamsSchema,
  lookCheckSchema,
  lookDetailSchema,
  lookDraftParamsSchema,
  lookOpenParamsSchema,
  lookOpenResultSchema,
  lookPreviewParamsSchema,
  lookPreviewStateSchema,
  lookResultSchema,
  lookSourceParamsSchema,
  lookSourceResultSchema,
  lookStartParamsSchema,
  lookStartResultSchema,
  lookStateSchema,
  lookTargetSchema,
  lookVersionParamsSchema,
  lookVersionResultSchema,
} from "../widget-looks.js";
import { z } from "zod";

/**
 * A change that could not be made answers `ok: false` with why, in words for the streamer. A change names the `revision`
 * it was made from: after somebody else's change it is refused as `stale`, with the look as it is now.
 *
 * Nothing here changes what is on stream: that is the theme's Save (`overlayThemes.save`), and "Don't save" is
 * `overlayThemes.discard`.
 */
export const widgetLooksMethods = {
  /** Every look of every theme, newest first, without the HTML and CSS. The same as `widgetLooks.state`. */
  "widgetLooks.list": defineMethod({ params: z.object({}), result: lookStateSchema }),
  /** One look with its HTML and CSS, draft, versions and what the checks say. */
  "widgetLooks.get": defineMethod({ params: lookTargetSchema, result: lookDetailSchema }),
  /** S-O75: what the editor opens on for one place in a theme: its look, or the HTML it has without one. Changes nothing. */
  "widgetLooks.open": defineMethod({ params: lookOpenParamsSchema, result: lookOpenResultSchema }),
  /** The first change typed in a place with none of its own: makes its look, with this as the draft. The theme doesn't name it until it is saved. */
  "widgetLooks.start": defineMethod({ params: lookStartParamsSchema, result: lookStartResultSchema }),
  /** S-O78 "Start from something else": the HTML to put in the editor. Keeps nothing. */
  "widgetLooks.source": defineMethod({ params: lookSourceParamsSchema, result: lookSourceResultSchema }),
  /** What the checks say about any HTML and CSS, before it is kept anywhere. */
  "widgetLooks.check": defineMethod({ params: lookCheckParamsSchema, result: lookCheckSchema }),
  /** Keeps the draft, stored locally, also one with errors in it. Nothing on stream changes. */
  "widgetLooks.saveDraft": defineMethod({ params: lookDraftParamsSchema, result: lookResultSchema }),
  /** Throws the draft away; what was saved stays. */
  "widgetLooks.dropDraft": defineMethod({ params: lookChangedTargetSchema, result: lookResultSchema }),
  /** S-O35: one of the versions kept, with its HTML and CSS. To put it back it is saved as the draft (`from` a version), and waits for Save. */
  "widgetLooks.version": defineMethod({ params: lookVersionParamsSchema, result: lookVersionResultSchema }),
  /** S-O38: the streamer has looked at a look from a file or a backup, drawn from exactly this `hash`, and it may be used. */
  "widgetLooks.accept": defineMethod({ params: lookAcceptParamsSchema, result: lookResultSchema }),
  /** O-34 "Try it again now": one that was too slow, or couldn't be drawn. */
  "widgetLooks.tryAgain": defineMethod({ params: lookTargetSchema, result: lookResultSchema }),
  /**
   * What the Studio's preview draws, on an overlay page of its own (LOOK_PREVIEW_OVERLAY) that OBS is never sent; nothing on
   * stream changes. A draft is drawn from its hash, and only while it passes the checks. No items: nothing.
   */
  "widgetLooks.showPreview": defineMethod({ params: lookPreviewParamsSchema, result: z.object({}) }),
  // ---- A look's own file, .showsteward-look (S-O38; look-arriving.ts). ----
  /** Checks a look's file the streamer chose (a path from the file dialog or a drop only) and says what is in it, or why it can't be read. Adds nothing. */
  "widgetLooks.inspectFile": defineMethod({ params: z.object({ path: z.string().min(1).max(4096) }), result: lookFileInspectionSchema }),
  /** "Use it": checks the file again and, when it still has the `hash` that was seen, makes it the place's draft, in place of any there. */
  "widgetLooks.importFile": defineMethod({ params: lookFileImportParamsSchema, result: lookResultSchema }),
  /** What saving this look as a file would hold, whether it can be, and the channel's name if it is typed in it. Null when it has gone. Writes nothing. */
  "widgetLooks.exportCheck": defineMethod({ params: lookTargetSchema, result: leavingLookSchema.nullable() }),
  /** Writes the look's file, as it was last saved. The window process names the path; pages are not offered it. */
  "widgetLooks.export": defineMethod({ params: lookExportParamsSchema, result: lookExportResultSchema }),
};

export const widgetLooksTopics = {
  /** Every look after any change, with its place, the widgets drawn with it and why one isn't showing, and the theme in use; the current state arrives first on subscribe. */
  "widgetLooks.state": defineTopic({ payload: lookStateSchema }),
  /** What the preview shows and how each look is doing there: drawn or not, how quickly, and what its box cuts off. */
  "widgetLooks.preview": defineTopic({ payload: lookPreviewStateSchema }),
};
