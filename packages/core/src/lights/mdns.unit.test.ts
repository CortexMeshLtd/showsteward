/** The mDNS question and the strict reading of answers, with packets made by hand. No network. */
import { describe, expect, it } from "vitest";
import { mdnsQuery, parseDnsResponse, servicesFrom } from "./mdns.js";

const label = (name: string): Buffer =>
  Buffer.concat([...name.split(".").map((part) => Buffer.concat([Buffer.from([Buffer.byteLength(part)]), Buffer.from(part)])), Buffer.from([0])]);
const pointer = (offset: number): Buffer => Buffer.from([0xc0 | (offset >> 8), offset & 0xff]);
const u16 = (n: number): Buffer => Buffer.from([n >> 8, n & 0xff]);

function header(answers: number, flags = 0x8400, questions = 0, additional = 0): Buffer {
  return Buffer.concat([u16(0), u16(flags), u16(questions), u16(answers), u16(0), u16(additional)]);
}
function record(name: Buffer, type: number, data: Buffer): Buffer {
  return Buffer.concat([name, u16(type), u16(1), Buffer.from([0, 0, 0x11, 0x94]), u16(data.length), data]);
}
const txt = (...entries: string[]): Buffer => Buffer.concat(entries.map((e) => Buffer.concat([Buffer.from([Buffer.byteLength(e)]), Buffer.from(e)])));

/** A bridge's answer as Hue Bridges send it: PTR, then SRV, TXT and A, with names shortened by pointers. */
function bridgeAnswer(): Buffer {
  const head = header(4);
  const service = label("_hue._tcp.local"); // at 12
  const ptr = record(service, 12, Buffer.concat([Buffer.from([20]), Buffer.from("Philips Hue - 1A2B3C"), pointer(12)]));
  const instanceAt = 12 + service.length + 2 + 2 + 4 + 2; // the PTR's data: the instance label, then a pointer
  const srv = record(pointer(instanceAt), 33, Buffer.concat([u16(0), u16(0), u16(443), label("Philips-hue.local")]));
  const hostAt = 12 + ptr.length + 2 + 2 + 2 + 4 + 2 + 6;
  const text = record(pointer(instanceAt), 16, txt("bridgeid=001788FFFE1A2B3C", "modelid=BSB002", "Flag"));
  const a = record(pointer(hostAt), 1, Buffer.from([192, 168, 1, 40]));
  return Buffer.concat([head, ptr, srv, text, a]);
}

describe("mDNS", () => {
  it("asks one PTR question for the service", () => {
    const q = mdnsQuery("_hue._tcp.local");
    expect(q.readUInt16BE(2)).toBe(0); // a question, standard query
    expect(q.readUInt16BE(4)).toBe(1);
    expect(q.subarray(12)).toEqual(Buffer.concat([label("_hue._tcp.local"), Buffer.from([0, 12, 0, 1])]));
    expect(() => mdnsQuery(`${"x".repeat(64)}.local`)).toThrow();
  });

  it("reads a bridge's answer, following pointers, with its TXT keys in lower case", () => {
    const records = parseDnsResponse(bridgeAnswer());
    expect(records.map((r) => r.type)).toEqual([12, 33, 16, 1]);
    expect(records[0]!.data.ptr).toBe("Philips Hue - 1A2B3C._hue._tcp.local");
    expect(records[1]!.name).toBe("Philips Hue - 1A2B3C._hue._tcp.local");
    expect(records[1]!.data).toEqual({ port: 443, target: "Philips-hue.local" });
    expect(records[2]!.data.txt).toEqual({ bridgeid: "001788FFFE1A2B3C", modelid: "BSB002", flag: "" });
    expect(records[3]!).toEqual({ name: "Philips-hue.local", type: 1, data: { address: "192.168.1.40" } });

    expect(servicesFrom(records, "_HUE._tcp.local")).toEqual([
      {
        instance: "Philips Hue - 1A2B3C",
        host: "Philips-hue.local",
        port: 443,
        addresses: ["192.168.1.40"],
        txt: { bridgeid: "001788FFFE1A2B3C", modelid: "BSB002", flag: "" },
      },
    ]);
    // Another service's answer gives nothing for this one.
    expect(servicesFrom(records, "_home-assistant._tcp.local")).toEqual([]);
  });

  it("skips the questions in an answer, and reads a question as nothing", () => {
    const question = label("_hue._tcp.local");
    const withQuestion = Buffer.concat([header(1, 0x8400, 1), question, Buffer.from([0, 12, 0, 1]), record(pointer(12), 1, Buffer.from([10, 0, 0, 5]))]);
    expect(parseDnsResponse(withQuestion)).toEqual([{ name: "_hue._tcp.local", type: 1, data: { address: "10.0.0.5" } }]);
    expect(parseDnsResponse(mdnsQuery("_hue._tcp.local"))).toEqual([]);
  });

  it("drops a malformed packet whole", () => {
    const good = bridgeAnswer();
    expect(() => parseDnsResponse(good.subarray(0, 8))).toThrow(); // shorter than a header
    expect(() => parseDnsResponse(good.subarray(0, good.length - 2))).toThrow(); // the last record cut short
    const looping = Buffer.concat([header(1), pointer(12), u16(1), u16(1), Buffer.from([0, 0, 0, 1]), u16(4), Buffer.from([1, 2, 3, 4])]);
    expect(() => parseDnsResponse(looping)).toThrow(); // a pointer to itself
    const badLabel = Buffer.concat([header(1), Buffer.from([0x80, 0]), u16(1), u16(1), Buffer.from([0, 0, 0, 1]), u16(4), Buffer.from([1, 2, 3, 4])]);
    expect(() => parseDnsResponse(badLabel)).toThrow();
    const tooMany = Buffer.concat([header(3), record(label("a.local"), 1, Buffer.from([1, 2, 3, 4]))]);
    expect(() => parseDnsResponse(tooMany)).toThrow(); // says three records, has one
  });

  it("leaves out a service whose SRV is missing, and keeps each address once", () => {
    const service = label("_hue._tcp.local");
    const ptr = record(service, 12, label("Lone._hue._tcp.local"));
    expect(servicesFrom(parseDnsResponse(Buffer.concat([header(1), ptr])), "_hue._tcp.local")).toEqual([]);

    const srv = record(label("Lone._hue._tcp.local"), 33, Buffer.concat([u16(0), u16(0), u16(8443), label("lone.local")]));
    const a = record(label("lone.local"), 1, Buffer.from([10, 0, 0, 9]));
    const found = servicesFrom(parseDnsResponse(Buffer.concat([header(4), ptr, srv, a, a])), "_hue._tcp.local");
    expect(found).toEqual([{ instance: "Lone", host: "lone.local", port: 8443, addresses: ["10.0.0.9"], txt: {} }]);
  });
});
