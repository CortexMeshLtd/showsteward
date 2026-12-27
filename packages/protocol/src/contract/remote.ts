/** The app's contract, one subject: Remote control: global hotkeys, deck buttons and the Remote API. Joined in app-contract.ts. */
import { deckFormSchema, deckLayoutSchema, deckSettingsSchema, pairStartResultSchema } from "../deck.js";
import { defineMethod, defineTopic } from "../contract.js";
import { HOTKEY_LIMITS, hotkeyIdSchema, hotkeySetParamsSchema, hotkeysReportSchema, hotkeysStateSchema } from "../hotkeys.js";
import {
  remoteActionCallSchema,
  remoteActionIdSchema,
  remoteActionInputSchema,
  remoteActionResultSchema,
  remoteChoicesSchema,
  remoteStateSchema,
} from "../remote-actions.js";
import {
  remoteAddClientParamsSchema,
  remoteAddClientResultSchema,
  remoteApiStateSchema,
  remoteClientIdSchema,
  remotePairAnswerParamsSchema,
  remoteSetLanParamsSchema,
  remoteUpdateClientParamsSchema,
} from "../remote-api.js";
import { z } from "zod";

const noParams = z.object({});

export const remoteMethods = {
  // ---- Global hotkeys (roadmap 11.2; S-20, S-28; hotkeys.ts). Every change also arrives on `hotkeys.state`. ----
  "hotkeys.get": defineMethod({ params: noParams, result: hotkeysStateSchema }),
  /** S-20 Change or Set (null keys: Clear on a starting row), S-28's rows. Keys that can't be a hotkey are refused with the reason. */
  "hotkeys.set": defineMethod({ params: hotkeySetParamsSchema, result: hotkeysStateSchema }),
  /** S-20 "Add a hotkey for a command, effect or rule": a new row, not set until keys are pressed for it. */
  "hotkeys.add": defineMethod({
    params: z.object({ action: remoteActionIdSchema, input: remoteActionInputSchema }),
    result: z.object({ id: hotkeyIdSchema, state: hotkeysStateSchema }),
  }),
  /** Clear on an added row: the row goes. A starting row is cleared instead. */
  "hotkeys.remove": defineMethod({ params: z.object({ id: hotkeyIdSchema }), result: hotkeysStateSchema }),
  /** S-20 "Reset all": the starting set again; rows added since go. */
  "hotkeys.reset": defineMethod({ params: noParams, result: hotkeysStateSchema }),
  "hotkeys.setMediaKeys": defineMethod({ params: z.object({ on: z.boolean() }), result: hotkeysStateSchema }),
  /** "Press the keys you want" is open (true) or closed: every hotkey is let go meanwhile, so the window hears the keys. At most a minute. */
  "hotkeys.capture": defineMethod({ params: z.object({ on: z.boolean() }), result: z.null() }),
  /** S-20's banner "Try again": the window process registers every hotkey again. */
  "hotkeys.retry": defineMethod({ params: noParams, result: hotkeysStateSchema }),
  /** The window process: which keys the system let it register. Not offered to pages. */
  "hotkeys.report": defineMethod({ params: hotkeysReportSchema, result: z.null() }),
  /** The window process: these keys were pressed; the Core runs every action on them (not window actions). Not offered to pages. */
  "hotkeys.press": defineMethod({ params: z.object({ keys: z.string().max(HOTKEY_LIMITS.keys) }), result: z.null() }),
  // ---- The Remote API (roadmap 11.1; remote-api.ts, remote-actions.ts, docs/v2/12-remote-api.md). ----
  "remote.get": defineMethod({ params: noParams, result: remoteApiStateSchema }),
  /** S-21 "Web deck": the LAN listener on its own port, or off (paired devices are kept). */
  "remote.setLan": defineMethod({ params: remoteSetLanParamsSchema, result: remoteApiStateSchema }),
  /** A new client and its token, shown once. */
  "remote.addClient": defineMethod({ params: remoteAddClientParamsSchema, result: remoteAddClientResultSchema }),
  "remote.updateClient": defineMethod({ params: remoteUpdateClientParamsSchema, result: remoteApiStateSchema }),
  /** S-21 Revoke: the token stops working and the client's open feeds close straight away. */
  "remote.revoke": defineMethod({ params: z.object({ id: remoteClientIdSchema }), result: remoteApiStateSchema }),
  /** What hotkeys and buttons can point at: commands, rules, effects, scenes, mics, counters, playlists. */
  "remote.choices": defineMethod({ params: noParams, result: remoteChoicesSchema }),
  /** Runs one action from the list, as a deck button would. Never fails as a call: a refusal says why. */
  "remote.run": defineMethod({ params: remoteActionCallSchema, result: remoteActionResultSchema }),
  /** S-21: a new pairing code (K-01) for the QR code and "Can't scan?", lasting two minutes and working once. Needs the web deck on. */
  "remote.pairStart": defineMethod({ params: noParams, result: pairStartResultSchema }),
  /** S-21: the code stops working (the page closed, or the web deck was switched off). */
  "remote.pairStop": defineMethod({ params: noParams, result: remoteApiStateSchema }),
  /** S-21 and K-01: Allow (the device is paired and gets its key) or Refuse a device asking to pair. */
  "remote.pairAnswer": defineMethod({ params: remotePairAnswerParamsSchema, result: remoteApiStateSchema }),
  // ---- The web deck's layouts (roadmap 11.5; S-22; deck.ts). Every change also arrives on `deck.state`. ----
  "deck.get": defineMethod({ params: noParams, result: deckSettingsSchema }),
  /** S-22: one form's layout, saved as it changes; paired devices update straight away. */
  "deck.set": defineMethod({ params: z.object({ form: deckFormSchema, layout: deckLayoutSchema }), result: deckSettingsSchema }),
  /** S-22 Reset: the starting set for that form. */
  "deck.reset": defineMethod({ params: z.object({ form: deckFormSchema }), result: deckSettingsSchema }),
  /** S-22's live preview: what the state feed says now, so its buttons light as a deck's do. */
  "deck.live": defineMethod({ params: noParams, result: remoteStateSchema }),
};

export const remoteTopics = {
  /** S-20, S-28 and the window process: hotkeys after every change and report; the current state arrives first on subscribe. */
  "hotkeys.state": defineTopic({ payload: hotkeysStateSchema }),
  /** The Remote API's listeners and clients after every change; the current state arrives first on subscribe. */
  "remote.state": defineTopic({ payload: remoteApiStateSchema }),
  /** S-22, S-27 and S-28: the deck layouts after every change; the current ones arrive first on subscribe. */
  "deck.state": defineTopic({ payload: deckSettingsSchema }),
};
