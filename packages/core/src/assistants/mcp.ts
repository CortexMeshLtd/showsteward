/**
 * The Model Context Protocol, by hand (JSON-RPC 2.0), for ShowSteward's tools. Transport-agnostic:
 * the loopback HTTP endpoint (http.ts) hands each message here with the headers it carried, and
 * gets back the HTTP status and the JSON-RPC response (or none, for a notification).
 *
 * Specification followed: modelcontextprotocol.io, revision 2026-07-28 ("current"):
 * basic/index (messages, _meta, error codes), basic/versioning (per-request versions,
 * UnsupportedProtocolVersionError, backward compatibility), server/discover, server/tools, and
 * basic/transports/streamable-http (status codes, MCP-Protocol-Version, Mcp-Method and Mcp-Name).
 *
 * It is "dual-era", as basic/versioning allows:
 * - Modern requests (2026-07-28) carry `io.modelcontextprotocol/protocolVersion` and
 *   `clientCapabilities` in `params._meta` and are served statelessly; on HTTP the headers must
 *   match the body.
 * - Legacy clients (2025-11-25 and earlier) open with `initialize`; the server answers with the
 *   version asked for if it knows it, else its latest legacy one (2025-11-25 basic/lifecycle).
 *   Later legacy requests carry the version in the MCP-Protocol-Version header (or none: assumed
 *   2025-03-26). No session ids are issued (they are optional in those revisions).
 */
import { assistantGroupLabel, assistantToolJsonSchema, ASSISTANT_TOOLS, type AssistantToolInfo } from "@showsteward/protocol";

export const MODERN_VERSIONS = ["2026-07-28"] as const;
export const LEGACY_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"] as const;
export const SUPPORTED_VERSIONS: readonly string[] = [...MODERN_VERSIONS, ...LEGACY_VERSIONS];
/** What a legacy request without a version header is taken to be (streamable HTTP, 2025-11-25). */
export const LEGACY_DEFAULT_VERSION = "2025-03-26";

const META_VERSION = "io.modelcontextprotocol/protocolVersion";
const META_CAPABILITIES = "io.modelcontextprotocol/clientCapabilities";
const META_SERVER_INFO = "io.modelcontextprotocol/serverInfo";

/** JSON-RPC 2.0 and MCP error codes (basic/index "Error Codes"). */
export const RPC = {
  parseError: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  internalError: -32603,
  headerMismatch: -32020,
  missingCapability: -32021,
  unsupportedVersion: -32022,
} as const;

export type JsonRpcId = string | number;

export interface JsonRpcError {
  jsonrpc: "2.0";
  id?: JsonRpcId;
  error: { code: number; message: string; data?: unknown };
}
export interface JsonRpcResult {
  jsonrpc: "2.0";
  id: JsonRpcId;
  result: Record<string, unknown>;
}
export type JsonRpcResponse = JsonRpcError | JsonRpcResult;

/** What the transport does with a message: an HTTP status, and a body (null: none, as for 202). */
export interface McpReply {
  status: number;
  body: JsonRpcResponse | null;
}

/** HTTP headers that mirror the body (streamable-http "Request Metadata"); absent on other transports. */
export interface McpHeaders {
  protocolVersion: string | null;
  method: string | null;
  name: string | null;
}

/** MCP's CallToolResult. */
export interface ToolCallResult {
  content: ({ type: "text"; text: string } & Record<string, unknown>)[];
  structuredContent?: unknown;
  isError?: boolean;
}

export interface McpServerDeps {
  serverInfo: { name: string; title: string; version: string };
  instructions: string;
  /** The tools on offer, in order (the same for every caller; refusals happen on call). */
  tools: () => readonly AssistantToolInfo[];
  /** Runs a known tool. Never throws: failures are results with isError (server/tools "Error Handling"). */
  callTool: (name: string, args: Record<string, unknown>, protocolVersion: string) => Promise<ToolCallResult>;
}

type RunOutcome = { ok: true; result: Record<string, unknown> } | { ok: false; code: number; message: string };
const ok = (result: Record<string, unknown>): RunOutcome => ({ ok: true, result });
const no = (code: number, message: string): RunOutcome => ({ ok: false, code, message });

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isId = (v: unknown): v is JsonRpcId => typeof v === "string" || (typeof v === "number" && Number.isInteger(v));

export function rpcError(id: JsonRpcId | undefined, code: number, message: string, data?: unknown): JsonRpcError {
  return { jsonrpc: "2.0", ...(id === undefined ? {} : { id }), error: { code, message, ...(data === undefined ? {} : { data }) } };
}

/** Decodes the Base64 sentinel form (=?base64?...?=) a header value may use (streamable-http "Value Encoding"). */
export function decodeHeaderValue(value: string): string {
  const match = /^=\?base64\?(.*)\?=$/.exec(value);
  return match ? Buffer.from(match[1] ?? "", "base64").toString("utf8") : value;
}

/** The tool list as tools/list gives it. */
export function toolDefinitions(tools: readonly AssistantToolInfo[]): Record<string, unknown>[] {
  return tools.map((tool) => ({
    name: tool.name,
    title: tool.title,
    description: `${groupNote(tool)} ${tool.description}`,
    inputSchema: assistantToolJsonSchema(tool.name),
    annotations: {
      title: tool.title,
      readOnlyHint: tool.readOnly,
      destructiveHint: tool.destructive ?? false,
      idempotentHint: tool.readOnly,
      // Tools that reach Twitch; everything else stays in ShowSteward (and OBS on this computer).
      openWorldHint: tool.openWorld === true,
    },
  }));
}

const groupNote = (tool: AssistantToolInfo): string => `[Needs the "${assistantGroupLabel(tool.group)}" permission.]`;

export function createMcpServer(deps: McpServerDeps) {
  const capabilities = { tools: { listChanged: false } };

  /** Results of modern requests carry resultType and say who answered (basic/index). */
  const modernResult = (result: Record<string, unknown>): Record<string, unknown> => ({
    resultType: "complete",
    ...result,
    _meta: { [META_SERVER_INFO]: { name: deps.serverInfo.name, version: deps.serverInfo.version } },
  });

  const discover = (): Record<string, unknown> => ({
    supportedVersions: [...MODERN_VERSIONS],
    capabilities,
    instructions: deps.instructions,
    ttlMs: 300_000,
    cacheScope: "public",
  });

  async function run(method: string, params: Record<string, unknown>, version: string, modern: boolean): Promise<RunOutcome> {
    switch (method) {
      case "ping":
        return ok({});
      case "server/discover":
        return ok(discover());
      case "tools/list": {
        if (params.cursor !== undefined) return no(RPC.invalidParams, "Invalid cursor: ShowSteward lists every tool on one page.");
        const tools = toolDefinitions(deps.tools());
        return ok(modern ? { tools, ttlMs: 300_000, cacheScope: "public" } : { tools });
      }
      case "tools/call": {
        const name = params.name;
        if (typeof name !== "string") return no(RPC.invalidParams, "tools/call needs the tool's name.");
        if (!deps.tools().some((t) => t.name === name)) return no(RPC.invalidParams, `Unknown tool: ${name.slice(0, 64)}`);
        const args = params.arguments ?? {};
        if (!isObject(args)) return no(RPC.invalidParams, "A tool's arguments must be an object.");
        return ok({ ...(await deps.callTool(name, args, version)) });
      }
      default:
        return no(RPC.methodNotFound, `Method not found: ${method.slice(0, 64)}`);
    }
  }

  /**
   * Handles one JSON-RPC message that arrived over HTTP (`headers` given) or another transport
   * (`headers` null). The caller has already authenticated it.
   */
  async function handle(message: unknown, headers: McpHeaders | null): Promise<McpReply> {
    const http = headers !== null;
    if (Array.isArray(message))
      return { status: 400, body: rpcError(undefined, RPC.invalidRequest, "Batches are not supported: send one JSON-RPC message per request.") };
    if (!isObject(message) || message.jsonrpc !== "2.0") return { status: 400, body: rpcError(undefined, RPC.invalidRequest, "Not a JSON-RPC 2.0 message.") };
    const hasId = Object.hasOwn(message, "id");
    // A response (to a request the server never sends) or a notification: accepted with no body.
    if (typeof message.method !== "string") {
      if (hasId && (Object.hasOwn(message, "result") || Object.hasOwn(message, "error"))) return { status: 202, body: null };
      return { status: 400, body: rpcError(isId(message.id) ? message.id : undefined, RPC.invalidRequest, "A request needs a method.") };
    }
    const method = message.method;
    if (message.params !== undefined && !isObject(message.params))
      return { status: 400, body: rpcError(isId(message.id) ? message.id : undefined, RPC.invalidRequest, "params must be an object.") };
    const params = message.params ?? {};
    // Notifications (notifications/initialized, notifications/cancelled): nothing to answer.
    if (!hasId) return { status: 202, body: null };
    if (!isId(message.id))
      return { status: 400, body: rpcError(undefined, RPC.invalidRequest, "A request id must be a string or a whole number, never null.") };
    const id = message.id;
    const fail = (status: number, code: number, text: string, data?: unknown): McpReply => ({ status, body: rpcError(id, code, text, data) });

    // ---- Legacy handshake (2025-11-25 basic/lifecycle) ----
    if (method === "initialize") {
      const asked = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
      const version = (LEGACY_VERSIONS as readonly string[]).includes(asked) ? asked : LEGACY_VERSIONS[0];
      return {
        status: 200,
        body: { jsonrpc: "2.0", id, result: { protocolVersion: version, capabilities, serverInfo: deps.serverInfo, instructions: deps.instructions } },
      };
    }

    const meta = isObject(params._meta) ? params._meta : null;
    const metaVersion = meta?.[META_VERSION];
    const headerVersion = headers?.protocolVersion ?? null;

    // ---- Modern: the version travels with every request (basic/versioning) ----
    if (metaVersion !== undefined || (headerVersion !== null && (MODERN_VERSIONS as readonly string[]).includes(headerVersion))) {
      if (typeof metaVersion !== "string" || !meta || !isObject(meta[META_CAPABILITIES])) {
        return fail(400, RPC.invalidParams, `Every request must carry "${META_VERSION}" and "${META_CAPABILITIES}" in params._meta.`);
      }
      if (http) {
        const mismatch = headerMismatch(headers, metaVersion, method, params);
        if (mismatch) return fail(400, RPC.headerMismatch, mismatch);
      }
      if (!(MODERN_VERSIONS as readonly string[]).includes(metaVersion)) {
        return fail(400, RPC.unsupportedVersion, "Unsupported protocol version", { supported: [...SUPPORTED_VERSIONS], requested: metaVersion.slice(0, 40) });
      }
      const outcome = await run(method, params, metaVersion, true);
      if (!outcome.ok) return fail(outcome.code === RPC.methodNotFound ? 404 : outcome.code === RPC.internalError ? 500 : 400, outcome.code, outcome.message);
      return { status: 200, body: { jsonrpc: "2.0", id, result: modernResult(outcome.result) } };
    }

    // ---- Legacy request after initialize ----
    const version = headerVersion ?? LEGACY_DEFAULT_VERSION;
    if (!(LEGACY_VERSIONS as readonly string[]).includes(version)) {
      return fail(400, RPC.unsupportedVersion, "Unsupported protocol version", { supported: [...SUPPORTED_VERSIONS], requested: version.slice(0, 40) });
    }
    const outcome = await run(method, params, version, false);
    // Legacy clients read an HTTP 404 as "session ended", so errors here go out as 200 with the error.
    if (!outcome.ok) return fail(200, outcome.code, outcome.message);
    return { status: 200, body: { jsonrpc: "2.0", id, result: outcome.result } };
  }

  return { handle };
}

/** streamable-http "Server Validation": the mirrored headers must be there and match the body. */
function headerMismatch(headers: McpHeaders, version: string, method: string, params: Record<string, unknown>): string | null {
  if (headers.protocolVersion === null) return "Header mismatch: the MCP-Protocol-Version header is missing.";
  if (headers.protocolVersion !== version)
    return `Header mismatch: MCP-Protocol-Version '${headers.protocolVersion.slice(0, 40)}' does not match the body's '${version.slice(0, 40)}'.`;
  if (headers.method === null) return "Header mismatch: the Mcp-Method header is missing.";
  if (headers.method !== method) return `Header mismatch: Mcp-Method '${headers.method.slice(0, 64)}' does not match the body's '${method.slice(0, 64)}'.`;
  if (method === "tools/call" || method === "resources/read" || method === "prompts/get") {
    const bodyName = method === "resources/read" ? params.uri : params.name;
    if (headers.name === null) return "Header mismatch: the Mcp-Name header is missing.";
    if (typeof bodyName !== "string" || decodeHeaderValue(headers.name) !== bodyName) return "Header mismatch: Mcp-Name does not match the body.";
  }
  return null;
}

export type McpServer = ReturnType<typeof createMcpServer>;

/** The tools this Core offers: all of them, less the set tools until the sets methods exist. */
export function offeredTools(): readonly AssistantToolInfo[] {
  return ASSISTANT_TOOLS;
}
