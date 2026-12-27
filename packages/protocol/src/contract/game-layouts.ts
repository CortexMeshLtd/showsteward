/** The app's contract, one subject: decision 77, layout groups and game layouts (S-O81, S-O80, D-58), and decision 78, a game as a file (S-O82, S-O83). Joined in app-contract.ts. */
import { z } from "zod";
import { defineMethod, defineTopic } from "../contract.js";
import {
  gameExportCheckSchema,
  gameExportParamsSchema,
  gameExportResultSchema,
  gameFileInspectionSchema,
  gameImportParamsSchema,
  gameImportResultSchema,
  gameUndoImportParamsSchema,
  gameUndoImportResultSchema,
} from "../game-file.js";
import {
  gameLayoutAddParamsSchema,
  gameLayoutAddResultSchema,
  gameLayoutRemoveResultSchema,
  gameLayoutRestoreParamsSchema,
  gameLayoutsStateResultSchema,
  gameLayoutsStateSchema,
  gameLayoutTargetSchema,
  gameLayoutUpdateParamsSchema,
  gameLayoutUseParamsSchema,
  gameLayoutUseResultSchema,
  layoutGroupCreateParamsSchema,
  layoutGroupDuplicateParamsSchema,
  layoutGroupMadeResultSchema,
  layoutGroupRemoveResultSchema,
  layoutGroupRenameParamsSchema,
  layoutGroupRenameResultSchema,
  layoutGroupRestoreParamsSchema,
  layoutGroupTargetSchema,
} from "../game-layouts.js";

/**
 * A name that is taken, or a group or game that has gone, fails as bad_request with plain words. Making, renaming
 * and deleting a group that isn't in use changes nothing on stream.
 */
export const gameLayoutsMethods = {
  /** S-O81 "Add": a new group, with one layout that has just Alerts, or as a copy of another. */
  "layoutGroups.create": defineMethod({ params: layoutGroupCreateParamsSchema, result: layoutGroupMadeResultSchema }),
  /** S-O81 "Rename". Default keeps its name. */
  "layoutGroups.rename": defineMethod({ params: layoutGroupRenameParamsSchema, result: layoutGroupRenameResultSchema }),
  /** S-O81 "Duplicate": "Minecraft copy", with all its layouts on the same scenes. */
  "layoutGroups.duplicate": defineMethod({ params: layoutGroupDuplicateParamsSchema, result: layoutGroupMadeResultSchema }),
  /** S-O81 "Delete": never Default. In use, Default's layouts are on stream first. The result is what Undo needs. */
  "layoutGroups.remove": defineMethod({ params: layoutGroupTargetSchema, result: layoutGroupRemoveResultSchema }),
  /** Undo of a delete: its layouts, scenes and sources come back. */
  "layoutGroups.restore": defineMethod({ params: layoutGroupRestoreParamsSchema, result: gameLayoutsStateResultSchema }),
  /** Every group and every game, and which is in use. The same as the `gameLayouts.state` topic. */
  "gameLayouts.get": defineMethod({ params: z.object({}), result: gameLayoutsStateSchema }),
  /** S-O80 "Add a game". */
  "gameLayouts.add": defineMethod({ params: gameLayoutAddParamsSchema, result: gameLayoutAddResultSchema }),
  /** S-O80: a game's name, layouts or theme. For the game in use, new ones are on stream at once. */
  "gameLayouts.update": defineMethod({ params: gameLayoutUpdateParamsSchema, result: gameLayoutUseResultSchema }),
  /** S-O80 "Delete": the game in use goes to Default first. Its layouts and theme stay. */
  "gameLayouts.remove": defineMethod({ params: gameLayoutTargetSchema, result: gameLayoutRemoveResultSchema }),
  /** Undo of a delete. One that was in use is on stream again, unless another has been picked since. */
  "gameLayouts.restore": defineMethod({ params: gameLayoutRestoreParamsSchema, result: gameLayoutsStateResultSchema }),
  /** D-58, a deck button, a hotkey and an assistant: puts a game's layouts and theme on stream at once; null for Default. OBS is asked for nothing. */
  "gameLayouts.use": defineMethod({ params: gameLayoutUseParamsSchema, result: gameLayoutUseResultSchema }),
  /** S-O82, before anything is written: what would go in the file. */
  "gameLayouts.exportCheck": defineMethod({ params: gameLayoutTargetSchema, result: gameExportCheckSchema }),
  /** S-O82 "Export". Window process only: it names the path. One that can't be written is an answer, not a failure. */
  "gameLayouts.export": defineMethod({ params: gameExportParamsSchema, result: gameExportResultSchema }),
  /** S-O83: checks a game file whole and adds nothing. The path is one the streamer chose or dropped. */
  "gameLayouts.inspect": defineMethod({ params: z.object({ path: z.string().min(1).max(4096) }), result: gameFileInspectionSchema }),
  /**
   * S-O83 "Add the game": the game, its layouts as a new group, its theme beside the streamer's own, and what they use; all of
   * it or nothing. Nothing on stream changes until the game is picked. Fails as bad_request, with plain words, for a file
   * changed since it was looked at, a name taken meanwhile or no room.
   */
  "gameLayouts.import": defineMethod({ params: gameImportParamsSchema, result: gameImportResultSchema }),
  /** Undo of an import: takes out what it added, but for what something else uses now. Until ShowSteward is closed. */
  "gameLayouts.undoImport": defineMethod({ params: gameUndoImportParamsSchema, result: gameUndoImportResultSchema }),
};

export const gameLayoutsTopics = {
  /** Every group and every game after any change, of any group's layouts, their names and scenes too; the current state arrives first on subscribe. */
  "gameLayouts.state": defineTopic({ payload: gameLayoutsStateSchema }),
};
