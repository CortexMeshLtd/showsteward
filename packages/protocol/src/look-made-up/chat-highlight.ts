/** The made-up messages of the Studio's previews of a chat highlight's look (O-11): never a viewer's own. */
import type { ChatHighlightMessage } from "../chat-highlight.js";
import { PRETEND_TWITCH_BADGES } from "../overlay-widgets.js";
import { always, goesAndComesBack, type LookScenes, type LookStages, type LookSceneTimes } from "./scenes.js";

const message = (name: string, text: string, color: string, over: Partial<ChatHighlightMessage> = {}): ChatHighlightMessage => ({
  ...{ id: `made-up-${name}-${text.length}`, userId: `made-up-${name}`, name, color, badges: [], action: false, fragments: [{ text }] },
  ...over,
});
/** Each in its turn, for "Another message". */
const SAID = [
  message("mossy_owl", "this is the cosiest stream on the whole site", "#8fd16f"),
  message("DeeDeeBricks", "are we doing the nether tonight?", "#ff7eb6"),
  message("Rookwood", "hi, just found the stream", "#6fb7ff"),
  message("alexplays", "that creeper had a plan", "#ffb347"),
];
const said: LookScenes<ChatHighlightMessage> = always(({ presses }: LookSceneTimes) => ({
  ...SAID[presses.length % SAID.length]!,
  id: `made-up-${presses.length}`,
}));

export const CHAT_HIGHLIGHT_STAGES = {
  usual: said,
  mod: always(() =>
    message("PixelWarden", "the plan is in the pinned message", "#5fd38d", {
      badges: ["moderator"],
      badgePictures: [{ badge: "moderator", ...PRETEND_TWITCH_BADGES.moderator }],
    }),
  ),
  long: always(() =>
    message(
      "Rookwood",
      "it's Create with a few extras, and the whole base runs off one very large water wheel that took me three evenings to line up, so if anybody so much as looks at the lever by the door I will be having words with them and with their dog",
      "#6fb7ff",
    ),
  ),
  away: goesAndComesBack(said),
} satisfies LookStages<ChatHighlightMessage>;
