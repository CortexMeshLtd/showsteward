/**
 * Every panel the dashboard can show (D-01, D-27, D-32, D-24-panels and the "Add a panel" menu of D-24): its
 * name, its icon in that menu, and what draws it. The board (dashboard-board.tsx) places them as
 * the layout says; each draws its own header with <PanelGrip /> and <PanelOptions /> (panel-frame.tsx).
 */
import type { ReactElement } from "react";
import type { ChatStateMessage, DashboardPanelId, MusicRouting, ObsSourceCheck, ObsWindowState, TwitchAuthState } from "@showsteward/protocol";
import type { IconName } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import type { ChatStore } from "../chat/chat-store.js";
import { ChatView } from "../chat/chat-view.js";
import { GiveawayPanel } from "../giveaways-panel/giveaway-panel.js";
import type { ChattersFeed } from "../chat/chatters-feed.js";
import { MixerPanel } from "../mixer/mixer-panel.js";
import type { LayoutsData } from "../overlays/overlay-frame.js";
import { RewardRequestsPanel } from "../rewards/reward-requests-panel.js";
import { ActivityPanel } from "../status/activity-panel.js";
import { CountersPanel } from "../status/counters-panel.js";
import { ObsPanel } from "../status/obs-panel.js";
import type { PollsDrafts } from "../status/polls-drafts.js";
import { PollsPanel } from "../status/polls-panel.js";
import { ShowsPanel } from "../shows/shows-panel.js";
import { AdsPanel } from "./ads-panel.js";
import { ChattersPanel } from "./chatters-panel.js";
import { MusicPanel } from "./music-panel.js";
import { StreamInfoPanel } from "./stream-info-panel.js";

/** What the window keeps for its panels (app.tsx), so nothing is lost while a panel is folded or moved. */
export interface PanelData {
  connection: ConnectionState | null;
  /** Test mode (D-21), for the Activity panel's own Test menu. */
  testMode: boolean;
  auth: TwitchAuthState | null;
  obs: ObsWindowState | null;
  obsSources: ObsSourceCheck | null;
  chatState: ChatStateMessage | null;
  chat: ChatStore;
  chatters: ChattersFeed;
  /** The OBS panel's Details (a stream warning's Details opens it). */
  obsDetails: { open: boolean; reveal: boolean };
  onObsDetails: (change: { open?: boolean; reveal?: boolean }) => void;
  onObsFresh: (state: ObsWindowState) => void;
  /** The OBS password being typed. */
  password: string;
  onPassword: (text: string) => void;
  /** The poll and the prediction being written (D-32). */
  polls: PollsDrafts;
  /** The overlay layouts and their sources in OBS (decision record 61), for D-17 and D-30. */
  overlayLayouts: LayoutsData;
  /** "ShowSteward Music" in OBS, for D-17's sources line; null while not known. */
  musicSource: MusicRouting["source"] | null;
}

export interface PanelEntry {
  /** Its name in "Add a panel" and in the panel options' spoken names. */
  title: string;
  icon: IconName;
  render: (data: PanelData) => ReactElement;
}

export const PANELS: Readonly<Record<DashboardPanelId, PanelEntry>> = {
  chat: {
    title: "Chat",
    icon: "chat",
    render: (d) => (
      <ChatView
        store={d.chat}
        connection={d.connection}
        auth={d.auth}
        state={d.chatState}
        obs={d.obs}
        sources={d.obsSources}
        layouts={d.overlayLayouts}
        feed={d.chatters}
      />
    ),
  },
  music: { title: "Music", icon: "music", render: (d) => <MusicPanel connection={d.connection} /> },
  obs: {
    title: "OBS",
    icon: "obs",
    render: (d) => (
      <ObsPanel
        connection={d.connection}
        obs={d.obs}
        detailsOpen={d.obsDetails.open}
        onDetailsOpen={(open) => d.onObsDetails({ open })}
        reveal={d.obsDetails.reveal}
        onRevealed={() => d.onObsDetails({ reveal: false })}
        onFresh={d.onObsFresh}
        password={d.password}
        onPassword={d.onPassword}
        overlayLayouts={d.overlayLayouts}
        musicSource={d.musicSource}
      />
    ),
  },
  // D-19: what happened, with the alerts strip (D-20) at its top and its own Send a test (D-21) and Run now (D-22).
  activity: { title: "Activity", icon: "bell", render: (d) => <ActivityPanel connection={d.connection} testMode={d.testMode} /> },
  counters: { title: "Counters", icon: "hash", render: (d) => <CountersPanel connection={d.connection} /> },
  polls: { title: "Poll and prediction", icon: "list", render: (d) => <PollsPanel connection={d.connection} auth={d.auth} drafts={d.polls} /> },
  rewards: { title: "Reward requests", icon: "award", render: (d) => <RewardRequestsPanel connection={d.connection} /> },
  "running-order": { title: "Running order", icon: "flag", render: (d) => <ShowsPanel connection={d.connection} /> },
  // D-24-panels: the Chatters list (D-10), Advertisements (D-14) and Stream info (D-23), kept in sight.
  chatters: { title: "Chatters", icon: "users", render: (d) => <ChattersPanel connection={d.connection} auth={d.auth} chat={d.chat} feed={d.chatters} /> },
  ads: { title: "Ads", icon: "megaphone", render: (d) => <AdsPanel connection={d.connection} auth={d.auth} /> },
  "stream-info": { title: "Stream info", icon: "edit", render: (d) => <StreamInfoPanel connection={d.connection} auth={d.auth} /> },
  // Decision 68 (D-55 to D-57): run a giveaway, watch who enters, draw and accept the winner.
  giveaway: { title: "Giveaway", icon: "gift", render: (d) => <GiveawayPanel connection={d.connection} chatters={d.chatters} /> },
  // Decision 81 (D-59): the sounds heard in the scene on air, each with its level, volume and mute.
  mixer: { title: "Mixer", icon: "sliders", render: (d) => <MixerPanel connection={d.connection} /> },
};
