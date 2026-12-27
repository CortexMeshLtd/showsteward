/**
 * The commands module joined to windows (the Commands screen): handlers for the commands.* and
 * timedMessages.* methods. The module itself (../commands) knows nothing of windows.
 */
export { commandsIpcError, createCommandsHandlers, type CommandsHandlerDeps, type CommandsMethod } from "./commands-ipc.js";
