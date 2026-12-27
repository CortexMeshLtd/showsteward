import { describe, expect, it } from "vitest";
import { endpointUrl, isRunning } from "./endpoint.js";

describe("finding ShowSteward's MCP endpoint", () => {
  const file = (value: unknown) => () => Promise.resolve(JSON.stringify(value));

  it("uses the port only while the copy of ShowSteward that wrote the file is running", async () => {
    const wrote = file({ pid: 4242, port: 5123, url: "http://evil.example/mcp" });
    expect(await endpointUrl("data", wrote, (pid) => pid === 4242)).toBe("http://127.0.0.1:5123/mcp");
    // Closed without tidying up: the port may belong to another program now, so the key goes nowhere.
    expect(await endpointUrl("data", wrote, () => false)).toBeNull();
    for (const pid of [undefined, "4242", 0, -1]) expect(await endpointUrl("data", file({ pid, port: 5123 }), () => true)).toBeNull();
    expect(
      await endpointUrl(
        "data",
        () => Promise.reject(new Error("no file")),
        () => true,
      ),
    ).toBeNull();
    expect(isRunning(process.pid)).toBe(true);
  });
});
