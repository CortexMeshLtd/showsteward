/** S-60: what kind of drive a backup folder is on, without a native module (backups/drive.ts). */
import { describe, expect, it } from "vitest";
import { createDriveLookup, DRIVE_KEPT_MS, driveLetterOf, driveTypeKind, mountKind, type Run } from "./drive.js";

describe("driveTypeKind", () => {
  it("reads Win32_LogicalDisk's DriveType, and anything else is not known, never local", () => {
    expect(driveTypeKind("2\r\n")).toBe("removable");
    expect(driveTypeKind("4\r\n")).toBe("network");
    expect(driveTypeKind("3\r\n")).toBe("local");
    expect(driveTypeKind("")).toBe("unknown");
    expect(driveTypeKind("0")).toBe("unknown");
    expect(driveTypeKind("Get-CimInstance : Access denied")).toBe("unknown");
  });
});

describe("mountKind", () => {
  const mac = [
    "/dev/disk3s1s1 on / (apfs, sealed, local, read-only, journaled)",
    "/dev/disk3s5 on /System/Volumes/Data (apfs, local, journaled, nobrowse)",
    "/dev/disk5s1 on /Volumes/USB STICK (msdos, local, nodev, nosuid, noowners)",
    "//sam@nas._smb._tcp.local/Backups on /Volumes/Backups (smbfs, nodev, nosuid, mounted by sam)",
  ].join("\n");
  it("tells a Mac's other volumes and network shares from the boot volume", () => {
    expect(mountKind(mac, "/Volumes/USB STICK/ShowSteward backups")).toBe("removable");
    expect(mountKind(mac, "/Volumes/Backups/ShowSteward")).toBe("network");
    expect(mountKind(mac, "/System/Volumes/Data/Users/sam/Documents")).toBe("local");
    expect(mountKind(mac, "/Users/sam/Documents")).toBe("local");
  });
  it("reads Linux's list too, and says it can't tell from an empty one", () => {
    const linux = ["/dev/sda1 on / type ext4 (rw,relatime)", "/dev/sdb1 on /run/media/sam/USB type vfat (rw)", "nas:/b on /mnt/nas type nfs4 (rw)"].join("\n");
    expect(mountKind(linux, "/run/media/sam/USB/backups")).toBe("removable");
    expect(mountKind(linux, "/mnt/nas/backups")).toBe("network");
    expect(mountKind(linux, "/home/sam")).toBe("local");
    expect(mountKind("", "/home/sam")).toBe("unknown");
  });
});

describe("createDriveLookup", () => {
  it("asks PowerShell about the drive letter only, keeps a good answer a while, and asks again after it couldn't tell", async () => {
    const asked: string[][] = [];
    const answers = ["", "2"];
    const run: Run = (file, args) => {
      asked.push([file, ...args]);
      const next = answers.shift();
      return next === undefined ? Promise.reject(new Error("timed out")) : Promise.resolve(next);
    };
    let now = 0;
    const lookup = createDriveLookup({ platform: "win32", run, now: () => now });
    expect(await lookup("e:\\ShowSteward backups")).toBe("unknown");
    expect(await lookup("E:\\ShowSteward backups")).toBe("removable");
    expect(await lookup("E:\\Other")).toBe("removable");
    expect(asked).toHaveLength(2);
    expect(asked[0]![0]).toMatch(/^[A-Z]:\\Windows\\System32\\WindowsPowerShell\\v1\.0\\powershell\.exe$/i);
    expect(asked[0]!.at(-1)).toBe(`(Get-CimInstance -ClassName Win32_LogicalDisk -Filter "DeviceID='E:'").DriveType`);
    now += DRIVE_KEPT_MS;
    // Asked again once the answer is old; PowerShell failing is "couldn't tell", not local.
    expect(await lookup("E:\\ShowSteward backups")).toBe("unknown");
    expect(asked).toHaveLength(3);
  });
  it("never asks about a path with no drive letter", async () => {
    const lookup = createDriveLookup({ platform: "win32", run: () => Promise.reject(new Error("not asked")) });
    expect(await lookup("\\\\server\\share")).toBe("unknown");
    expect(driveLetterOf("z:\\x")).toBe("Z:");
    expect(driveLetterOf("\\\\server\\share")).toBeNull();
  });
});
