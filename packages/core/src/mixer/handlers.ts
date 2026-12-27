/** The `mixer.*` methods (packages/protocol/src/contract/mixer.ts). What can't be done as asked is refused by the mixer itself. */
import type { AppMethodHandlers } from "@showsteward/protocol";
import type { Mixer } from "./types.js";

type MixerMethod = Extract<keyof AppMethodHandlers, `mixer.${string}`>;

export const createMixerHandlers = (mixer: Mixer): Pick<AppMethodHandlers, MixerMethod> => ({
  "mixer.get": () => mixer.state(),
  "mixer.switch": ({ on }) => mixer.switch(on),
  "mixer.restart": () => mixer.restart(),
  "mixer.repair": () => mixer.repair(),
  "mixer.update": (params) => mixer.update(params),
  "mixer.add": (params) => mixer.add(params),
  "mixer.remove": ({ id }) => mixer.remove(id),
  "mixer.restore": (removed) => mixer.restore(removed),
  "mixer.setScene": ({ id, scene, heard }) => mixer.setScene(id, scene, heard),
  "mixer.setSplit": ({ on }) => mixer.setSplit(on),
  "mixer.setHeadphones": ({ device }) => mixer.setHeadphones(device),
  "mixer.choices": () => mixer.choices(),
  "mixer.sample": ({ what }) => mixer.sample(what),
});
