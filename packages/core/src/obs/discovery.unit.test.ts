import { describe, expect, it } from "vitest";
import { discoverObsServer, obsConfigCandidates, obsLocationsFromEnv, type ObsConfigFiles } from "./discovery.js";

const files = (map: Record<string, string>, dirs: Record<string, string[]> = {}): ObsConfigFiles => ({
  readText: (f) => Promise.resolve(map[f] ?? null),
  listDir: (d) => Promise.resolve(dirs[d] ?? []),
});

const config = JSON.stringify({
  alerts_enabled: false,
  auth_required: true,
  first_load: false,
  server_enabled: true,
  server_password: "s3cret-pw",
  server_port: 4466,
});

describe("obs discovery", () => {
  it("looks in the portable, standard and Store places on Windows, and the standard places on macOS and Linux", async () => {
    const win = obsLocationsFromEnv({ APPDATA: "C:\\Users\\s\\AppData\\Roaming", LOCALAPPDATA: "C:\\Users\\s\\AppData\\Local" }, "win32", "C:\\Users\\s");
    const store = files({}, { "C:\\Users\\s\\AppData\\Local\\Packages": ["Microsoft.Windows.Photos_8wekyb3d8bbwe", "OBSProject.OBSStudio_abc123"] });
    expect(await obsConfigCandidates(win, store, [{ exe: "D:\\OBS Portable\\bin\\64bit\\obs64.exe", args: ["-p"] }])).toEqual([
      { install: "portable", file: "D:\\OBS Portable\\config\\obs-studio\\plugin_config\\obs-websocket\\config.json" },
      { install: "standard", file: "C:\\Users\\s\\AppData\\Roaming\\obs-studio\\plugin_config\\obs-websocket\\config.json" },
      {
        install: "store",
        file: "C:\\Users\\s\\AppData\\Local\\Packages\\OBSProject.OBSStudio_abc123\\LocalCache\\Roaming\\obs-studio\\plugin_config\\obs-websocket\\config.json",
      },
    ]);
    // Settings beside an OBS that is neither started nor marked as portable are left over from when it was.
    const beside = async (marks: string[]): Promise<string[]> => {
      const listing = files({}, { "D:\\OBS": ["bin", "config", ...marks] });
      return (await obsConfigCandidates(win, listing, [{ exe: "D:\\OBS\\bin\\64bit\\obs64.exe", args: [] }])).map((c) => c.install);
    };
    expect(await beside([])).toEqual(["standard"]);
    expect(await beside(["Portable_Mode.txt"])).toEqual(["portable", "standard"]);
    expect((await obsConfigCandidates(obsLocationsFromEnv({}, "darwin", "/Users/s"), files({}))).map((c) => c.file)).toEqual([
      "/Users/s/Library/Application Support/obs-studio/plugin_config/obs-websocket/config.json",
    ]);
    expect((await obsConfigCandidates(obsLocationsFromEnv({}, "linux", "/home/s"), files({}))).map((c) => c.file)).toEqual([
      "/home/s/.config/obs-studio/plugin_config/obs-websocket/config.json",
      "/home/s/.var/app/com.obsproject.Studio/config/obs-studio/plugin_config/obs-websocket/config.json",
    ]);
  });

  it("reads the first settings file found, registers the password as a secret, and reports nothing found otherwise", async () => {
    const mac = obsLocationsFromEnv({}, "darwin", "/Users/s");
    const file = "/Users/s/Library/Application Support/obs-studio/plugin_config/obs-websocket/config.json";
    const secrets: string[] = [];
    expect(await discoverObsServer(mac, files({ [file]: `\uFEFF${config}` }), (v) => secrets.push(v))).toEqual({
      found: true,
      install: "standard",
      file,
      enabled: true,
      port: 4466,
      authRequired: true,
      password: "s3cret-pw",
    });
    expect(secrets).toEqual(["s3cret-pw"]);
    expect(await discoverObsServer(mac, files({ [file]: "not json" }), () => {})).toMatchObject({ found: false, port: null, password: null });
  });
});
