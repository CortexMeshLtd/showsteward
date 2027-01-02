/** What a part brings to a ShowSteward that has just been installed, where its stories are about that. */
import type { World } from "./world.js";

const parts: ((world: World) => void)[] = [];
export const alsoInstalled = (part: (world: World) => void): void => void parts.push(part);
export const install = (world: World): void => parts.forEach((part) => part(world));
