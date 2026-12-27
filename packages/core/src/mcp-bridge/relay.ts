/**
 * The stdio bridge's relay: an assistant app that starts MCP servers as a command (Claude, Codex,
 * Gemini CLI, VS Code, LM Studio, Zed and others) writes JSON-RPC messages to our stdin, one per line; each is POSTed to the Core's
 * loopback MCP endpoint with the assistant's key, and each answer is written to stdout, one per
 * line (MCP stdio transport: newline-delimited, nothing else on stdout; logs on stderr only).
 *
 * Why HTTP and not the window's IPC: the loopback endpoint is where keys, permissions and the
 * activity list are checked, so every assistant goes through the same door whichever way it
 * connects; the IPC endpoint is for ShowSteward's own windows and checks none of that.
 *
 * The bridge is stateless, like the protocol: it adds the headers Streamable HTTP asks for
 * (MCP-Protocol-Version, Mcp-Method, Mcp-Name), taking the version from each modern request's
 * `_meta`, or, for a legacy client, from the `initialize` answer it relayed. It finds the endpoint's
 * port in `<data folder>/assistants.json` before each message, so a restarted ShowSteward (new
 * port) needs no restart of the assistant.
 */
import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";

export interface RelayDeps {
  input: Readable;
  output: Writable;
  /** Where the bridge's own messages go (stderr). */
  log: (line: string) => void;
  key: string;
  /** The endpoint's URL now, or null when ShowSteward is not running or assistants are switched off. */
  endpoint: () => Promise<string | null>;
  fetch: typeof fetch;
}

const META_VERSION = "io.modelcontextprotocol/protocolVersion";
/** JSON-RPC "internal error": the bridge could not get an answer. */
const BRIDGE_ERROR = -32603;
export const NOT_RUNNING =
  'ShowSteward is not running, or AI assistants are switched off in it (Studio, Connections, AI assistants, "Allow assistants to connect"). Start ShowSteward, switch it on, then try again.';

type Message = Record<string, unknown>;
const isObject = (v: unknown): v is Message => typeof v === "object" && v !== null && !Array.isArray(v);

/** A header value as Streamable HTTP's "Value Encoding" asks: plain ASCII, or the Base64 sentinel form. */
export function headerValue(value: string): string {
  const plain = /^[\x21-\x7e]([\x20-\x7e]*[\x21-\x7e])?$/.test(value) && !/^=\?base64\?.*\?=$/.test(value);
  return plain ? value : `=?base64?${Buffer.from(value, "utf8").toString("base64")}?=`;
}

export function runRelay(deps: RelayDeps): Promise<void> {
  /** The version a legacy client agreed in `initialize`, sent on its later requests. */
  let legacyVersion: string | null = null;
  const pending = new Set<Promise<void>>();

  const write = (message: unknown): void => {
    // JSON.stringify never writes a newline, so each message stays one line.
    deps.output.write(`${JSON.stringify(message)}\n`);
  };
  const errorFor = (id: unknown, message: string, data?: unknown): Message => ({
    jsonrpc: "2.0",
    ...(typeof id === "string" || typeof id === "number" ? { id } : {}),
    error: { code: BRIDGE_ERROR, message, ...(data === undefined ? {} : { data }) },
  });

  async function relay(message: unknown): Promise<void> {
    const isRequest = isObject(message) && typeof message.method === "string" && Object.hasOwn(message, "id");
    const id = isObject(message) ? message.id : undefined;
    const url = await deps.endpoint();
    if (!url) {
      if (isRequest) write(errorFor(id, NOT_RUNNING));
      return;
    }
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${deps.key}`,
    };
    if (isObject(message) && typeof message.method === "string") {
      const params = isObject(message.params) ? message.params : {};
      const meta = isObject(params._meta) ? params._meta : null;
      const version = typeof meta?.[META_VERSION] === "string" ? meta[META_VERSION] : message.method === "initialize" ? null : legacyVersion;
      if (version) headers["MCP-Protocol-Version"] = headerValue(version);
      headers["Mcp-Method"] = headerValue(message.method);
      if (typeof params.name === "string" && (message.method === "tools/call" || message.method === "prompts/get"))
        headers["Mcp-Name"] = headerValue(params.name);
      if (typeof params.uri === "string" && message.method === "resources/read") headers["Mcp-Name"] = headerValue(params.uri);
    }
    let response: Response;
    try {
      response = await deps.fetch(url, { method: "POST", headers, body: JSON.stringify(message) });
    } catch {
      if (isRequest) write(errorFor(id, NOT_RUNNING));
      return;
    }
    const text = await response.text();
    if (response.status === 202 || text.trim() === "") {
      if (isRequest) write(errorFor(id, `ShowSteward answered ${response.status} with nothing.`));
      return;
    }
    const type = response.headers.get("content-type") ?? "";
    const bodies: unknown[] = [];
    if (type.includes("text/event-stream")) {
      for (const event of text.split(/\r?\n\r?\n/)) {
        const data = event
          .split(/\r?\n/)
          .filter((l) => l.startsWith("data:"))
          .map((l) => l.slice(5).trimStart())
          .join("\n");
        if (data) bodies.push(safeParse(data));
      }
    } else bodies.push(safeParse(text));
    for (const body of bodies) {
      if (!isObject(body)) {
        if (isRequest) write(errorFor(id, `ShowSteward's answer could not be read (HTTP ${response.status}).`));
        continue;
      }
      // An error the endpoint sent before reading the message (401, 403) has no id: give it this request's.
      if (isRequest && body.id === undefined && isObject(body.error)) {
        write({ ...body, id });
        if (response.status === 401)
          deps.log("ShowSteward refused the key. Remove this assistant in ShowSteward and connect it again to get a new setup line.");
        continue;
      }
      if (isObject(message) && message.method === "initialize" && isObject(body.result) && typeof body.result.protocolVersion === "string")
        legacyVersion = body.result.protocolVersion;
      write(body);
    }
  }

  return new Promise<void>((resolve) => {
    const lines = createInterface({ input: deps.input, crlfDelay: Infinity });
    lines.on("line", (line) => {
      if (line.trim() === "") return;
      const message = safeParse(line);
      if (message === undefined) {
        write({ jsonrpc: "2.0", error: { code: -32700, message: "Parse error: a line on stdin was not JSON." } });
        return;
      }
      const job = relay(message)
        .catch((err: unknown) => deps.log(`could not relay a message: ${err instanceof Error ? err.message : String(err)}`))
        .finally(() => pending.delete(job));
      pending.add(job);
    });
    // stdin closed: the assistant is shutting the server down (MCP stdio "Shutdown"). Finish what is in flight, then stop.
    lines.on("close", () => {
      void Promise.allSettled([...pending]).then(() => resolve());
    });
  });
}

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}
