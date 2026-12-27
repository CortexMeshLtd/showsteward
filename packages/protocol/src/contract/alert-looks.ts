/** The app's contract, one subject: decision 72, the streamer's own HTML for alerts (S-O62 to S-O71). Joined in app-contract.ts. */
import { z } from "zod";
import { alertLookStateSchema } from "../alert-looks.js";
import { defineMethod, defineTopic } from "../contract.js";

/** HTML for alerts is changed like any other, in its theme: `widgetLooks.*` and `overlayThemes.save`. */
export const alertLooksMethods = {
  /** The look each alert and variation has now. The same as `alertLooks.state`. */
  "alertLooks.list": defineMethod({ params: z.object({}), result: alertLookStateSchema }),
  /** S-O71: the news about this alert has been read. */
  "alertLooks.seen": defineMethod({ params: z.object({ id: z.string().min(1).max(64) }), result: z.object({}) }),
};

export const alertLooksTopics = {
  /** The look each alert has in the theme in use, after any change, and the alerts a look couldn't show; the current state arrives first on subscribe. */
  "alertLooks.state": defineTopic({ payload: alertLookStateSchema }),
};
