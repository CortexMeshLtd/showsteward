/**
 * D-35 "Show other channels" (decision record 40), kept across a restart: whether the other channels' messages in a
 * shared chat show in the chat panel and the overlay's chat box. A choice of this PC's, about nobody: never in a
 * set-up file (NEVER_EXPORTED), the same in every profile (SHARED_AREAS), and in a whole backup. Changed only through
 * `chat.setShowOthers`, never written whole by a window.
 */
import { defineArea } from "../settings/index.js";

export interface SharedChatSettings {
  /** On to start with, as before it was kept. */
  showOthers: boolean;
}

export const sharedChatArea = defineArea<SharedChatSettings>({
  name: "shared-chat",
  version: 1,
  defaults: { showOthers: true },
  // Only an explicit false switches them off: anything else is the default.
  parse: (data) => ({ showOthers: !(typeof data === "object" && data !== null && (data as Record<string, unknown>).showOthers === false) }),
});
