/**
 * Electron, as far as the app's own window code uses it (apps/desktop/src/bridge): that code is the real one in a @screen
 * scenario, and only what is under it is made up. vitest.config.ts puts this in the place of "electron".
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { EventEmitter } from "node:events";
import path from "node:path";
import { allContents, appEvents, Contents, online, Window } from "./electron-web.js";
export { session, View, WebContentsView } from "./electron-web.js";

type Handler = (event: unknown, ...args: unknown[]) => unknown;
const handlers = new Map<string, Handler>();
class IpcMain extends EventEmitter {
  handle(channel: string, handler: Handler): void {
    if (handlers.has(channel)) throw new Error(`${channel} is answered twice`);
    handlers.set(channel, handler);
  }
  removeHandler(channel: string): void {
    handlers.delete(channel);
  }
}
export const ipcMain = new IpcMain();
/** What a page has asked for, inside the code that answers it. */
const asking = new AsyncLocalStorage<{ answer?: Promise<unknown> }>();

/** A page of the app's own, in a window of its own. */
export class WebContents extends Contents {
  window = new Window(this);
  constructor(
    url: string,
    private readonly give: (channel: string, args: unknown[]) => void,
  ) {
    super(url);
  }
  send(channel: string, ...args: unknown[]): void {
    // A copy, as Electron makes one: what was a Buffer here is plain bytes in the page.
    if (!this.isDestroyed()) this.give(channel, structuredClone(args));
  }
  override destroy(): void {
    super.destroy();
    this.window.destroy();
  }
  /** What the page asks, or says when it waits for no answer. */
  ask(channel: string, args: unknown[]): Promise<unknown> {
    const handler = handlers.get(channel);
    if (!handler) return Promise.reject(new Error(`No window code answers ${channel} in a scenario yet: start it in windows.ts`));
    const it: { answer?: Promise<unknown> } = {};
    it.answer = Promise.resolve(asking.run(it, () => computer.answers(() => handler({ sender: this, senderFrame: this.mainFrame }, ...args))));
    return it.answer;
  }
  say(channel: string, args: unknown[]): void {
    ipcMain.emit(channel, { sender: this, senderFrame: this.mainFrame }, ...args);
  }
}

const PLATFORM = Object.getOwnPropertyDescriptor(process, "platform")!;
/** The streamer's computer, outside ShowSteward: what was opened there, and what they pick in a file dialog. */
export class Computer {
  readonly opened: string[] = [];
  /** The files whose folder opened, with the file picked in it. */
  readonly shown: string[] = [];
  /** The dialog that is open, and waits for what they pick. */
  private waiting: ((picked: string[]) => void) | null = null;
  /** What the page that opened it had asked for. */
  private asked: { answer?: Promise<unknown> } | undefined;
  /** Where the last dialog opened: the folder or file it suggests, if it does. */
  offered: string | null = null;
  /** Each dialog that opened, by its title. */
  readonly dialogs: string[] = [];
  /** A window that speaks to its page by itself, with no bridge ("ShowSteward is already running"): whoever has it says what is in it. */
  makesWindow: ((made: BrowserWindow) => Promise<void>) | null = null;
  /** Opens one: the scenario's browser draws it (windows.ts). */
  outOfSight: ((url: string, size: { width: number; height: number }) => Promise<OutOfSight>) | null = null;
  /** The version of ShowSteward on it. */
  version = "0.0.0-test";
  isMac = false;
  /** What starts with it: Windows' own list, or a Mac's. */
  loginItems: { name: string; path: string; args: string[]; enabled: boolean }[] = [];
  constructor(readonly home: string) {}
  /** On a Mac, the window code finds itself on one as long as it is asked something: the rest of the test never does. */
  answers<T>(work: () => T): T {
    if (!this.isMac) return work();
    const { platform } = process;
    Object.defineProperty(process, "platform", { ...PLATFORM, value: "darwin" });
    try {
      return work();
    } finally {
      Object.defineProperty(process, "platform", { ...PLATFORM, value: platform });
    }
  }
  ask(title: string, offered: string | null = null): Promise<string[]> {
    this.dialogs.push(title);
    this.offered = offered;
    this.asked = asking.getStore();
    return new Promise((resolve) => (this.waiting = resolve));
  }
  get isAsking(): boolean {
    return this.waiting !== null;
  }
  /** They pick these; none closes the dialog. Done once the page has its answer: a file may be read first, however long that takes. */
  choose(...files: string[]): Promise<unknown> {
    if (!this.waiting) throw new Error("No dialog to choose a file in is open");
    this.waiting(files);
    this.waiting = null;
    // What went wrong is for the page to say.
    return Promise.resolve(this.asked?.answer).catch(() => undefined);
  }
}
/** A window that is never shown, with a page in it that its picture is taken of. */
export interface OutOfSight {
  run(code: string): Promise<unknown>;
  css(text: string): Promise<unknown>;
  picture(): Promise<Buffer>;
  close(): Promise<void>;
}
let computer = new Computer("");
/** A scenario's own computer, with no window code on it yet: one file's scenarios run after each other. */
export function useComputer(next: Computer): void {
  handlers.clear();
  ipcMain.removeAllListeners();
  computer = next;
}

export const app = Object.assign(appEvents, {
  whenReady: () => Promise.resolve(),
  isPackaged: false,
  getPath: (name: string): string => (name === "home" ? computer.home : path.join(computer.home, name.charAt(0).toUpperCase() + name.slice(1))),
  getVersion: () => computer.version,
  getLoginItemSettings: () => ({ openAtLogin: computer.isMac && computer.loginItems.length > 0, launchItems: computer.loginItems }),
  setLoginItemSettings: ({
    openAtLogin,
    name = "ShowSteward",
    path: file = process.execPath,
    args = [],
  }: {
    openAtLogin: boolean;
    name?: string;
    path?: string;
    args?: string[];
  }) => {
    computer.loginItems = computer.loginItems.filter((one) => one.name !== name);
    if (openAtLogin) computer.loginItems.push({ name, path: file, args, enabled: true });
  },
});
export const net = online;
export const webContents = allContents;
const open = (what: string): Promise<string> => {
  computer.opened.push(what);
  return Promise.resolve("");
};
export const shell = { openExternal: open, openPath: open, showItemInFolder: (file: string) => void (computer.shown.push(file), open(file)) };
interface DialogOptions {
  title?: string;
  defaultPath?: string;
}
const picked = (args: unknown[]): Promise<string[]> => {
  const { title = "", defaultPath = null } = args.at(-1) as DialogOptions;
  return computer.ask(title, defaultPath);
};
export const dialog = {
  showOpenDialog: async (...args: unknown[]) => {
    const filePaths = await picked(args);
    return { canceled: filePaths.length === 0, filePaths };
  },
  showSaveDialog: async (...args: unknown[]) => {
    const [filePath] = await picked(args);
    return { canceled: filePath === undefined, filePath };
  },
};
/** The page of a window that the window code makes by itself. One that nobody ever sees has its picture taken. */
class WindowContents extends WebContents {
  drawn: OutOfSight | null = null;
  private get shown(): OutOfSight {
    if (!this.drawn) throw new Error("Nothing is loaded in this window");
    return this.drawn;
  }
  insertCSS = (text: string): Promise<unknown> => this.shown.css(text);
  /** Runs this in its page, and gives what comes of it. */
  runs = (code: string): Promise<unknown> => this.shown.run(code);
  executeJavaScript = (code: string): Promise<unknown> => this.runs(code);
  async loadURL(url: string): Promise<void> {
    this.mainFrame.url = url;
    if (!computer.makesWindow) throw new Error("Say what is in this window (makesWindow)");
    await computer.makesWindow(this.window as BrowserWindow);
  }
  async capturePage(): Promise<unknown> {
    const picture = await this.shown.picture();
    const image = { isEmpty: () => picture.length === 0, resize: () => image, toJPEG: () => picture };
    return image;
  }
}
/** Who opens the page of a window that the window code makes by itself, and brings one forward (windows.ts). */
interface Shows {
  load(window: BrowserWindow, url: string): Promise<void>;
  forward(window: BrowserWindow): void;
}
let shows: Shows | null = null;
export const showsWindows = (by: Shows): void => void (shows = by);
export class BrowserWindow extends Window {
  static fromWebContents = (contents: unknown): Window | null => (contents instanceof WebContents ? contents.window : null);
  /** What its page is sent. */
  readonly to: { give: (channel: string, args: unknown[]) => void };
  private readonly size: [number, number];
  readonly contents: WindowContents;
  constructor({ width = 1200, height = 820 }: { width?: number; height?: number } = {}) {
    const to: BrowserWindow["to"] = { give: () => undefined };
    const contents = new WindowContents("", (channel, args) => to.give(channel, args));
    super(contents);
    contents.window = this;
    this.to = to;
    this.size = [width, height];
    this.contents = contents;
  }
  getContentSize = (): number[] => this.size;
  async loadURL(url: string): Promise<void> {
    this.webContents.mainFrame.url = url;
    // One of the app's own is shown once it has loaded, though it is made hidden; a file on the disk never is.
    if (url.startsWith("file:")) {
      if (!computer.outOfSight) throw new Error("No window out of sight can be opened in this scenario");
      const [width, height] = this.size;
      this.contents.drawn = await computer.outOfSight(url, { width, height });
      return;
    }
    return shows!.load(this, url);
  }
  show = (): void => shows?.forward(this);
  restore(): void {}
  moveTop(): void {}
  focus(): void {}
  override destroy(): void {
    super.destroy();
    void this.contents.drawn?.close();
  }
  close(): void {
    this.destroy();
  }
}
export const nativeTheme = { shouldUseDarkColors: false };
