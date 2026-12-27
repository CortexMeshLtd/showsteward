/**
 * The envelope for messages between the Core and a window process. Transport
 * neutral: whatever carries the text (a socket, a pipe), these are the shapes.
 *
 * Flow:
 *   both sides send `hello` first and check each other's protocolVersion;
 *   window -> Core: request, subscribe, unsubscribe;
 *   Core -> window: response (to any of those, matched by id), event (pushed on a subscribed topic).
 * subscribe and unsubscribe are acknowledged with an ok response whose result is null.
 */
import { z } from "zod";
import { decodeMessage, IPC_MAX_MESSAGE_BYTES, type Result } from "./validate.js";
import { PROTOCOL_VERSION } from "./version.js";

/** Correlation id chosen by the window; the Core echoes it in the response. */
export const correlationIdSchema = z.string().min(1).max(64);

/** A method or topic name: "app.getStatus", "settings.changed". */
export const callNameSchema = z
  .string()
  .max(64)
  .regex(/^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)+$/, 'name must look like "area.name"');

export const ipcErrorCodeSchema = z.enum([
  "bad_request", // the message or its params failed validation
  "unknown_method",
  "unknown_topic",
  "incompatible_version",
  "unavailable", // the module that answers this is not running yet
  "internal", // the handler failed, or its result failed validation
]);
export type IpcErrorCode = z.output<typeof ipcErrorCodeSchema>;

export const ipcErrorSchema = z.object({
  code: ipcErrorCodeSchema,
  message: z.string().max(1000),
});
export type IpcError = z.output<typeof ipcErrorSchema>;

const hello = z.object({ kind: z.literal("hello"), protocolVersion: z.number().int().positive() });
const request = z.object({ kind: z.literal("request"), id: correlationIdSchema, method: callNameSchema, params: z.unknown() });
const subscribe = z.object({ kind: z.literal("subscribe"), id: correlationIdSchema, topic: callNameSchema });
const unsubscribe = z.object({ kind: z.literal("unsubscribe"), id: correlationIdSchema, topic: callNameSchema });
const okResponse = z.object({ kind: z.literal("response"), id: correlationIdSchema, ok: z.literal(true), result: z.unknown() });
const errorResponse = z.object({ kind: z.literal("response"), id: correlationIdSchema, ok: z.literal(false), error: ipcErrorSchema });
/** `snapshot`: the topic's current state, sent when a window subscribes and at each change (the topic is state, not a stream of events). */
const event = z.object({ kind: z.literal("event"), topic: callNameSchema, payload: z.unknown(), snapshot: z.literal(true).optional() });

/** Messages a window sends to the Core. */
export const ipcClientMessageSchema = z.discriminatedUnion("kind", [hello, request, subscribe, unsubscribe]);
/** Messages the Core sends to a window. */
export const ipcServerMessageSchema = z.discriminatedUnion("kind", [hello, z.discriminatedUnion("ok", [okResponse, errorResponse]), event]);

export type IpcHello = z.output<typeof hello>;
export type IpcRequest = z.output<typeof request>;
export type IpcSubscribe = z.output<typeof subscribe>;
export type IpcUnsubscribe = z.output<typeof unsubscribe>;
export type IpcResponse = z.output<typeof okResponse> | z.output<typeof errorResponse>;
export type IpcEvent = z.output<typeof event>;
export type IpcClientMessage = z.output<typeof ipcClientMessageSchema>;
export type IpcServerMessage = z.output<typeof ipcServerMessageSchema>;

export const IPC_CLIENT_MESSAGE_KINDS = ["hello", "request", "subscribe", "unsubscribe"] as const;
export const IPC_SERVER_MESSAGE_KINDS = ["hello", "response", "event"] as const;

/** Core side: decode raw text from a window. */
export function decodeIpcClientMessage(raw: string, maxBytes = IPC_MAX_MESSAGE_BYTES): Result<IpcClientMessage> {
  return decodeMessage(raw, ipcClientMessageSchema, { maxBytes, kinds: IPC_CLIENT_MESSAGE_KINDS, sender: "a window" });
}

/** Window side: decode raw text from the Core. */
export function decodeIpcServerMessage(raw: string, maxBytes = IPC_MAX_MESSAGE_BYTES): Result<IpcServerMessage> {
  return decodeMessage(raw, ipcServerMessageSchema, { maxBytes, kinds: IPC_SERVER_MESSAGE_KINDS, sender: "the Core" });
}

export function helloMessage(protocolVersion: number = PROTOCOL_VERSION): IpcHello {
  return { kind: "hello", protocolVersion };
}

export function okResponseMessage(id: string, result: unknown): IpcResponse {
  return { kind: "response", id, ok: true, result };
}

export function errorResponseMessage(id: string, code: IpcErrorCode, message: string): IpcResponse {
  return { kind: "response", id, ok: false, error: { code, message: message.slice(0, 1000) } };
}

export function eventMessage(topic: string, payload: unknown, snapshot = false): IpcEvent {
  return snapshot ? { kind: "event", topic, payload, snapshot: true } : { kind: "event", topic, payload };
}
