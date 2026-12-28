/**
 * obs-websocket v5 protocol facts, checked against the official protocol document
 * (github.com/obsproject/obs-websocket, docs/generated/protocol.md, read 2026-12-17).
 * Only what this module uses is listed.
 */
import { createHash } from "node:crypto";

/** Message types (the `op` field). There is no OpCode 4. */
export const OpCode = {
  Hello: 0,
  Identify: 1,
  Identified: 2,
  Reidentify: 3,
  Event: 5,
  Request: 6,
  RequestResponse: 7,
  RequestBatch: 8,
  RequestBatchResponse: 9,
} as const;

/** Close codes OBS sends (WebSocketCloseCode). */
export const CloseCode = {
  UnknownReason: 4000,
  MessageDecodeError: 4002,
  MissingDataField: 4003,
  InvalidDataFieldType: 4004,
  InvalidDataFieldValue: 4005,
  UnknownOpCode: 4006,
  NotIdentified: 4007,
  AlreadyIdentified: 4008,
  AuthenticationFailed: 4009,
  UnsupportedRpcVersion: 4010,
  /** "The client must not automatically reconnect" (kicked from OBS's connection list). */
  SessionInvalidated: 4011,
  UnsupportedFeature: 4012,
} as const;

/** Event categories to subscribe to (bit flags). High-volume ones must be asked for by name. */
export const EventSubscription = {
  None: 0,
  General: 1 << 0,
  Config: 1 << 1,
  Scenes: 1 << 2,
  Inputs: 1 << 3,
  Transitions: 1 << 4,
  Filters: 1 << 5,
  Outputs: 1 << 6,
  SceneItems: 1 << 7,
  MediaInputs: 1 << 8,
  Vendors: 1 << 9,
  Ui: 1 << 10,
  InputVolumeMeters: 1 << 16,
  InputActiveStateChanged: 1 << 17,
  InputShowStateChanged: 1 << 18,
  SceneItemTransformChanged: 1 << 19,
} as const;

/** What this module listens to: exit, changes of scene collection (Config), scenes, inputs (mute), filters (on or off), outputs (stream and record), scene items (visibility). */
export const DEFAULT_EVENT_SUBSCRIPTIONS =
  EventSubscription.General |
  EventSubscription.Config |
  EventSubscription.Scenes |
  EventSubscription.Inputs |
  EventSubscription.Filters |
  EventSubscription.Outputs |
  EventSubscription.SceneItems;

/** RequestStatus codes this module reacts to. 100 is success. */
export const RequestStatus = {
  Success: 100,
  /** OBS is starting up, closing or changing its scene collection. */
  NotReady: 207,
  ResourceNotFound: 600,
  InvalidResourceState: 604,
} as const;

/** RequestBatch execution types. */
export const BatchExecution = { SerialRealtime: 0, SerialFrame: 1, Parallel: 2 } as const;

/** The RPC version this client speaks. */
export const RPC_VERSION = 1;

/** Sent as the WebSocket subprotocol. JSON over text frames, which is also OBS's default. */
export const SUBPROTOCOL = "obswebsocket.json";

const sha256Base64 = (text: string): string => createHash("sha256").update(text, "utf8").digest("base64");

/**
 * The Identify `authentication` string: base64(sha256(base64(sha256(password + salt)) + challenge)).
 * The password itself is never sent.
 */
export function authenticationString(password: string, salt: string, challenge: string): string {
  return sha256Base64(sha256Base64(password + salt) + challenge);
}

/** The leading whole number of a version such as "33.0.3" or "32.1.0-beta2"; null when there is none. */
export function majorVersion(version: string): number | null {
  const match = /^\s*(\d+)/.exec(version);
  return match ? Number(match[1]) : null;
}
