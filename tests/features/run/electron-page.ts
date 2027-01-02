/**
 * What the app's preload (apps/desktop/src/preload.cts) takes from Electron, in a page a scenario opens. The preload is the real
 * one. pages.mjs puts the two together.
 */
type Listener = (event: null, ...args: unknown[]) => void;
type Message = { ask?: number; channel: string; args: unknown[] };
interface Page {
  /** Puts it to the window code (windows.ts). */
  showstewardSays: (message: Message) => Promise<void>;
  showstewardHears: (message: Message) => void;
  showstewardAnswer: (ask: number, answer: unknown, error: string | null) => void;
  /** How much this page has said, so that nothing it said is still on its way when the scenario looks. */
  showstewardSaid: number;
}
const page = globalThis as unknown as Page & Record<string, unknown>;
const listeners = new Map<string, Listener[]>();
const waiting = new Map<number, { resolve: (value: unknown) => void; reject: (err: Error) => void }>();
let asked = 0;
page.showstewardSaid = 0;
const say = (message: Message): void => {
  page.showstewardSaid++;
  void page.showstewardSays(message);
};
page.showstewardHears = ({ channel, args }) => {
  for (const listener of listeners.get(channel) ?? []) listener(null, ...args);
};
page.showstewardAnswer = (ask, answer, error) => {
  const asker = waiting.get(ask);
  waiting.delete(ask);
  if (error === null) asker?.resolve(answer);
  else asker?.reject(new Error(error));
};

export const contextBridge = { exposeInMainWorld: (name: string, api: unknown) => void (page[name] = api) };
export const ipcRenderer = {
  invoke: (channel: string, ...args: unknown[]) =>
    new Promise((resolve, reject) => {
      waiting.set(++asked, { resolve, reject });
      say({ ask: asked, channel, args });
    }),
  send: (channel: string, ...args: unknown[]) => say({ channel, args }),
  on: (channel: string, listener: Listener) => void listeners.set(channel, [...(listeners.get(channel) ?? []), listener]),
};
/** A file dropped by a scenario is named by its whole path. */
export const webUtils = { getPathForFile: (file: { name: string }) => file.name };
