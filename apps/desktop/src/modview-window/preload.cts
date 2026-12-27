/**
 * The preload of an MV-18 window's page (decision record 64): the relay's mod view page for one channel, a page from
 * the internet. Runs sandboxed with context isolation, so it can load only `electron` and must be CommonJS (hence
 * .cts). It gives the page exactly one object, and nothing of Electron itself:
 *
 *   window.showstewardModView = {
 *     session(device): Promise<MvSession>   this ShowSteward's session at the relay, for the page's own device key
 *     call(params: ModViewWindowCallParams): Promise<ModViewWindowCallResult>   its Twitch work, in this window's channel
 *   }
 *
 * The window process answers only this window's top frame on the relay's origin, for its own channel (host.ts).
 */
// A sandboxed preload is CommonJS and may load only "electron"; this is how TypeScript writes that require.
// eslint-disable-next-line @typescript-eslint/no-require-imports
import electron = require("electron");
import type { BridgeResponse } from "../bridge/api.js";
import type { MODVIEW_WINDOW_CHANNELS } from "../bridge/modview-windows-api.js";
import type { ModViewWindowCallParams, ModViewWindowCallResult, MvSession } from "@showsteward/protocol";

const { contextBridge, ipcRenderer } = electron;

// Same values as MODVIEW_WINDOW_CHANNELS in bridge/modview-windows-api.ts; a sandboxed preload cannot import it.
const CH = {
  session: "showsteward:modview-session",
  call: "showsteward:modview-call",
} as const satisfies Record<string, (typeof MODVIEW_WINDOW_CHANNELS)[keyof typeof MODVIEW_WINDOW_CHANNELS]>;

/** A refusal reaches the page as an Error with the window process's words; nothing else of the answer. */
async function answer<T>(asked: Promise<unknown>): Promise<T> {
  const response = (await asked) as BridgeResponse;
  if (response.ok) return response.result as T;
  throw new Error(response.error.message);
}

const showstewardModView = {
  session: (device: { publicKey: string }): Promise<MvSession> =>
    answer<MvSession>(ipcRenderer.invoke(CH.session, { publicKey: typeof device?.publicKey === "string" ? device.publicKey : "" })),
  call: (params: ModViewWindowCallParams): Promise<ModViewWindowCallResult> => answer<ModViewWindowCallResult>(ipcRenderer.invoke(CH.call, params)),
};

contextBridge.exposeInMainWorld("showstewardModView", showstewardModView);
