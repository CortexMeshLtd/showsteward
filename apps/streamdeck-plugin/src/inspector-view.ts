/**
 * The property inspector's view of one button, made by the plugin (inspector-messages.ts): which
 * fields to show, the lists to choose from, and the connection's status line. Pure.
 */
import { TARGET_WORDS, type RemoteActionInfo, type RemoteChoices } from "@showsteward/protocol";
import type { ConnectionStatus } from "./connection.js";
import type { InspectorChoice, InspectorLayout, InspectorView } from "./inspector-messages.js";
import { isDialAction } from "./manifest.js";
import { choosesShow } from "./settings.js";

/** The layouts a widget key can be kept to, each with the widgets it has, so the pane lists only the chosen widget's. */
export function layoutChoices(choices: RemoteChoices): InspectorLayout[] {
  return choices.layouts.map((l) => ({ value: l.id, label: l.name, widgets: choices.widgets.filter((w) => w.layouts.includes(l.id)).map((w) => w.id) }));
}

const named = (list: readonly { id: string; name: string }[]): InspectorChoice[] => list.map((x) => ({ value: x.id, label: x.name }));
const plain = (list: readonly string[]): InspectorChoice[] => list.map((x) => ({ value: x, label: x }));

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

export function inspectorView(info: RemoteActionInfo, status: ConnectionStatus, choices: RemoteChoices | null, lastProblem: string | null): InspectorView {
  const how = info.target === "filter" ? "text" : info.target === "poll" ? "poll" : info.target === "prediction" ? "prediction" : "pick";
  return {
    type: "view",
    action: {
      id: info.id,
      label: info.label,
      kind: info.kind,
      target: info.target ? { kind: info.target, words: TARGET_WORDS[info.target], optional: info.targetOptional === true, how } : null,
      value: info.value
        ? {
            label: info.value.label,
            min: info.value.min,
            max: info.value.max,
            default: info.value.default,
            blank: info.value.blank ?? null,
            required: info.kind === "slider",
          }
        : null,
      askFirst: info.askFirst === true && info.holdFirst !== true,
      dial: isDialAction(info),
      shows: choosesShow(info) ? (info.target === "widget" ? "widget" : "overlay") : null,
    },
    connection: { kind: status.kind, message: status.message },
    choices: choices ? targetChoices(info, choices) : null,
    sources: choices && info.target === "filter" ? plain([...new Set([...choices.scenes, ...choices.inputs])]) : null,
    layouts: choices && info.target === "widget" ? layoutChoices(choices) : null,
    lastProblem,
  };
}
