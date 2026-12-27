/** Who may reach the web deck: the home network only, by the listener's own names and origin. */
import { describe, expect, it } from "vitest";
import { hostAllowed, isHomeAddress, lanAddresses, originAllowed } from "./access.js";

describe("who may reach the Remote API", () => {
  it("lets in this PC and the home network, never the internet", () => {
    for (const home of [
      "127.0.0.1",
      "::1",
      "10.0.0.5",
      "172.16.0.1",
      "172.31.255.1",
      "192.168.1.20",
      "169.254.3.4",
      "::ffff:192.168.1.20",
      "fe80::1",
      "fd00::5",
    ])
      expect(isHomeAddress(home), home).toBe(true);
    for (const away of ["8.8.8.8", "172.32.0.1", "100.64.0.1", "::ffff:8.8.8.8", "2001:db8::1", "", undefined])
      expect(isHomeAddress(away), String(away)).toBe(false);
  });

  it("takes only its own Host and Origin, and offers only this PC's home addresses for the QR code", () => {
    expect(hostAllowed("192.168.1.20:8320", 8320, ["127.0.0.1", "192.168.1.20"])).toBe(true);
    expect(hostAllowed("evil.example:8320", 8320, ["127.0.0.1"])).toBe(false);
    expect(hostAllowed("192.168.1.20", 8320, ["192.168.1.20"])).toBe(false);
    expect(originAllowed(undefined, "192.168.1.20:8320")).toBe(true);
    expect(originAllowed("http://192.168.1.20:8320", "192.168.1.20:8320")).toBe(true);
    expect(originAllowed("null", "192.168.1.20:8320")).toBe(false);
    expect(
      lanAddresses({
        lo: [{ address: "127.0.0.1", family: "IPv4", internal: true }],
        wifi: [
          { address: "192.168.1.20", family: "IPv4", internal: false },
          { address: "fe80::1", family: "IPv6", internal: false },
        ],
        vpn: [{ address: "100.64.0.9", family: "IPv4", internal: false }],
      }),
    ).toEqual(["192.168.1.20"]);
  });
});
