import { describe, expect, it } from "vitest";
import { isFarAway } from "./network-files.js";

describe("files on another computer (SEC2-2)", () => {
  it.each([
    "C:\\Stream\\logo.png",
    "Z:\\logo.png",
    "\\\\?\\C:\\Stream\\logo.png",
    "\\\\NAS\\stream\\logo.png",
    "//nas-2/stream/logo.png",
    "\\\\192.168.1.20\\stream\\logo.png",
    "\\\\172.20.0.4\\stream\\logo.png",
    "\\\\nas.local\\stream\\logo.png",
    "\\\\?\\UNC\\nas\\stream\\logo.png",
  ])("%s is on this PC or the streamer's own network", (file) => {
    expect(isFarAway(file, "win32")).toBe(false);
  });

  it.each([
    "\\\\somebody.example\\share\\logo.png",
    "//somebody.example/share/logo.png",
    "\\/somebody.example\\share\\logo.png",
    "\\\\?\\UNC\\somebody.example\\share\\logo.png",
    "\\??\\UNC\\somebody.example\\share\\logo.png",
    "\\\\.\\GLOBALROOT\\Device\\Mup\\somebody.example\\share\\logo.png",
    "\\\\somebody.example@SSL\\dav\\logo.png",
    "\\\\81.2.69.160\\share\\logo.png",
    "\\\\172.32.0.4\\share\\logo.png",
    "\\\\010.0.0.1\\share\\logo.png",
    "\\\\1359102368\\share\\logo.png",
    "\\\\0x510245a0\\share\\logo.png",
    "\\\\nas.local.somebody.example\\share\\logo.png",
  ])("%s is not", (file) => {
    expect(isFarAway(file, "win32")).toBe(true);
  });

  it("a path on a Mac or Linux names no server", () => {
    expect(isFarAway("//somebody.example/logo.png", "darwin")).toBe(false);
  });
});
