/**
 * The real relay on this computer: the Worker's own source, bundled as wrangler bundles it, with
 * wrangler.jsonc's own settings, run by Cloudflare's runtime (workerd). Nothing leaves this computer.
 * Used by the relay's tests, and by the plan suite through tests/plan/support/relay.ts.
 */
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { convertV4MiniflareOptions, Log, LogLevel, Miniflare } from "miniflare";

export { startTwitchStandIn, TWITCH_ISSUER, type IdTokenOptions, type StandInCall, type StandInUser, type TwitchStandIn } from "./twitch-stand-in.js";

export { startTwitchVoucher, type TwitchVoucher } from "./twitch-voucher.js";

export interface LocalRelayOptions {
  /** DONATIONS in wrangler.jsonc. Left out: "on", whatever is there, so everything can be tried. */
  donations?: string;
  /** A free one is found when left out. Give the same one to start a stopped relay again. */
  port?: number;
  /**
   * Holds the relay's clock at this moment: its minutes, its days, how old a sign-in is and how fast a connection may
   * send. Only `pass` moves it, for one object. Left out: the real clock.
   */
  now?: number;
  /** Where to keep what is held, so it is still there after `stop` and a new start. Left out: forgotten on `stop`. */
  dataDir?: string;
  /** The stand-in for Tiltify. Left out: not set up, as before the owner has put the secrets in. */
  tiltify?: { url: string; clientId: string; clientSecret: string };
  /**
   * The stand-in for Twitch (id.twitch.tv, and api.twitch.tv for the mod view's page), and the client ID tokens must be
   * from: `startTwitchStandIn` gives both. Left out: list pages of sounds and the mod view can't be claimed or signed in to, and no install can be made.
   * `startTwitchVoucher` is enough for an install.
   */
  twitch?: { url: string; clientId: string };
  /** The stand-in for Streamlabs. Left out: not set up. */
  streamlabs?: { url: string; clientId: string; clientSecret: string };
  /** Stand-ins for Patreon's and Fourthwall's sign-ins (decision record 65). Left out: not set up. */
  patreon?: { url: string; clientId: string; clientSecret: string };
  fourthwall?: { url: string; clientId: string; clientSecret: string };
  /** FOURTHWALL_WEBHOOK_KEY: the app-wide key Fourthwall may sign with. Left out: only a webhook's own key is tried. */
  fourthwallWebhookKey?: string;
  /** The public half (SPKI, base64) of the key a test signs as Throne with. Left out: Throne's own, which only Throne can sign with. */
  throneKey?: string;
}

/** What is stored for one channel's list page of sounds (../testing.ts). */
export interface SoundsLook {
  kept: {
    page?: {
      keyHash: string;
      channelId: string;
      provenAt: number;
      list: {
        channel: string;
        title: string;
        picture?: string | null;
        on: boolean;
        sounds: { name: string; video: boolean; waitSeconds: number }[];
        at: number;
      };
      storedAt: number;
    };
    /** The day's counts (../budget.ts). */
    today?: { day: number; counts: Record<string, number> };
  };
  /** When its alarm is set for, by this computer's clock. */
  alarm: number | null;
  /** How often the list was asked for since the object woke. */
  reads: number;
}

/** What one mod view object stores (../testing.ts): its keys, every table whole (hashes as hex), its alarm. */
export interface ModLook {
  kept: Record<string, unknown>;
  tables: Record<string, Record<string, unknown>[]>;
  /** When its alarm is set for, by this computer's clock. */
  alarm: number | null;
  /** A channel's open connections: the streamer's ShowSteward and mods' pages. */
  apps?: number;
  pages?: number;
}

/** What is stored for one install (../testing.ts). */
export interface Look {
  /** Changes when the object has been put to sleep and woken. */
  born: string;
  /** The install's record: empty when there is none. */
  kept: {
    install?: {
      id: string;
      owner: string;
      writeHash: string;
      readHash: string;
      collectedAt: number;
      missed: number;
      publicKey: string;
      sender: string | null;
      turnedAway: { count: number; at: number } | null;
      /** Not Ko-fi's. */
      service?: "patreon" | "fourthwall" | "throne" | "bmac";
      /** Patreon and Fourthwall installs only. */
      webhookKey?: string;
      today?: { day: number; upTo: number };
      changes?: { day: number; counts: Record<string, number> };
    };
  };
  tables: string[];
  held: { seq: number; received_at: number; sender: string; mark: string | null; sealed: string }[];
  /** When its alarm is set for, by this computer's clock. */
  alarm: number | null;
  sockets: number;
}

/** What is stored for one Twitch account's installs (../testing.ts). */
export interface AccountLook {
  kept: { made?: { id: string; service: string }[]; today?: { day: number; counts: Record<string, number> } };
  /** When its alarm is set for, by this computer's clock. */
  alarm: number | null;
  /** How often an install asked it for more messages since the object woke. */
  asks: number;
}

export interface LocalRelay {
  /** "http://127.0.0.1:<port>", in place of RELAY_URL. */
  url: string;
  port: number;
  look(install: string): Promise<Look>;
  /** Moves the install's clock on. Its alarm goes off by itself if its time has come. */
  pass(install: string, ms: number): Promise<void>;
  /** One Twitch account's installs, by user id. */
  accountLook(userId: string): Promise<AccountLook>;
  accountPass(userId: string, ms: number): Promise<void>;
  /** As if its installs had stored this many messages more today. */
  accountSpend(userId: string, messages: number): Promise<void>;
  soundsLook(channel: string): Promise<SoundsLook>;
  /** Moves the list page's clock on. Its alarm goes off by itself if its time has come. */
  soundsPass(channel: string, ms: number): Promise<void>;
  /** One channel's mod view (ModChannel). */
  modChannelLook(channel: string): Promise<ModLook>;
  /** Moves the channel's clock on. Its alarm goes off by itself if its time has come. */
  modChannelPass(channel: string, ms: number): Promise<void>;
  /** One mod (ModPerson), by user id. */
  modPersonLook(userId: string): Promise<ModLook>;
  modPersonPass(userId: string, ms: number): Promise<void>;
  /** Puts the install to sleep, as Cloudflare does after a few quiet seconds. The app's connection stays open. */
  sleep(install: string): Promise<void>;
  stop(): Promise<void>;
}

/** apps/relay, from src/local or dist/local. */
const PACKAGE = path.resolve(fileURLToPath(new URL(".", import.meta.url)), "..", "..");
const NAME = "showsteward-relay";

/** The parts of wrangler and esbuild used here. */
interface Wrangler {
  unstable_getMiniflareWorkerOptions(config: string): { workerOptions: { compatibilityDate?: string; durableObjects?: object; ratelimits?: object } };
}
interface Esbuild {
  build(options: object): Promise<{ outputFiles: { text: string }[] }>;
}
const load = createRequire(path.join(PACKAGE, "package.json"));
/** The one wrangler itself bundles with, so what is tested is what would go online. */
const loadEsbuild = (): Esbuild => createRequire(load.resolve("wrangler"))("esbuild") as Esbuild;

async function bundle({ now, throneKey }: LocalRelayOptions, limits: object | undefined): Promise<string> {
  const built = await loadEsbuild().build({
    entryPoints: [path.join(PACKAGE, "src", "testing.ts")],
    bundle: true,
    write: false,
    format: "esm",
    target: "es2024",
    external: ["cloudflare:*"],
    define: { TEST_NOW: JSON.stringify(now ?? null), TEST_LIMITS: JSON.stringify(limits ?? {}), TEST_THRONE_KEY: JSON.stringify(throneKey ?? null) },
    // The protocol from source, so no build is needed first.
    conditions: ["@showsteward/source", "workerd", "worker", "browser"],
    logLevel: "silent",
  });
  return built.outputFiles[0]!.text;
}

export async function startLocalRelay(options: LocalRelayOptions = {}): Promise<LocalRelay> {
  const { workerOptions } = (load("wrangler") as Wrangler).unstable_getMiniflareWorkerOptions(path.join(PACKAGE, "wrangler.jsonc"));
  const script = await bundle(options, workerOptions.ratelimits);
  const { tiltify, twitch, streamlabs, patreon, fourthwall, fourthwallWebhookKey } = options;
  const bindings: Record<string, string> = {
    DONATIONS: options.donations ?? "on",
    ...(tiltify && { TILTIFY_CLIENT_ID: tiltify.clientId, TILTIFY_CLIENT_SECRET: tiltify.clientSecret, TILTIFY_TEST_URL: tiltify.url }),
    ...(twitch && { TWITCH_CLIENT_ID: twitch.clientId, TWITCH_TEST_URL: twitch.url }),
    ...(streamlabs && { STREAMLABS_CLIENT_ID: streamlabs.clientId, STREAMLABS_CLIENT_SECRET: streamlabs.clientSecret, STREAMLABS_TEST_URL: streamlabs.url }),
    ...(patreon && { PATREON_CLIENT_ID: patreon.clientId, PATREON_CLIENT_SECRET: patreon.clientSecret, PATREON_TEST_URL: patreon.url }),
    ...(fourthwall && { FOURTHWALL_CLIENT_ID: fourthwall.clientId, FOURTHWALL_CLIENT_SECRET: fourthwall.clientSecret, FOURTHWALL_TEST_URL: fourthwall.url }),
    ...(fourthwallWebhookKey && { FOURTHWALL_WEBHOOK_KEY: fourthwallWebhookKey }),
  };
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      name: NAME,
      script,
      modules: true,
      compatibilityDate: workerOptions.compatibilityDate,
      durableObjects: workerOptions.durableObjects,
      ratelimits: workerOptions.ratelimits,
      bindings,
      host: "127.0.0.1",
      port: options.port ?? 0,
      ...(options.dataDir && { resourcePersistencePath: options.dataDir }),
      // Otherwise it asks Cloudflare for details of this computer's connection.
      cf: false,
      telemetry: { enabled: false },
      log: new Log(LogLevel.ERROR),
    } as Parameters<typeof convertV4MiniflareOptions>[0]),
  );
  const stop = (): Promise<void> => mf.dispose();
  let url: string;
  let port: number;
  try {
    port = Number((await mf.ready).port);
    url = `http://127.0.0.1:${port}`;
  } catch (error) {
    await stop().catch(() => undefined);
    throw error;
  }
  const ask = async <T = Look>(what: string): Promise<T> => {
    const answer = await fetch(`${url}/test/${what}`);
    if (!answer.ok) throw new Error(`The relay answered ${answer.status} to ${what}.`);
    return (await answer.json()) as T;
  };
  return {
    url,
    port,
    look: (install) => ask(`look/${install}`),
    pass: async (install, ms) => void (await ask(`pass/${install}?ms=${ms}`)),
    accountLook: (userId) => ask<AccountLook>(`account-look/${userId}`),
    accountPass: async (userId, ms) => void (await ask<AccountLook>(`account-pass/${userId}?ms=${ms}`)),
    accountSpend: async (userId, messages) => void (await ask<AccountLook>(`account-spend/${userId}?messages=${messages}`)),
    soundsLook: (channel) => ask<SoundsLook>(`sounds-look/${channel}`),
    soundsPass: async (channel, ms) => void (await ask<SoundsLook>(`sounds-pass/${channel}?ms=${ms}`)),
    modChannelLook: (channel) => ask<ModLook>(`mod-channel-look/${channel}`),
    modChannelPass: async (channel, ms) => void (await ask<ModLook>(`mod-channel-pass/${channel}?ms=${ms}`)),
    modPersonLook: (userId) => ask<ModLook>(`mod-person-look/${userId}`),
    modPersonPass: async (userId, ms) => void (await ask<ModLook>(`mod-person-pass/${userId}?ms=${ms}`)),
    sleep: (install) => mf.unsafeEvictDurableObject(NAME, "Install", { name: install, webSockets: "hibernate" }),
    stop,
  };
}
