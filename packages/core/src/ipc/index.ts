/**
 * IPC (task 1.5): typed request/response and subscriptions between the Core and the window
 * process, over a named pipe (Windows) or a Unix domain socket. The window process imports the
 * client from `@showsteward/core/ipc-client` (client-entry.ts) instead of this file.
 */
export * from "./client-entry.js";
export { createStreamChannel, type StreamChannelOptions } from "./channel.js";
export { createDispatcher, IpcMethodError } from "./dispatch.js";
export { createIpcServer, IpcServerError, type IpcServer, type IpcServerDeps, type IpcServerErrorCode, type TopicSnapshots } from "./server.js";
export type { SessionLimits } from "./session.js";
