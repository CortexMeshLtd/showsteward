/** The web player's way out, with real sockets: only to public addresses, whatever a site tries. */
import net from "node:net";
import type { LookupAddress } from "node:dns";
import { afterEach, describe, expect, it } from "vitest";
import { oneGate, startGate, type Gate, type GateOptions } from "./gate.js";

const PUBLIC = "93.184.216.34";
/** As Windows and macOS give them: a computer with IPv6 always has ::1 and a link-local address too. */
const own = {
  lo: [
    { address: "::1", family: "IPv6" },
    { address: "127.0.0.1", family: "IPv4" },
  ],
  eth0: [
    { address: "192.168.1.5", family: "IPv4" },
    { address: "2a00:1:2:3::5", family: "IPv6" },
    { address: "fe80::1%12", family: "IPv6" },
  ],
} as unknown as ReturnType<NonNullable<GateOptions["interfaces"]>>;

const stops: (() => void)[] = [];
afterEach(() => stops.splice(0).forEach((stop) => stop()));

/** A gate in front of an echo server that stands for the internet, and what it connected to. */
async function rig(names: Record<string, string[]>, more: GateOptions = {}): Promise<{ gate: Gate; went: string[]; asked: string[] }> {
  const echo = net.createServer((socket) => socket.on("error", () => undefined).pipe(socket));
  await new Promise<void>((resolve) => echo.listen(0, "127.0.0.1", resolve));
  stops.push(() => echo.close());
  const went: string[] = [];
  const asked: string[] = [];
  const gate = await startGate({
    interfaces: () => own,
    lookupAll: (host, done) => {
      asked.push(host);
      const found = names[host];
      done(
        found ? null : new Error("no such name"),
        (found ?? []).map((address): LookupAddress => ({ address, family: net.isIP(address) })),
      );
    },
    connect: (to) => {
      // The address it was told to use, as the socket would ask for it.
      (to as net.TcpSocketConnectOpts).lookup!(to.host!, { all: true }, (_error, found) =>
        went.push(...(found as LookupAddress[]).map((a) => `${a.address}:${String(to.port)}`)),
      );
      return net.connect((echo.address() as net.AddressInfo).port, "127.0.0.1");
    },
    ...more,
  });
  stops.push(() => gate.close());
  return { gate, went, asked };
}

/** Sends `first` to the gate; gives the answer's first line, and the echo of "hello" when it let us through. */
function ask(gate: Gate, first: string): Promise<{ answer: string; echo: string | null }> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(gate.port, "127.0.0.1", () => socket.write(first));
    let got = "";
    const finish = (echo: string | null): void => {
      socket.destroy();
      resolve({ answer: got.split("\r\n")[0]!, echo });
    };
    socket.on("data", (data) => {
      got += data.toString("latin1");
      if (!got.startsWith("HTTP/1.1 200")) return;
      const after = got.split("\r\n\r\n")[1] ?? "";
      if (after === "hello") finish(after);
      else if (after === "") socket.write("hello");
    });
    socket.on("close", () => finish(null));
    socket.on("error", reject);
  });
}
const tunnel = (gate: Gate, target: string): ReturnType<typeof ask> => ask(gate, `CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`);

describe("the web player's gate", () => {
  it("carries a tunnel to a public site, to the address it checked", async () => {
    const { gate, went } = await rig({ "music.example.com": [PUBLIC] });
    expect(await tunnel(gate, "music.example.com:443")).toEqual({ answer: "HTTP/1.1 200 Connection Established", echo: "hello" });
    expect(went).toEqual([`${PUBLIC}:443`]);
  });

  it("refuses this computer and its network by address or name, without looking them up", async () => {
    const { gate, went, asked } = await rig({});
    for (const target of [
      "127.0.0.1:4777",
      "localhost:80",
      "192.168.1.1:443",
      "10.0.0.1:443",
      "[::1]:443",
      "0x7f000001:80",
      "2130706433:80",
      "router:443",
      "nas.local:443",
      "a.localhost:80",
      "x:y",
      ":443",
    ])
      expect((await tunnel(gate, target)).answer, target).toBe("HTTP/1.1 403 Forbidden");
    expect([...went, ...asked]).toEqual([]);
  });

  it("refuses a public name that answers with an address here, even among public ones", async () => {
    const here = [
      "127.0.0.1",
      "192.168.1.1",
      "10.1.2.3",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "::1",
      "fe80::1",
      "fd00::1",
      "::ffff:127.0.0.1",
      "64:ff9b::7f00:1",
      "2a00:1:2:3::99",
    ];
    const { gate, went } = await rig(Object.fromEntries(here.map((address, i) => [`trick${i}.example.com`, [PUBLIC, address]])));
    for (const [i, address] of here.entries()) expect((await tunnel(gate, `trick${i}.example.com:443`)).answer, address).toBe("HTTP/1.1 403 Forbidden");
    expect(went).toEqual([]);
  });

  it("refuses a plain http request", async () => {
    const { gate, went } = await rig({ "music.example.com": [PUBLIC] });
    for (const line of ["GET http://music.example.com/ HTTP/1.1", "GET http://127.0.0.1:4777/ HTTP/1.1", "POST / HTTP/1.1"])
      expect((await ask(gate, `${line}\r\nHost: music.example.com\r\nConnection: close\r\n\r\n`)).answer).toBe("HTTP/1.1 403 Forbidden");
    expect(went).toEqual([]);
  });

  it("says a name that isn't there can't be reached", async () => {
    const { gate } = await rig({});
    expect((await tunnel(gate, "nobody.example.com:443")).answer).toBe("HTTP/1.1 502 Bad Gateway");
  });

  it("lets nothing out in a test run", async () => {
    const { gate, asked } = await rig({ "music.example.com": [PUBLIC] }, { shut: true });
    expect((await tunnel(gate, "music.example.com:443")).answer).toBe("HTTP/1.1 403 Forbidden");
    expect(asked).toEqual([]);
  });

  it("is started again after a start that failed", async () => {
    let tries = 0;
    const one = oneGate(() => (++tries === 1 ? Promise.reject(new Error("no port")) : startGate()));
    await expect(one.get()).rejects.toThrow("no port");
    const gate = await one.get();
    expect(await one.get()).toBe(gate);
    expect(tries).toBe(2);
    one.close();
  });

  it("drops what it carries when it closes", async () => {
    const { gate } = await rig({ "music.example.com": [PUBLIC] });
    const socket = net.connect(gate.port, "127.0.0.1", () => socket.write("CONNECT music.example.com:443 HTTP/1.1\r\n\r\n"));
    await new Promise((resolve) => socket.once("data", resolve));
    const closed = new Promise((resolve) => socket.once("close", resolve));
    socket.on("error", () => undefined);
    gate.close();
    await closed;
  });
});
