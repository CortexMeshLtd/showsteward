/** The dashboard's panels, by the names they have there. */
import type { DashboardPanelId } from "../../../packages/protocol/src/index.js";

export const PANELS: Record<string, DashboardPanelId> = {
  Chat: "chat",
  Music: "music",
  OBS: "obs",
  Activity: "activity",
  Counters: "counters",
  "Poll and prediction": "polls",
  "Reward requests": "rewards",
  "Running order": "running-order",
  Chatters: "chatters",
  Ads: "ads",
  "Stream info": "stream-info",
  Giveaway: "giveaway",
  Mixer: "mixer",
};
export function panelCalled(name: string): DashboardPanelId {
  const id = PANELS[name];
  if (!id) throw new Error(`There is no "${name}" panel. There are: ${Object.keys(PANELS).join(" · ")}`);
  return id;
}
