/* global process, console */
// `pnpm build:loupedeck`: builds the Loupedeck plugin, runs its tests, and packs and checks the
// .lplug4 file the streamer installs by double-clicking. Needs the .NET 10 SDK, the Logi Plugin
// Service (for PluginApi.dll) and LogiPluginTool (`dotnet tool install --global LogiPluginTool`),
// so it is not part of `pnpm build` or `pnpm test`.
//
// It never installs anything into the Loupedeck software: no .link file in the Logi Plugin
// Service's Plugins folder, no reload, no `logiplugintool install`.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { keepForRelease } from "./release.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const pluginRoot = path.resolve(here, "..");
const buildDir = path.join(pluginRoot, "build");
const packageDir = path.join(buildDir, "plugin");

const pluginApi =
  process.platform === "win32"
    ? "C:\\Program Files\\Logi\\LogiPluginService\\PluginApi.dll"
    : "/Applications/Utilities/LogiPluginService.app/Contents/MonoBundle/PluginApi.dll";
if (!fs.existsSync(pluginApi)) {
  console.error(`The Logi Plugin Service isn't installed here (no ${pluginApi}). Install the Loupedeck software or Logi Options+ first.`);
  process.exit(1);
}

const run = (command, args) => {
  console.log(`> ${command} ${args.join(" ")}`);
  execFileSync(command, args, { cwd: pluginRoot, stdio: "inherit" });
};

// 1. The app's icons, as the keys draw them.
run(process.execPath, [path.join(here, "generate-icons.mjs")]);

// 2. The plugin, into build/plugin (bin/ and metadata/), from a clean folder so nothing stale is packed.
fs.rmSync(packageDir, { recursive: true, force: true });
run("dotnet", ["build", "src/ShowStewardPlugin.csproj", "--configuration", "Release", "--nologo"]);
if (fs.existsSync(path.join(packageDir, "bin", "PluginApi.dll"))) throw new Error("PluginApi.dll was copied into the package: it must never be shipped.");

// 3. Its tests.
run("dotnet", ["build", "tests/PluginTests.csproj", "--configuration", "Release", "--nologo"]);
run("dotnet", [path.join(buildDir, "tests", "ShowStewardPluginTests.dll")]);

// 4. The .lplug4 file, named as Logitech recommends (name_version), and Logitech's checks on it.
const yaml = fs.readFileSync(path.join(packageDir, "metadata", "LoupedeckPackage.yaml"), "utf8");
const version = /^version:\s*(\S+)/m.exec(yaml)?.[1] ?? "0";
const lplug4 = path.join(buildDir, `ShowSteward_${version.replaceAll(".", "_")}.lplug4`);
fs.rmSync(lplug4, { force: true });
run("logiplugintool", ["pack", packageDir, lplug4]);
run("logiplugintool", ["verify", lplug4]);

// 5. The copy a release ships, kept in the repository (release.mjs).
keepForRelease(lplug4);
console.log(`\nThe plugin is ready: ${path.relative(process.cwd(), lplug4)}. Double-click it to install it.`);
