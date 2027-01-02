/** What a key can be for: the lists the inspector picks a target from, which also say the name each has now. Pure. */
import type { RemoteActionInfo, RemoteChoices } from "@showsteward/protocol";
import type { InspectorChoice } from "./inspector-messages.js";

const named = (list: readonly { id: string; name: string }[]): InspectorChoice[] => list.map((x) => ({ value: x.id, label: x.name }));
export const plain = (list: readonly string[]): InspectorChoice[] => list.map((x) => ({ value: x, label: x }));

/** The list a target is picked from; null for targets that are typed or filled in. */
export function targetChoices(info: RemoteActionInfo, choices: RemoteChoices): InspectorChoice[] | null {
  switch (info.target) {
    case "command":
      return named(choices.commands);
    case "rule":
      return named(choices.rules);
    case "animation":
      return named(choices.animations);
    case "scene":
      return plain(choices.scenes);
    case "input":
      return plain(choices.inputs);
    case "counter":
      return named(choices.counters);
    case "playlist":
      return named(choices.playlists);
    case "wheel":
      return named(choices.wheels);
    case "giveaway":
      return named(choices.giveaways);
    case "game-layout":
      return named(choices.gameLayouts);
    case "mixer-channel":
      return named(choices.mixerChannels);
    case "widget":
      return named(choices.widgets);
    default:
      return null;
  }
}
