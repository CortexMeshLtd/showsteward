/**
 * Entry point for the window process: `@showsteward/core/ipc-client`. Only the IPC client and
 * endpoint naming, so loading it brings in no keychain, settings or diagnostics code.
 */
export { createIpcClient, IpcRequestError, type IpcClient, type IpcClientDeps, type IpcClientErrorCode, type IpcClientState } from "./client.js";
export type { IpcChannel, ChannelHandlers } from "./channel.js";
export { ipcEndpoint, type IpcEndpointOptions } from "./endpoint.js";
export { ipcKeyFile } from "./key.js";
