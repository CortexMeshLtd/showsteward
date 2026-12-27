/** A backup's music folders on another computer wait for the streamer (decision 67, "Coming back held"). */
import { describe, expect, it } from "vitest";
import { musicLibraryArea, type MusicLibrarySettings } from "./area.js";

const folder = (id: string, name: string, more: object = {}) => ({ id, provider: "local", name, label: "stream", note: "", ...more });
const read = (...sources: object[]): MusicLibrarySettings => musicLibraryArea.parse({ sources, folderLabels: [], starterMusic: true });

describe("music folders out of a backup", () => {
  it("holds one on another computer unless this PC already uses it, whatever the file says about it", () => {
    const now = read(folder("local/n", "\\\\nas\\music"), folder("local/w", "\\\\old-nas\\music", { held: true }));
    const arrived = musicLibraryArea.fromBackup!(
      read(
        folder("local/a", "\\\\192.0.2.1\\music"),
        folder("local/b", "//evil.example/music", { held: false }),
        folder("local/c", "\\\\NAS\\Music\\", { held: true }),
        folder("local/d", "\\\\old-nas\\music"),
        folder("local/e", "D:\\Music"),
      ),
      now,
    );
    expect(arrived.sources.map((s) => [s.id, s.held ?? false])).toEqual([
      ["local/a", true],
      ["local/b", true],
      ["local/c", false],
      ["local/d", true],
      ["local/e", false],
    ]);
  });
});
