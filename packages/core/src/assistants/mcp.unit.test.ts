import { describe, expect, it } from "vitest";
import { createMcpServer, offeredTools, type McpHeaders } from "./mcp.js";

const META = { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} };
const calls: string[] = [];
const server = createMcpServer({
  serverInfo: { name: "showsteward", title: "ShowSteward", version: "2.0.0-test" },
  instructions: "Test instructions.",
  tools: () => offeredTools(),
  callTool: (name) => {
    calls.push(name);
    return Promise.resolve({ content: [{ type: "text", text: `ran ${name}` }] });
  },
});
const headers = (method: string, extra: Partial<McpHeaders> = {}): McpHeaders => ({ protocolVersion: "2026-07-28", method, name: null, ...extra });
const request = (id: number, method: string, params: Record<string, unknown> = {}) => ({ jsonrpc: "2.0", id, method, params });

describe("MCP server", () => {
  it("speaks the 2025 handshake: initialize negotiates a version, then tools/list and tools/call answer, and errors keep HTTP 200", async () => {
    const init = await server.handle(
      request(1, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } }),
      null,
    );
    expect(init).toMatchObject({
      status: 200,
      body: { id: 1, result: { protocolVersion: "2025-06-18", capabilities: { tools: { listChanged: false } }, serverInfo: { name: "showsteward" } } },
    });
    // A version it does not know: it offers its newest legacy one (lifecycle "Version Negotiation").
    const unknown = await server.handle(request(2, "initialize", { protocolVersion: "2099-01-01", capabilities: {} }), null);
    expect(unknown.body).toMatchObject({ result: { protocolVersion: "2025-11-25" } });

    expect(await server.handle({ jsonrpc: "2.0", method: "notifications/initialized" }, null)).toEqual({ status: 202, body: null });

    const list = await server.handle(request(3, "tools/list"), { protocolVersion: "2025-06-18", method: "tools/list", name: null });
    const tools = (list.body as unknown as { result: { tools: { name: string; inputSchema: { type: string }; annotations: { readOnlyHint: boolean } }[] } })
      .result.tools;
    expect(tools.map((t) => t.name)).toContain("create_animation_from_template");
    expect(tools.some((t) => t.name === "create_animation_set")).toBe(true);
    expect(tools.every((t) => t.inputSchema.type === "object")).toBe(true);
    expect(tools.find((t) => t.name === "list_animations")?.annotations.readOnlyHint).toBe(true);

    const call = await server.handle(request(4, "tools/call", { name: "list_templates", arguments: {} }), null);
    expect(call.body).toMatchObject({ result: { content: [{ type: "text", text: "ran list_templates" }] } });
    expect(calls).toContain("list_templates");

    const unknownTool = await server.handle(request(5, "tools/call", { name: "format_disk" }), null);
    expect(unknownTool).toMatchObject({ status: 200, body: { id: 5, error: { code: -32602 } } });
    const noMethod = await server.handle(request(6, "resources/list"), null);
    expect(noMethod).toMatchObject({ status: 200, body: { error: { code: -32601 } } });
    expect(await server.handle([request(7, "ping")], null)).toMatchObject({ status: 400, body: { error: { code: -32600 } } });
  });

  it("speaks 2026-07-28: version in every request's _meta, discover, header checks and version errors", async () => {
    const discover = await server.handle(request(1, "server/discover", { _meta: META }), headers("server/discover"));
    expect(discover).toMatchObject({
      status: 200,
      body: {
        result: {
          resultType: "complete",
          supportedVersions: ["2026-07-28"],
          capabilities: { tools: {} },
          ttlMs: expect.any(Number) as unknown,
          cacheScope: "public",
        },
      },
    });

    const list = await server.handle(request(2, "tools/list", { _meta: META }), headers("tools/list"));
    expect(list.body).toMatchObject({ result: { resultType: "complete", ttlMs: expect.any(Number) as unknown, cacheScope: "public" } });

    // tools/call over HTTP needs Mcp-Name, matching the body (Base64 sentinel form allowed).
    const missingName = await server.handle(request(3, "tools/call", { _meta: META, name: "list_templates" }), headers("tools/call"));
    expect(missingName).toMatchObject({ status: 400, body: { error: { code: -32020 } } });
    const encoded = `=?base64?${Buffer.from("list_templates").toString("base64")}?=`;
    const call = await server.handle(request(4, "tools/call", { _meta: META, name: "list_templates" }), headers("tools/call", { name: encoded }));
    expect(call.body).toMatchObject({ result: { resultType: "complete", content: [{ text: "ran list_templates" }] } });

    const missingMeta = await server.handle(
      request(5, "tools/list", { _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" } }),
      headers("tools/list"),
    );
    expect(missingMeta).toMatchObject({ status: 400, body: { error: { code: -32602 } } });

    const future = { ...META, "io.modelcontextprotocol/protocolVersion": "2099-01-01" };
    const unsupported = await server.handle(request(6, "tools/list", { _meta: future }), null);
    expect(unsupported).toMatchObject({
      status: 400,
      body: { error: { code: -32022, data: { requested: "2099-01-01", supported: expect.arrayContaining(["2026-07-28"]) as unknown } } },
    });

    const noMethod = await server.handle(request(7, "resources/list", { _meta: META }), headers("resources/list"));
    expect(noMethod).toMatchObject({ status: 404, body: { error: { code: -32601 } } });
  });
});
