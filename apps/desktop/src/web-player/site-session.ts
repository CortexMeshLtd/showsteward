/**
 * A web player site's own session: its cookies and storage stay apart from ShowSteward's and from every
 * other site's, are kept between starts (so the streamer stays signed in), and go when it is cleared.
 * Nothing in it can reach this computer or the local network (gate.ts), get a permission or download.
 */
import { session as sessions, type Session } from "electron";
import { checkRequest, type GuardOptions } from "./guards.js";
import { SITE_PARTITION } from "./leftovers.js";

/** Sessions of web player sites. window/security.ts leaves their pages to panel.ts's rules. */
const ours = new WeakSet<Session>();
export const isWebPlayerSession = (session: Session): boolean => ours.has(session);

const partition = (site: string): string => `persist:${SITE_PARTITION}${site}`;

export interface SiteSessionOptions extends GuardOptions {
  gatePort: number;
  /** A page of the panel (by its web contents' id) was refused, and why. */
  onRefused(contents: number, why: string): void;
  /** The site answered for a page of the panel. */
  onAnswered(contents: number): void;
  log(message: string): void;
}

export async function siteSession(site: string, options: SiteSessionOptions): Promise<Session> {
  const session = sessions.fromPartition(partition(site));
  ours.add(session);
  const test = options.testOrigin ? `;${new URL(options.testOrigin).host}` : "";
  // Everything goes through the gate, this computer's own addresses too ("<-loopback>"), so it can refuse them.
  await session.setProxy({ mode: "fixed_servers", proxyRules: `http://127.0.0.1:${options.gatePort}`, proxyBypassRules: `<-loopback>${test}` });
  await session.closeAllConnections();

  session.webRequest.onBeforeRequest((details, done) => {
    const verdict = checkRequest(details.url, details.resourceType, options);
    if (verdict.do === "allow") return done({});
    if (verdict.do === "upgrade") return done({ redirectURL: verdict.url });
    if (details.resourceType === "mainFrame" && details.webContentsId !== undefined) options.onRefused(details.webContentsId, verdict.why);
    done({ cancel: true });
  });
  session.webRequest.onResponseStarted((details) => {
    if (details.resourceType === "mainFrame" && details.webContentsId !== undefined) options.onAnswered(details.webContentsId);
  });
  session.setPermissionRequestHandler((_contents, _permission, done) => done(false));
  session.setPermissionCheckHandler(() => false);
  session.setDevicePermissionHandler(() => false);
  session.setDisplayMediaRequestHandler(null);
  session.removeAllListeners("will-download");
  session.on("will-download", (event) => {
    event.preventDefault();
    options.log("The web player's site started a download, which was stopped");
  });
  return session;
}

/** Forgets a site: signed out, nothing of it kept. */
export async function clearSite(site: string): Promise<void> {
  const session = sessions.fromPartition(partition(site));
  await session.closeAllConnections();
  await Promise.all([session.clearStorageData(), session.clearCache(), session.clearAuthCache(), session.clearHostResolverCache()]);
  await session.cookies.flushStore();
}
