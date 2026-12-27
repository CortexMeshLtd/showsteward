/**
 * What a window follows for its panels, from the start and whether or not a panel that needs it is there, so nothing is
 * lost while a panel is folded, moved, taken off or added: the dashboard (app.tsx) and each extra window (D-61) keep
 * their own. What is being typed is the window's too: the same panel in two windows never shares a half-written message.
 */
import { useCallback, useEffect, useState } from "react";
import type { ChatStateMessage, ObsSourceCheck, ObsWindowState, TwitchAuthState } from "@showsteward/protocol";
import type { ShowStewardBridge } from "../../bridge/api.js";
import { ChatStore } from "../chat/chat-store.js";
import { PollsDrafts } from "../status/polls-drafts.js";
import type { PanelData } from "./panels.js";

export type PanelTopics = Pick<
  PanelData,
  "auth" | "obs" | "obsSources" | "chatState" | "chat" | "polls" | "obsDetails" | "onObsDetails" | "onObsFresh" | "password" | "onPassword"
>;

export function usePanelTopics(bridge: ShowStewardBridge): PanelTopics {
  const [auth, setAuth] = useState<TwitchAuthState | null>(null);
  const [obs, setObs] = useState<ObsWindowState | null>(null);
  const [obsSources, setObsSources] = useState<ObsSourceCheck | null>(null);
  const [chatState, setChatState] = useState<ChatStateMessage | null>(null);
  // One chat store for the window: the Chat panel reads it, and so does compact mode (D-03).
  const [chat] = useState(() => new ChatStore());
  // The same for a poll or prediction being written, which outlives its panel being moved.
  const [polls] = useState(() => new PollsDrafts());
  const [password, setPassword] = useState("");
  const [obsDetails, setObsDetails] = useState({ open: false, reveal: false });
  const changeObsDetails = useCallback((change: { open?: boolean; reveal?: boolean }) => setObsDetails((d) => ({ ...d, ...change })), []);
  useEffect(() => {
    const stops = [
      bridge.subscribe("twitch.auth", setAuth),
      bridge.subscribe("obs.state", setObs),
      bridge.subscribe("obs.sources", setObsSources),
      // Chat is followed from the start, so the lines are there however the Chat panel comes and goes.
      bridge.subscribe("chat.state", setChatState),
      bridge.subscribe("chat.log", (change) => chat.apply(change)),
    ];
    return () => {
      for (const stop of stops) stop();
    };
  }, [bridge, chat]);
  return {
    auth,
    obs,
    obsSources,
    chatState,
    chat,
    polls,
    obsDetails,
    onObsDetails: changeObsDetails,
    onObsFresh: setObs,
    password,
    onPassword: setPassword,
  };
}
