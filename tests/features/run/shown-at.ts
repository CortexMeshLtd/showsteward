import type { World } from "./world.js";

/** Where the chat message I put on stream just now went, when ShowSteward had to find a place for it. */
export const shownAt = new WeakMap<World, string>();
