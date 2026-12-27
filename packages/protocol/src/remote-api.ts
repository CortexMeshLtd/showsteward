/**
 * The Remote API (decision record 12; roadmap 11.1; docs/v2/12-remote-api.md): HTTP and a
 * WebSocket state feed for decks, the Stream Deck plugin and other remote controls. Every
 * request needs a client's token, and each token carries scopes (remote-actions.ts). It listens on
 * 127.0.0.1 always; the LAN listener for the web deck is on its own port and only while the
 * streamer switches it on.
 *
 * A client is an app on this PC (Companion, a script: "app") or a phone or tablet paired to the web
 * deck ("device"). ShowSteward's own plugins connect by themselves instead (local-apps.ts). Devices are the only clients the LAN listener
 * accepts. The Core keeps only a SHA-256 digest of each token, in the secret store; revoking a
 * client deletes it and closes its open feeds at once.
 */
import { z } from "zod";
import { REMOTE_LIMITS, remoteScopeSchema } from "./remote-actions.js";

/** Every path starts with this. */
export const REMOTE_API_BASE = "/api/v1";
/**
 * What the feed's hello says. It goes up only when an older plugin can't work with this ShowSteward (or
 * the other way round); a new field or action never does, because clients leave out what they don't know.
 * A plugin whose number differs says so ("Update the plugin") instead of guessing.
 */
export const REMOTE_API_VERSION = 1;
/** The WebSocket state feed. */
export const REMOTE_FEED_PATH = `${REMOTE_API_BASE}/feed`;
/** The WebSocket subprotocol a feed speaks; a browser sends its token as a second one, `showsteward-token.<token>`. */
export const REMOTE_FEED_PROTOCOL = "showsteward.v1";
export const REMOTE_TOKEN_PROTOCOL_PREFIX = "showsteward-token.";
/** ShowSteward's own plugins say which they are (local-apps.ts localAppText): a header, or on a feed a subprotocol. */
export const REMOTE_APP_HEADER = "ShowSteward-App";
export const REMOTE_APP_PROTOCOL_PREFIX = "showsteward-app.";
/** Tokens start with this, so one pasted in the wrong place is recognised. */
export const REMOTE_TOKEN_PREFIX = "ssr_";
/** Where an app with its own key finds the loopback port: `<data folder>/remote-api.json`, never a key. (ShowSteward's own plugins: local-apps.ts.) */
export const REMOTE_ENDPOINT_FILE = "remote-api.json";
/** The default ports, near the overlay's 8317 and well away from V1's 4777 and 4778. A taken port moves up. */
export const REMOTE_DEFAULT_PORT = 8318;
export const REMOTE_DEFAULT_LAN_PORT = 8320;

export const REMOTE_CLIENT_KINDS = ["app", "device"] as const;
export const remoteClientKindSchema = z.enum(REMOTE_CLIENT_KINDS);
export type RemoteClientKind = z.output<typeof remoteClientKindSchema>;

export const remoteClientIdSchema = z.string().regex(/^[a-f0-9]{16}$/, "not a client id");
const scopes = z.array(remoteScopeSchema).max(3);
/** What a paired device is, as its browser said when it paired. */
export const remoteDeviceFormSchema = z.enum(["phone", "tablet", "computer"]);
export type RemoteDeviceForm = z.output<typeof remoteDeviceFormSchema>;

/** A client as the settings keep it and windows see it. Its token is never here: only the last four characters. */
export const remoteClientSchema = z.object({
  id: remoteClientIdSchema,
  name: z.string().min(1).max(REMOTE_LIMITS.clientName),
  kind: remoteClientKindSchema,
  scopes,
  keyEnd: z.string().max(8),
  createdAt: z.number().int().nonnegative(),
  lastUsedAt: z.number().int().nonnegative().nullable(),
  /** Left out for an app, for a device paired before this was kept, and where its browser didn't say. */
  form: remoteDeviceFormSchema.optional(),
  /** K-06: the panic key pinned to this device's web deck; left out, it is there. Off, for example, for a tablet a mod uses: the device then can't set it off or undo it. */
  panicKey: z.boolean().optional(),
});
export type RemoteClient = z.output<typeof remoteClientSchema>;

/** ShowSteward's own plugins, by the id they send, with the names Activity and S-21 show (local-apps.ts). */
export const LOCAL_APP_NAMES = { "stream-deck": "Stream Deck", loupedeck: "Loupedeck" } as const;
export type LocalAppId = keyof typeof LOCAL_APP_NAMES;
export const localAppIdSchema = z.enum(Object.keys(LOCAL_APP_NAMES) as [LocalAppId, ...LocalAppId[]]);

/**
 * S-21's Stream Deck row: what one of ShowSteward's own plugins says is plugged in, as its maker's SDK
 * tells it ("Stream Deck +", and how many ShowSteward keys it shows now). `POST /app/hardware`, on
 * 127.0.0.1 only. Only a plugin whose SDK gives this sends it: the Loupedeck's does not.
 */
export const LOCAL_HARDWARE_PATH = `${REMOTE_API_BASE}/app/hardware`;
export const localHardwareSchema = z
  .object({
    devices: z.array(z.object({ model: z.string().trim().min(1).max(40), keys: z.number().int().min(0).max(1000) }).strict()).max(16),
  })
  .strict();
export type LocalHardware = z.output<typeof localHardwareSchema>;

export const remoteSettingsSchema = z.object({
  /** The loopback port; 0 picks REMOTE_DEFAULT_PORT (or the next free one). */
  port: z.number().int().min(0).max(65535),
  lan: z.object({
    /** S-21 "Web deck": off until the streamer switches it on. */
    enabled: z.boolean(),
    /** 0 picks REMOTE_DEFAULT_LAN_PORT (or the next free one). */
    port: z.number().int().min(0).max(65535),
  }),
  clients: z.array(remoteClientSchema).max(REMOTE_LIMITS.maxClients),
});
export type RemoteSettings = z.output<typeof remoteSettingsSchema>;

export const REMOTE_DEFAULTS: RemoteSettings = { port: 0, lan: { enabled: false, port: 0 }, clients: [] };

export const remoteApiStateSchema = z.object({
  /** The loopback listener; null while it is not running. */
  loopback: z.object({ port: z.number().int(), url: z.string().max(100) }).nullable(),
  lan: z.object({
    enabled: z.boolean(),
    /** The port while listening; null when off. */
    port: z.number().int().nullable(),
    /** This PC's addresses on the home network, for the pairing link. */
    addresses: z.array(z.string().max(64)).max(16),
  }),
  /** Why a listener could not start, in plain words; null when all is well. */
  problem: z.string().max(300).nullable(),
  clients: z.array(remoteClientSchema.extend({ /** Feeds open now. */ connected: z.number().int().nonnegative() })).max(REMOTE_LIMITS.maxClients),
  /**
   * S-21's Stream Deck and Loupedeck rows: ShowSteward's own plugins that have connected since it
   * started (decision 44). One that isn't here has not connected; whether it is installed can't be known.
   */
  localApps: z
    .array(
      z.object({
        id: localAppIdSchema,
        version: z.string().max(40),
        connected: z.boolean(),
        lastSeenAt: z.number().int().nonnegative(),
        /** What it says is plugged in while it is connected; empty when it doesn't say. */
        devices: localHardwareSchema.shape.devices.default([]),
      }),
    )
    .max(8),
  /**
   * S-21's pairing (K-01): whether a code is waiting to be used, and the devices asking to be allowed
   * (the PC shows each one's check code with Allow and Refuse). Never the code itself.
   */
  pairing: z.object({
    /** A code is showing and not yet used; null when there is none. */
    codeExpiresAt: z.number().int().nonnegative().nullable(),
    /** A phone opened the last code: S-21 makes a new one. */
    codeUsed: z.boolean(),
    asking: z
      .array(
        z.object({
          id: z.string().regex(/^[a-f0-9]{16}$/),
          name: z.string().max(60),
          check: z.string().regex(/^\d{4}$/),
          expiresAt: z.number().int().nonnegative(),
        }),
      )
      .max(8),
  }),
});
export type RemoteApiState = z.output<typeof remoteApiStateSchema>;

export const remoteAddClientParamsSchema = z.object({
  name: z.string().trim().min(1).max(REMOTE_LIMITS.clientName),
  kind: remoteClientKindSchema,
  scopes: scopes.min(1),
});
/** The token is shown once, here, and never again. */
export const remoteAddClientResultSchema = z.object({ client: remoteClientSchema, token: z.string().max(100) });

export const remoteUpdateClientParamsSchema = z.object({
  id: remoteClientIdSchema,
  name: z.string().trim().min(1).max(REMOTE_LIMITS.clientName).optional(),
  scopes: scopes.optional(),
  panicKey: z.boolean().optional(),
});

export const remoteSetLanParamsSchema = z.object({ enabled: z.boolean() });

/** S-21's Allow or Refuse for a device asking to pair (the id is from `pairing.asking`). */
export const remotePairAnswerParamsSchema = z.object({ id: z.string().regex(/^[a-f0-9]{16}$/), allow: z.boolean() });

// ---------------------------------------------------------------- the wire

/** What a refused request is answered with (and every error): `{ "error": { "code", "message" } }`. */
export const REMOTE_ERROR_CODES = [
  "unauthorised",
  "forbidden",
  "not-found",
  "method-not-allowed",
  "unsupported-media-type",
  "too-large",
  "bad-request",
  "too-many-requests",
  "needs-confirm",
  "failed",
] as const;
export type RemoteErrorCode = (typeof REMOTE_ERROR_CODES)[number];

/** How often every open feed hears something, even when nothing changes: a silent feed is a lost one. */
export const REMOTE_BEAT_MS = 10_000;
/** A client that has heard nothing for this long drops its feed and connects again. */
export const REMOTE_SILENT_MS = 30_000;

/** Messages on the feed, server to client. */
export type RemoteFeedMessage =
  | { type: "hello"; client: { name: string; scopes: string[] }; version: number }
  | { type: "state"; state: unknown }
  /** The client was revoked: the feed closes straight after. */
  | { type: "revoked" }
  /** The deck layout changed (S-22): a web deck reads it again (`GET /api/v1/deck`). */
  | { type: "deck" }
  /** New chat or events: a tablet deck reads its strip again (`GET /api/v1/recent`). */
  | { type: "recent" }
  /** Nothing new; the feed is alive (every REMOTE_BEAT_MS). */
  | { type: "beat" };
