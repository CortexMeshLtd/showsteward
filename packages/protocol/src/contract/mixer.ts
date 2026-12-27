/** The app's contract, one subject: decision 81, the mixer (S-64, D-59, K-07). Joined in app-contract.ts. */
import { z } from "zod";
import { defineMethod, defineTopic } from "../contract.js";
import {
  mixerAddParamsSchema,
  mixerAddResultSchema,
  mixerChannelSchema,
  mixerChoicesSchema,
  mixerHeadphonesParamsSchema,
  mixerLevelsSchema,
  mixerOutcomeSchema,
  mixerRemovedSchema,
  mixerSampleParamsSchema,
  mixerSceneParamsSchema,
  mixerSplitParamsSchema,
  mixerStateSchema,
  mixerSwitchParamsSchema,
  mixerTargetSchema,
  mixerUpdateParamsSchema,
} from "../mixer.js";

/** A change to a channel is heard at once and saved. What a channel's kind doesn't have, or one that has gone, fails as bad_request. */
export const mixerMethods = {
  /** The same as the `mixer.state` topic. */
  "mixer.get": defineMethod({ params: z.object({}), result: mixerStateSchema }),
  /** On: starts the engine, puts "ShowSteward Mix" in every scene, then mutes the OBS sources it replaces. Off: the other way round. */
  "mixer.switch": defineMethod({ params: mixerSwitchParamsSchema, result: mixerOutcomeSchema }),
  /** "Start it again" on the banner. */
  "mixer.restart": defineMethod({ params: z.object({}), result: mixerOutcomeSchema }),
  /** "ShowSteward Mix" into the scenes that lack it. */
  "mixer.repair": defineMethod({ params: z.object({}), result: mixerOutcomeSchema }),
  "mixer.update": defineMethod({ params: mixerUpdateParamsSchema, result: mixerChannelSchema }),
  "mixer.add": defineMethod({ params: mixerAddParamsSchema, result: mixerAddResultSchema }),
  /** Never one of the four that are always there. The result is what Undo needs. */
  "mixer.remove": defineMethod({ params: mixerTargetSchema, result: mixerRemovedSchema }),
  "mixer.restore": defineMethod({ params: mixerRemovedSchema, result: mixerAddResultSchema }),
  /** S-64's Scenes: heard in this scene or not. */
  "mixer.setScene": defineMethod({ params: mixerSceneParamsSchema, result: mixerChannelSchema }),
  /** "Split music channel". Off also ends "Exclude music from VODs" (music.excludeFromVods), which needs it. */
  "mixer.setSplit": defineMethod({ params: mixerSplitParamsSchema, result: mixerOutcomeSchema }),
  /** Where the streamer listens, for the mixer and ShowSteward's own music. */
  "mixer.setHeadphones": defineMethod({ params: mixerHeadphonesParamsSchema, result: mixerOutcomeSchema }),
  /** The microphones, capture cards and open programs there are now. Starts the engine for a moment when the mixer is off. */
  "mixer.choices": defineMethod({ params: z.object({}), result: mixerChoicesSchema }),
  /** "Record 5 seconds and listen", "Play again", "Preview mix" and Stop. Answers once it has begun; `mixer.state` says how it goes. */
  "mixer.sample": defineMethod({ params: mixerSampleParamsSchema, result: mixerOutcomeSchema }),
};

export const mixerTopics = {
  "mixer.state": defineTopic({ payload: mixerStateSchema }),
  /** About 12 a second, and only while it is followed. */
  "mixer.levels": defineTopic({ payload: mixerLevelsSchema }),
};
