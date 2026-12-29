/** The app's contract, one subject: the demo of the layout being edited (decision 90), and its drawing (decision 93). Joined in app-contract.ts. */
import { z } from "zod";
import { defineMethod, defineTopic } from "../contract.js";
import {
  layoutDemoSetOnParamsSchema,
  layoutDemoShowParamsSchema,
  layoutDemoStateSchema,
  layoutDrawingParamsSchema,
  layoutDrawingSchema,
} from "../layout-demo.js";

export const layoutDemoMethods = {
  /** The layout open in the editor. It plays for as long as somebody follows `layoutDemo.state`, which only the editor does. */
  "layoutDemo.show": defineMethod({ params: layoutDemoShowParamsSchema, result: z.null() }),
  /** The editor's "Demo in OBS". */
  "layoutDemo.setOn": defineMethod({ params: layoutDemoSetOnParamsSchema, result: z.null() }),
  /** The layout as the overlay itself would draw it, with a sample in every widget. Asked again when something in it changes. */
  "layoutDemo.drawing": defineMethod({ params: layoutDrawingParamsSchema, result: layoutDrawingSchema }),
};

export const layoutDemoTopics = {
  /** Whether it plays, and if not why. Following it is what keeps the demo going: a window that closes, or crashes, ends it. */
  "layoutDemo.state": defineTopic({ payload: layoutDemoStateSchema }),
};
