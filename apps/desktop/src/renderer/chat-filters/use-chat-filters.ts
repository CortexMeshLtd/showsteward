/**
 * The chat filters' state for their pages (`chatFilters.state`), and their changes: shown at once,
 * sent one at a time (shell/change-queue.ts), put back with the reason when one fails.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ChatFilterSave, ChatFilterSettings, ChatFiltersState, FamilyPartId, TwitchFeature } from "@showsteward/protocol";
import { useToaster } from "@showsteward/ui";
import { useBridge, useTopic } from "../bridge.js";
import { usePermissionAsk } from "../connections/twitch-shared.js";
import { createChangeQueue, type ChangeQueue } from "../shell/change-queue.js";
import { withChange } from "./chat-filters-format.js";

/** A change worked out from the settings as they are when it is made. Making it twice changes nothing more. */
export type Change = ChatFilterSave | ((settings: ChatFilterSettings) => ChatFilterSave);

export interface ChatFiltersData {
  /** As on screen, with changes on their way. Null until the Core has answered. */
  state: ChatFiltersState | null;
  /** The same, as it is at this moment: for a press that builds on the last one. */
  now: () => ChatFilterSettings | null;
  /** Saves a change. Null when saved; else why not, which has been said already. */
  save: (change: Change) => Promise<string | null>;
  /** The same for a box that says itself why it wasn't saved, and shows it once the Core has it. */
  saveBox: (change: Change) => Promise<string | null>;
  setFamily: (on: boolean) => void;
  retryFamily: (part: FamilyPartId) => void;
  /** Asks Twitch for a permission (X-03); true once it is there. */
  allow: (feature: TwitchFeature) => Promise<boolean>;
  /** The permission dialog, for the page to draw. */
  dialog: ReactNode;
  /** The permissions Twitch has given, as one piece of text: what depends on them is asked for again when it changes. */
  granted: string;
}

export function useChatFilters(): ChatFiltersData {
  const bridge = useBridge();
  const toaster = useToaster();
  const topic = useTopic("chatFilters.state");
  const auth = useTopic("twitch.auth");
  const [allow, dialog] = usePermissionAsk(auth);
  const [state, setState] = useState<ChatFiltersState | null>(null);
  const ref = useRef<ChangeQueue<ChatFiltersState> | null>(null);
  ref.current ??= createChangeQueue<ChatFiltersState>(setState);
  const queue = ref.current;
  useEffect(() => {
    if (topic) queue.follow(topic);
  }, [queue, topic]);
  // Only to say that the page is open: AutoMod's level may have been changed on Twitch, which tells nobody. The answer comes by the topic.
  useEffect(() => {
    bridge.request("chatFilters.get", {}).catch(() => undefined);
  }, [bridge]);

  const actions = useMemo(() => {
    const patch = (change: Change, s: ChatFilterSettings): ChatFilterSave => (typeof change === "function" ? change(s) : change);
    const send = (change: Change) => (s: ChatFiltersState) => bridge.request("chatFilters.save", patch(change, s.settings));
    const told = async (title: string, work: Promise<string | null>): Promise<string | null> => {
      const problem = await work;
      if (problem !== null) toaster.show({ kind: "problem", title, text: problem });
      return problem;
    };
    return {
      now: () => queue.now()?.settings ?? null,
      save: (change: Change) =>
        told(
          "Not saved",
          queue.change((s) => ({ ...s, settings: withChange(s.settings, patch(change, s.settings)) }), send(change)),
        ),
      saveBox: (change: Change) => queue.change((s) => s, send(change)),
      setFamily: (on: boolean) =>
        void told(
          on ? "Family friendly was not switched on" : "Family friendly was not switched off",
          queue.change(
            (s) => ({ ...s, family: { ...s.family, on } }),
            () => bridge.request("chatFilters.setFamily", { on }),
          ),
        ),
      retryFamily: (part: FamilyPartId) =>
        void told(
          "Nothing was changed",
          queue.change(
            (s) => s,
            () => bridge.request("chatFilters.retryFamily", { part }),
          ),
        ),
    };
  }, [bridge, queue, toaster]);

  return { state, ...actions, allow, dialog, granted: auth?.broadcaster.granted.join() ?? "" };
}
