import { describe, expect, it } from "vitest";
import { fourthwallSigned, hex, hmacMd5, hmacSha256Base64, md5, patreonSigned, sameText } from "./signatures.js";

const bytes = (text: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(text);
const repeated = (byte: number, length: number): Uint8Array<ArrayBuffer> => new Uint8Array(length).fill(byte);

describe("MD5 and HMAC-MD5, written here so nothing GPL is bundled", () => {
  it("matches RFC 1321's own examples", () => {
    expect(["", "a", "abc", "message digest", "abcdefghijklmnopqrstuvwxyz", "1234567890".repeat(8)].map((text) => hex(md5(bytes(text))))).toEqual([
      "d41d8cd98f00b204e9800998ecf8427e",
      "0cc175b9c0f1b6a831c399e269772661",
      "900150983cd24fb0d6963f7d28e17f72",
      "f96b697d7cb7938d525a2f31aaf161d0",
      "c3fcd3d76192e4007dfb496cca67e13b",
      "57edf4a22be3c955ac49da2e2107b67a",
    ]);
  });

  it("matches RFC 2104's examples, and a key longer than a block", () => {
    expect(hex(hmacMd5(repeated(0x0b, 16), bytes("Hi There")))).toBe("9294727a3638bb1c13f48ef8158bfc9d");
    expect(hex(hmacMd5(bytes("Jefe"), bytes("what do ya want for nothing?")))).toBe("750c783e6ab0b503eaa86e310a5db738");
    expect(hex(hmacMd5(repeated(0xaa, 16), repeated(0xdd, 50)))).toBe("56be34521d144c88dbb8c733f0e8b3f6");
    // RFC 2202, test case 6.
    expect(hex(hmacMd5(repeated(0xaa, 80), bytes("Test Using Larger Than Block-Size Key - Hash Key First")))).toBe("6b1ab7fe4bd7bf8f0b62e6ce61b9d0cd");
  });
});

describe("whether a webhook is signed", () => {
  const body = bytes('{"data":{"id":"1"}}');
  const patreon = hex(hmacMd5(bytes("the secret"), body));

  it("takes Patreon's signature in either case, and nothing without a key or a signature", () => {
    expect(patreonSigned(body, patreon, "the secret")).toBe(true);
    expect(patreonSigned(body, patreon.toUpperCase(), "the secret")).toBe(true);
    expect(patreonSigned(body, patreon, "another secret")).toBe(false);
    expect(patreonSigned(bytes('{"data":{"id":"2"}}'), patreon, "the secret")).toBe(false);
    expect(patreonSigned(body, null, "the secret")).toBe(false);
    expect(patreonSigned(body, patreon, undefined)).toBe(false);
    expect(patreonSigned(body, "", "")).toBe(false);
  });

  it("takes Fourthwall's signature from either header with either key, and nothing without one", async () => {
    const signature = await hmacSha256Base64("app key", body);
    expect(await fourthwallSigned(body, [signature, null], ["webhook key", "app key"])).toBe(true);
    expect(await fourthwallSigned(body, [null, signature], [undefined, "app key"])).toBe(true);
    expect(await fourthwallSigned(body, [signature, signature], ["webhook key", undefined])).toBe(false);
    expect(await fourthwallSigned(body, [null, null], ["app key"])).toBe(false);
    expect(await fourthwallSigned(body, [signature], [])).toBe(false);
    expect(await fourthwallSigned(bytes("{}"), [signature], ["app key"])).toBe(false);
  });

  it("compares text whole, whatever its length", () => {
    expect([sameText("abc", "abc"), sameText("abc", "abd"), sameText("abc", "ab"), sameText("", "")]).toEqual([true, false, false, true]);
  });
});
