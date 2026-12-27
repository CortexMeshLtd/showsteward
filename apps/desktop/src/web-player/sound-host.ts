/**
 * The hidden page that takes the panel's sound and sends it to the music pages (renderer/web-player-sound.ts).
 * It is a page of ShowSteward's own in a session of its own, kept only while a site is open. What it may
 * take is decided here, not by it: the panel's sound, never the computer's and never a picture.
 */
import { session as sessions, WebContentsView, type Session, type WebContents } from "electron";
import type { WebSoundLinks } from "@showsteward/protocol";
import { APP_ORIGIN, type AppFileRoots } from "../window/policy.js";
import { pageOf } from "../window/page-of.js";
import { serveAppFiles } from "../window/security.js";
import { SOUND_PAGE_GLOBAL, type SoundEvent } from "./sound-protocol.js";

const PAGE = `${APP_ORIGIN}/web-player-sound.html`;
/** Between tries to take the sound again after it was lost. */
const AGAIN_MS = 1_000;

export interface SoundHostOptions {
  roots: AppFileRoots;
  /** An offer for one of the links, or null when that connection failed. */
  onOffer(id: string, key: string, sdp: string | null): void;
  /** Whether the panel's sound is being taken now. While it is not, the panel must not be heard by itself. */
  onTaking(taking: boolean): void;
  log(message: string, error?: unknown): void;
}

export interface SoundHost {
  /** Takes this panel's sound. Resolves once it does, so the site can be loaded after. */
  take(panel: WebContents): Promise<void>;
  links(links: WebSoundLinks["links"]): void;
  stop(): void;
}

let made: Session | null = null;
let current: WebContents | null = null;

/** The sound page's session: nothing kept, no permission but taking the panel's sound. */
function soundSession(roots: AppFileRoots): Session {
  if (made) return made;
  const session = sessions.fromPartition("web-player-sound");
  serveAppFiles(session, roots);
  const ours = (origin: string): boolean => origin === APP_ORIGIN || origin.startsWith(`${APP_ORIGIN}/`);
  session.setPermissionRequestHandler((_contents, permission, done, details) => done(permission === "display-capture" && ours(details.requestingUrl)));
  session.setPermissionCheckHandler((_contents, _permission, origin) => ours(origin));
  session.setDevicePermissionHandler(() => false);
  session.on("will-download", (event) => event.preventDefault());
  session.webRequest.onBeforeRequest((details, done) => done({ cancel: !details.url.startsWith(`${APP_ORIGIN}/`) }));
  session.setDisplayMediaRequestHandler((request, done) => {
    const frame = current && !current.isDestroyed() ? current.mainFrame : null;
    if (!frame || request.videoRequested || !ours(request.securityOrigin)) return done({});
    done({ audio: frame });
  });
  made = session;
  return session;
}

export function createSoundHost(options: SoundHostOptions): SoundHost {
  let view: WebContentsView | null = null;
  let ready: Promise<void> | null = null;
  let wanted: WebSoundLinks["links"] = [];
  let panel: WebContents | null = null;
  let stopped = false;
  let retry: ReturnType<typeof setTimeout> | undefined;

  const call = <T>(code: string): Promise<T> => {
    const contents = pageOf(view);
    if (!contents) return Promise.reject(new Error("the sound page is gone"));
    return contents.executeJavaScript(`${SOUND_PAGE_GLOBAL}.${code}`, true) as Promise<T>;
  };
  const sendLinks = (): void => {
    if (!ready) return;
    void ready.then(() => call(`links(${JSON.stringify(wanted)})`)).catch(() => undefined);
  };

  async function listen(mine: WebContentsView): Promise<void> {
    while (!stopped && view === mine) {
      const event = await call<SoundEvent>("next()");
      if (event.type === "offer") options.onOffer(event.id, event.key, event.sdp);
      else void capture();
    }
  }

  function page(): Promise<void> {
    if (ready) return ready;
    const mine = new WebContentsView({
      webPreferences: {
        session: soundSession(options.roots),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        webviewTag: false,
        backgroundThrottling: false,
      },
    });
    view = mine;
    const again = (): void => {
      if (stopped || view !== mine) return;
      options.log("The web player's sound page stopped; making it again");
      options.onTaking(false);
      view = null;
      ready = null;
      mine.webContents.close();
      retry = setTimeout(() => void capture(), AGAIN_MS);
    };
    mine.webContents.once("render-process-gone", again);
    // A page that never loaded is made again too: its promise would refuse every later try (REL-23).
    ready = mine.webContents.loadURL(PAGE).then(
      () => void listen(mine).catch(again),
      (error: unknown) => {
        again();
        throw error;
      },
    );
    return ready;
  }

  async function capture(): Promise<void> {
    clearTimeout(retry);
    if (stopped || !panel || panel.isDestroyed()) return;
    options.onTaking(false);
    const asked = panel;
    current = asked;
    let why: string;
    try {
      await page();
      why = await call<string>("capture()");
    } catch (error) {
      why = String(error);
    }
    if (stopped || panel !== asked) return;
    if (why !== "") {
      options.log(`The web player's sound could not be taken: ${why}`);
      clearTimeout(retry);
      retry = setTimeout(() => void capture(), AGAIN_MS);
      return;
    }
    options.onTaking(true);
    sendLinks();
  }

  return {
    take(contents) {
      panel = contents;
      return capture();
    },
    links(list) {
      wanted = list;
      sendLinks();
    },
    stop() {
      stopped = true;
      clearTimeout(retry);
      if (panel === current) current = null;
      panel = null;
      const gone = view;
      view = null;
      ready = null;
      pageOf(gone)?.close();
    },
  };
}
