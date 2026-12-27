/**
 * The MV-18 windows' own session (decision record 64): one persistent partition for every channel's window, apart
 * from ShowSteward's pages and the web player's sites, so the page's device key (kept in IndexedDB, MV-09) stays the
 * same from one start to the next and ShowSteward's windows count as one device. Nothing in it reaches anything but
 * the relay's own origin (guards.ts), gets a permission, a device or a download.
 */
import { session as sessions, type Session } from "electron";
import { mayRequest } from "./guards.js";

export const MODVIEW_PARTITION = "persist:showsteward-modview";

/** The mod view windows' session. window/security.ts leaves their pages to host.ts's rules. */
const ours = new WeakSet<Session>();
export const isModViewSession = (session: Session): boolean => ours.has(session);

export interface PageSessionOptions {
  /** The relay origins of the windows open now: the only ones a request may go to. */
  origins: () => ReadonlySet<string>;
  log(message: string): void;
}

let made: Session | null = null;

/** The session, set up the first time it is asked for. */
export function modViewSession(options: PageSessionOptions): Session {
  if (made) return made;
  const session = sessions.fromPartition(MODVIEW_PARTITION);
  ours.add(session);
  session.webRequest.onBeforeRequest((details, done) => {
    if (mayRequest(details.url, details.resourceType, options.origins())) return done({});
    options.log(`An MV-18 window's page asked for something outside the relay (${details.resourceType}), which was refused`);
    done({ cancel: true });
  });
  session.setPermissionRequestHandler((_contents, _permission, done) => done(false));
  session.setPermissionCheckHandler(() => false);
  session.setDevicePermissionHandler(() => false);
  session.setDisplayMediaRequestHandler(null);
  session.on("will-download", (event) => {
    event.preventDefault();
    options.log("An MV-18 window's page started a download, which was stopped");
  });
  made = session;
  return session;
}
