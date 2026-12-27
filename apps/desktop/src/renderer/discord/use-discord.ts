/**
 * Discord's state for S-47 and its card (`discord.state`), and its switches and ping: shown at once, sent
 * one at a time (shell/change-queue.ts), put back with the reason when one is refused.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { DiscordMessage, DiscordPost, DiscordSaveParams, DiscordState } from "@showsteward/protocol";
import { useToaster } from "@showsteward/ui";
import { useBridge, useTopic } from "../bridge.js";
import { createChangeQueue, type ChangeQueue } from "../shell/change-queue.js";

export interface DiscordData {
  /** As on screen, with changes on their way. Null until the Core has answered. */
  state: DiscordState | null;
  /** Saves a switch or the ping. Null when saved; else why not, which has been said already. */
  save: (change: DiscordSaveParams) => Promise<string | null>;
}

/** What a change looks like before the Core has it. */
function withChange(state: DiscordState, change: DiscordSaveParams): DiscordState {
  const { post, ping } = change;
  return {
    ...state,
    posts: post
      ? { ...state.posts, [post.post]: { on: post.on ?? state.posts[post.post].on, words: post.words ?? state.posts[post.post].words } }
      : state.posts,
    ping: ping ?? state.ping,
  };
}

export function useDiscord(): DiscordData {
  const bridge = useBridge();
  const toaster = useToaster();
  const topic = useTopic("discord.state");
  const [state, setState] = useState<DiscordState | null>(null);
  const ref = useRef<ChangeQueue<DiscordState> | null>(null);
  ref.current ??= createChangeQueue<DiscordState>(setState);
  const queue = ref.current;
  useEffect(() => {
    if (topic) queue.follow(topic);
  }, [queue, topic]);
  const save = useMemo(
    () => async (change: DiscordSaveParams) => {
      const problem = await queue.change(
        (s) => withChange(s, change),
        () => bridge.request("discord.save", change),
      );
      if (problem !== null) toaster.show({ kind: "problem", title: "Not saved", text: problem });
      return problem;
    },
    [bridge, queue, toaster],
  );
  return { state, save };
}

/**
 * A post as Discord will show it, made by the Core from the words given (the saved ones when left out).
 * `key`: anything else the post depends on, so it is asked for again when that changes.
 */
export function useDiscordPreview(post: DiscordPost, words: string | undefined, key: string, offline: boolean): DiscordMessage | null {
  const bridge = useBridge();
  const [message, setMessage] = useState<DiscordMessage | null>(null);
  useEffect(() => {
    if (offline) return;
    let live = true;
    // Typing in the dialog: one request once the typing stops, not one for each key.
    const timer = setTimeout(
      () => {
        bridge.request("discord.preview", words === undefined ? { post } : { post, words }).then(
          (answer) => {
            if (live) setMessage(answer);
          },
          () => undefined,
        );
      },
      words === undefined ? 0 : 250,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [bridge, post, words, key, offline]);
  return message;
}
