import { describe, expect, it } from "vitest";
import { ipcEndpoint } from "./endpoint.js";

describe("IPC endpoint", () => {
  it("gives each user and each data root its own short endpoint", () => {
    const win = (dataRoot: string, user = "HOME\\ann") => ipcEndpoint({ dataRoot, platform: "win32", user });
    expect(win("C:\\Users\\ann\\AppData\\Roaming\\ShowSteward")).toMatch(/^\\\\\.\\pipe\\showsteward-[0-9a-f]{20}$/);
    expect(win("c:\\users\\ann\\appdata\\roaming\\showsteward\\")).toBe(win("C:\\Users\\ann\\AppData\\Roaming\\ShowSteward"));
    expect(win("C:\\dev\\data")).not.toBe(win("C:\\Users\\ann\\AppData\\Roaming\\ShowSteward"));
    expect(win("C:\\dev\\data", "HOME\\bob")).not.toBe(win("C:\\dev\\data"));

    const unix = ipcEndpoint({ dataRoot: "/home/ann/.config/ShowSteward", platform: "linux", user: "1000", runtimeDir: "/run/user/1000/showsteward" });
    expect(unix).toMatch(/^\/run\/user\/1000\/showsteward\/[0-9a-f]{20}\.sock$/);
    expect(unix.length).toBeLessThan(104); // macOS socket path limit
  });
});
