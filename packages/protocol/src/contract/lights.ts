/** The app's contract, one subject: S-53, S-54: Philips Hue lights and Home Assistant. Joined in app-contract.ts. */
import { defineMethod, defineTopic } from "../contract.js";
import {
  haActionsSchema,
  haCheckParamsSchema,
  haCheckResultSchema,
  haDisconnectResultSchema,
  haMoveParamsSchema,
  haMoveResultSchema,
  haSignInParamsSchema,
  haSignInResultSchema,
  haStateSchema,
  haTrustParamsSchema,
  haTryParamsSchema,
  hueFindParamsSchema,
  huePairParamsSchema,
  hueStateSchema,
  hueTryParamsSchema,
  lightsResultSchema,
} from "../lights.js";
import { z } from "zod";

const noParams = z.object({});

export const lightsMethods = {
  // ---- Home Assistant, signing in (S-54; decision record 63; research 19). Every change also arrives on `homeAssistant.state`. ----
  /**
   * Starts signing in on Home Assistant's own page: gives the page's address for the browser. Only the window process
   * asks (it opens the browser); windows never see the address. The answer comes back on `homeAssistant.state`.
   */
  "homeAssistant.signIn": defineMethod({ params: haSignInParamsSchema, result: haSignInResultSchema }),
  /** Stops waiting for the browser. */
  "homeAssistant.cancelSignIn": defineMethod({ params: noParams, result: haStateSchema }),
  /** "Change the address": checks a new address, which is then signed in to again; the address in use is tried again. */
  "homeAssistant.moveTo": defineMethod({ params: haMoveParamsSchema, result: haMoveResultSchema }),
  /**
   * "Trust this certificate" (S-54): a Home Assistant at home whose certificate this PC doesn't trust (a self-signed
   * one). Trusted only when the certificate answering now has the fingerprint the streamer was shown; kept with the
   * address once signed in there, and refused if it ever changes. Here, as appMethodsA is the shortest (lesson 203).
   */
  "homeAssistant.trust": defineMethod({ params: haTrustParamsSchema, result: haCheckResultSchema }),
  // ---- Added in later milestones: music.* methods go here. ----
  // ---- Philips Hue lights (S-53; decision record 63; lights.ts). Every change also arrives on `hue.state`. ----
  "hue.get": defineMethod({ params: noParams, result: hueStateSchema }),
  /** Looks for bridges: on the home network, then Signify's finder (at most once in 15 minutes); or checks a typed address. */
  "hue.find": defineMethod({ params: hueFindParamsSchema, result: hueStateSchema }),
  /** "I'm 18 or over", ticked once. */
  "hue.adult": defineMethod({ params: noParams, result: hueStateSchema }),
  /** Waits 30 seconds for the button of one of these bridges; answers at once, and the outcome arrives on `hue.state`. */
  "hue.pair": defineMethod({ params: huePairParamsSchema, result: hueStateSchema }),
  "hue.cancelPair": defineMethod({ params: noParams, result: hueStateSchema }),
  /** Forgets the bridge and its key. */
  "hue.disconnect": defineMethod({ params: noParams, result: hueStateSchema }),
  /** Checks the bridge and reads its rooms, zones, lights and scenes again. */
  "hue.refresh": defineMethod({ params: noParams, result: hueStateSchema }),
  /** The note about light effects was read. */
  "hue.noteSeen": defineMethod({ params: noParams, result: hueStateSchema }),
  /** "Flash it": the room or light breathes once. */
  "hue.try": defineMethod({ params: hueTryParamsSchema, result: lightsResultSchema }),
  // ---- Home Assistant (S-54; decision record 63; lights.ts). Every change also arrives on `homeAssistant.state`. ----
  "homeAssistant.get": defineMethod({ params: noParams, result: haStateSchema }),
  /** Looks for Home Assistant on the home network. */
  "homeAssistant.find": defineMethod({ params: noParams, result: haStateSchema }),
  /** Checks that a Home Assistant answers at this address, before signing in to it. */
  "homeAssistant.check": defineMethod({ params: haCheckParamsSchema, result: haCheckResultSchema }),
  /** Forgets the sign-in, after asking Home Assistant to end it. */
  "homeAssistant.disconnect": defineMethod({ params: noParams, result: haDisconnectResultSchema }),
  "homeAssistant.refresh": defineMethod({ params: noParams, result: haStateSchema }),
  /** "Flash it": the light flashes once. */
  "homeAssistant.try": defineMethod({ params: haTryParamsSchema, result: lightsResultSchema }),
  /** Every action Home Assistant offers, with the details each takes, and the entities they can target (S-17-ha, Any action). */
  "homeAssistant.actions": defineMethod({ params: noParams, result: haActionsSchema }),
};

export const lightsTopics = {
  // ---- Added in later milestones: music.*, events.* topics go here. ----
  /** S-53: the bridge (never its key), finding and pairing, and its lists; the current state arrives first on subscribe. */
  "hue.state": defineTopic({ payload: hueStateSchema }),
  /** S-54: the address, the token's last four letters, and the lists; the current state arrives first on subscribe. */
  "homeAssistant.state": defineTopic({ payload: haStateSchema }),
};
