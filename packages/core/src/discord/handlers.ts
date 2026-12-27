/** Discord as windows see it: the `discord.*` methods. The `discord.state` topic is published by app/core.ts. */
import type { AppMethodHandlers } from "@showsteward/protocol";
import { IpcMethodError } from "../ipc/index.js";
import { DiscordRefusal, type Discord } from "./discord.js";

export type DiscordMethod = Extract<keyof AppMethodHandlers, `discord.${string}`>;

async function refusing<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    if (err instanceof DiscordRefusal) throw new IpcMethodError("bad_request", err.message);
    throw err;
  }
}

export function createDiscordHandlers(discord: Discord): Pick<AppMethodHandlers, DiscordMethod> {
  return {
    "discord.get": () => discord.state(),
    "discord.connect": ({ address }) => discord.connect(address),
    "discord.test": () => discord.test(),
    "discord.disconnect": () => refusing(() => discord.disconnect()),
    "discord.save": (params) => refusing(() => discord.save(params)),
    "discord.preview": ({ post, words }) => discord.preview(post, words),
  };
}
