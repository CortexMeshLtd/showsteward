/**
 * AI assistants (decision records 12, 19 and 20; S-26): the Remote API's loopback endpoint, the MCP
 * server, assistant keys and permissions, the activity list, and adding
 * ShowSteward to assistant apps' settings (Claude Desktop, VS Code, Devin Desktop).
 */
export { assistantsArea, createAssistants, ENDPOINT_FILE, type Assistants, type AssistantsDeps, type CoreDispatch, type EndpointFile } from "./assistants.js";
export { createMicReader, type MicReader } from "./mic-heard.js";
export { createDownload } from "./asset-download.js";
export { assistantLaunch, bridgeScript, BRIDGE_DATA_DIR_ENV } from "./launch.js";
export { appConfigPath } from "./add-to-app.js";
// Decision record 64: the mod view judges a rule's steps with the same table (modview/desk-never.ts).
// A command pack's question names a command's steps with it too (command-pack-files/pack-files.ts).
export { ACTION_REACH, harmlessness, reachOf } from "./rule-guard.js";
export type { LookPlaceInfo } from "./widget-look-tools.js";
export { createMcpServer, LEGACY_VERSIONS, MODERN_VERSIONS, SUPPORTED_VERSIONS } from "./mcp.js";
