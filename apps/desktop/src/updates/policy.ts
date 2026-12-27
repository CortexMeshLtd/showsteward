/**
 * Whether this copy can update itself, from where, and on which channel. Pure, so it is tested
 * alone. The feed is set once, at build time (UPDATE_FEED_URL in electron-builder.config.mjs,
 * which writes resources/app-update.yml); SHOWSTEWARD_UPDATE_URL overrides it when run from source
 * (development and tests), and never in a packaged copy.
 */
import type { UpdateChannel, UpdatesOffReason } from "../bridge/api.js";

/**
 * url null: the feed built into this copy (resources/app-update.yml). installs false: this copy can't tell whether an
 * update is genuine, so it only says when a newer version is out.
 */
export type FeedDecision = { enabled: true; url: string | null; installs: boolean } | { enabled: false; reason: UpdatesOffReason };

export interface FeedFacts {
  /** SHOWSTEWARD_UPDATE_URL, if set. */
  overrideUrl: string | undefined;
  /** The build has a feed: resources/app-update.yml exists. */
  builtInFeed: boolean;
  /** Windows: that file names the publisher an update must be signed by (namesPublisher). Only a signed build's does. */
  publisherNamed: boolean;
  /** An installed (or unpacked) build, not a run from source. */
  packaged: boolean;
  platform: NodeJS.Platform;
  /** Mac only: the app carries a Developer ID signature (see isDeveloperIdSigned). */
  macSigned: boolean;
}

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);

/**
 * A feed address may not carry a secret: no user name, password or query string. https only,
 * except plain http to this computer (tests serve a feed from a temp folder).
 */
export function isUsableFeedUrl(text: string): boolean {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return false;
  }
  if (url.username || url.password || url.search || url.hash) return false;
  return url.protocol === "https:" || (url.protocol === "http:" && LOOPBACK.has(url.hostname));
}

export function decideFeed(facts: FeedFacts): FeedDecision {
  const off = (reason: UpdatesOffReason): FeedDecision => ({ enabled: false, reason });
  // Squirrel.Mac refuses to install into an app without a Developer ID signature, so checking
  // and downloading would only lead to a failed install. Say so instead.
  if (facts.platform === "darwin" && facts.packaged && !facts.macSigned) return off("unsigned-mac");
  if (facts.packaged) {
    // A Mac installs only what the same developer signed. On Windows that is the updater's check, which it leaves out
    // when no publisher is named: then whatever the feed holds would be run.
    return facts.builtInFeed ? { enabled: true, url: null, installs: facts.platform === "darwin" || facts.publisherNamed } : off("no-feed");
  }
  const override = facts.overrideUrl?.trim();
  if (!override) return off("development");
  return isUsableFeedUrl(override) ? { enabled: true, url: override.endsWith("/") ? override : `${override}/`, installs: true } : off("bad-feed");
}

/** Whether resources/app-update.yml names a publisher: "publisherName: X", or a list with one in it. */
export function namesPublisher(appUpdateYml: string): boolean {
  return /^publisherName:[ \t]*(?:[^\s[\]{}#'"~].*|(?:\r?\n[ \t]*-[ \t]+[^\s'"].*))$/m.test(appUpdateYml);
}

/**
 * The updater's channel for a ShowSteward channel. electron-builder names the stable update
 * files latest*.yml and the beta ones beta*.yml; every build writes both (generateUpdatesFilesForAllChannels),
 * so beta also receives stable releases.
 */
export function updaterChannel(channel: UpdateChannel): { channel: "latest" | "beta"; allowPrerelease: boolean } {
  return channel === "beta" ? { channel: "beta", allowPrerelease: true } : { channel: "latest", allowPrerelease: false };
}

/** From `codesign -dv --verbose=2 <app>` (it writes to stderr): signed with a Developer ID, not ad hoc or unsigned. */
export function isDeveloperIdSigned(codesignOutput: string): boolean {
  return /^Authority=Developer ID Application: /m.test(codesignOutput);
}
