// electron-builder configuration for ShowSteward (task 1.11). Used by scripts/package.mjs
// (`pnpm package` at the repo root); see docs/v2/release.md for the whole release process.
import process from "node:process";
import { URL } from "node:url";
import { readFileSync } from "node:fs";
//
// What goes where in an installed copy:
//   resources/app.asar             the window process and the Core (dist/, static/, node_modules/)
//   resources/app.asar.unpacked    native code that cannot load from inside an archive (@napi-rs/keyring)
//   resources/tray-helper/         the tray helper program (apps/tray-helper, release build)
//   resources/mixer-engine/        the mixer's engine (apps/mixer-engine, release build; Windows only)
//   resources/icons/               the window and taskbar icons (assets/brand)
//   resources/built-in-assets/     the sounds and fonts that ship, with the fonts' OFL texts (packages/core/built-in-assets)
//   resources/ffmpeg/              the LGPL FFmpeg build that converts files on import (ffmpeg, ffprobe and, on
//                                  Windows, their DLLs), with LICENSE.txt and SOURCE.txt; staged per architecture
//                                  by scripts/fetch-ffmpeg.mjs from the pins in scripts/ffmpeg-manifest.json
//   resources/tts/                 Read aloud's model folder (decision record 40): pocket/ (Pocket TTS, CC-BY-4.0,
//                                  downloaded by scripts/fetch-pocket-tts.mjs) and voices/ (the clips that come with ShowSteward: Stuart
//                                  Bell, CC0, from packaging/tts-voices), staged in out/tts by scripts/package.mjs
//   resources/THIRD-PARTY-NOTICES.md   licences and source offers for what ships inside (packaging/)
//   resources/LICENSE.md           ShowSteward's own licence, with TRADEMARKS.md (its name and logo policy) beside it,
//                                  both from the repository root; LICENSE.md is also at the top of app.asar,
//                                  beside the package.json whose licence field names it
//   resources/app-update.yml       where to look for updates; only when UPDATE_FEED_URL is set

/**
 * THE update feed: the one place that says where installed copies look for updates.
 *
 * It must be a public location that serves the files electron-builder writes next to the
 * installers (latest.yml, latest-mac.yml, beta.yml, beta-mac.yml, the installers and the Mac
 * zips). Never the private source repository, and never a URL with a token in it.
 *
 * ShowSteward's own Cloudflare R2 bucket, served at dl.showsteward.com (decision record 30). If this
 * were empty the built app would have no feed and its update check would be switched off.
 * SHOWSTEWARD_UPDATE_URL points a copy run from source at another feed (development and tests).
 */
const UPDATE_FEED_URL = "https://dl.showsteward.com";

const brand = "../../assets/brand";

/**
 * Shared animations (S-A13 Export, S-A14 Import): double-clicking a .showsteward-anim file opens
 * ShowSteward on Import with it (src/window/open-file.ts). The extension is PACKAGE_EXTENSION in
 * packages/protocol; it is repeated here because this file is read before anything is built.
 * There is no separate document icon: with no showsteward-anim.ico / .icns in packaging/, electron-builder
 * gives the file the app's own icon ("$appExe,0" on Windows, CFBundleIconFile on a Mac).
 */
const ANIMATION_EXT = "showsteward-anim";
const ANIMATION_TYPE = "ShowSteward animation";
/** The Mac's Uniform Type Identifier for the file, declared (exported) by this app. */
const ANIMATION_UTI = "com.showsteward.animation";

/**
 * The FFmpeg DLLs (Windows) by name, so the signing step signs them too: electron-builder signs
 * every .exe it copies in, but a .dll only when its name matches win.signExts. Named one by one so
 * Electron's own DLLs are left as Electron ships them.
 */
const ffmpegManifest = JSON.parse(readFileSync(new URL("./scripts/ffmpeg-manifest.json", import.meta.url), "utf8"));
const ffmpegDlls = Object.values(ffmpegManifest.builds["win32-x64"]?.files ?? {})
  .map((file) => file.as)
  .filter((name) => name.endsWith(".dll"));

/** sherpa-onnx's Windows libraries (Read aloud), signed like FFmpeg's. */
const SHERPA_DLLS = ["onnxruntime.dll", "onnxruntime_providers_shared.dll", "sherpa-onnx-c-api.dll"];

/** @type {import("electron-builder").Configuration} */
const config = {
  appId: "com.showsteward.app",
  productName: "ShowSteward",
  executableName: "ShowSteward",
  // The licensor (decision record 14, LICENSE.md). Shown in the Windows file properties and the Mac About box.
  copyright: "Copyright © 2026 Cortex Mesh Ltd",
  // The installed package.json is named "showsteward", not the workspace name, so names derived
  // from it stay plain: the updater's download folder is %LOCALAPPDATA%\showsteward-updater.
  // Its licence field names the LICENSE.md put beside it at the top of app.asar (files, below). In the
  // workspace the file is at the repository root, so apps/desktop/package.json points two folders up.
  extraMetadata: { name: "showsteward", license: "SEE LICENSE IN LICENSE.md" },

  directories: {
    output: "out/release",
    buildResources: "packaging",
  },

  // The app folder is apps/desktop itself. Only the compiled code and page files go in; the
  // design-system gallery (a development page), tests, maps, type files and sources stay out.
  // The same exclusions apply to the workspace packages copied into node_modules.
  files: [
    "package.json",
    "dist/**/*",
    "static/**/*",
    "!dist/renderer/gallery{,/**/*}",
    // Packed as the "deck-page" resource instead.
    "!dist/deck-page{,/**/*}",
    "!static/gallery.css",
    "!**/*.test.*",
    "!**/*.map",
    "!**/*.{ts,cts,mts}",
    // Stand-ins for the tests. scripts/check-packed.mjs stops on one that is packed all the same, or that something still needs.
    "!dist/test-control.js",
    "!**/node_modules/@showsteward/*/dist/**/{fake,fakes,fake-*,testing,test-certs,harness,*-harness,*.harness}.js",
    "!**/node_modules/@showsteward/*/dist/**/testing{,/**/*}",
    "!**/node_modules/@showsteward/*/dist/*-fake{,/**/*}",
    "!**/*.tsbuildinfo",
    "!**/node_modules/@showsteward/*/src{,/**/*}",
    "!**/node_modules/@showsteward/*/{README.md,tsconfig.json}",
    "!**/node_modules/@showsteward/core/built-in-assets{,/**/*}",
    "!**/node_modules/**/{CHANGELOG.md,README.md,readme.md}",
    // ShowSteward's own licence, from the repository root, beside the package.json that names it.
    { from: "../..", to: ".", filter: ["LICENSE.md"] },
  ],
  // The window's text is English; Chromium's own strings (menus, dialogs) only need English too.
  electronLanguages: ["en-GB", "en-US"],
  asar: true,
  // Native keychain code is loaded from outside the archive (electron-builder also unpacks
  // .node files by itself; this keeps the whole package together).
  // sherpa-onnx (Read aloud's speech engine) loads its .node file and the ONNX Runtime libraries beside it.
  asarUnpack: ["**/node_modules/@napi-rs/**", "**/node_modules/sherpa-onnx-*/**"],

  extraResources: [
    // Staged by scripts/package.mjs from the cargo build, one folder per architecture.
    { from: "out/tray-helper/${arch}", to: "tray-helper" },
    // The mixer's engine, staged the same way (Windows only).
    ...(process.platform === "win32"
      ? [
          { from: "out/mixer-engine/${arch}", to: "mixer-engine" },
          { from: "out/MIXER-LICENCES.txt", to: "MIXER-LICENCES.txt" },
        ]
      : []),
    // The overlay page OBS loads, built by packages/player/scripts/build-page.mjs.
    { from: "../../packages/player/dist/overlay-page", to: "overlay-page" },
    // The music page: "ShowSteward Music" in OBS and the Listen player. Built by the same script.
    { from: "../../packages/player/dist/music-page", to: "music-page" },
    // The web deck's page (roadmap 11.3), built by scripts/build-window.mjs; the LAN listener serves it.
    { from: "dist/deck-page", to: "deck-page" },
    // The built-in sounds and fonts, their OFL texts and SOURCES.md; the shell tells the Core where (SHOWSTEWARD_BUILT_IN_ASSETS_DIR).
    { from: "../../packages/core/built-in-assets", to: "built-in-assets" },
    { from: `${brand}/showsteward-icon.ico`, to: "icons/showsteward-icon.ico" },
    { from: `${brand}/png`, to: "icons", filter: ["*.png"] },
    // The LGPL FFmpeg for this platform and architecture (${platform} is win32 or darwin), staged by package.mjs.
    { from: "out/ffmpeg/${platform}-${arch}", to: "ffmpeg" },
    // Read aloud's model and voices, staged by package.mjs; the shell tells the Core where (SHOWSTEWARD_TTS_MODELS).
    { from: "out/tts", to: "tts" },
    { from: "packaging/THIRD-PARTY-NOTICES.md", to: "THIRD-PARTY-NOTICES.md" },
    // The texts that file names, and the tray helper's Rust libraries with theirs (made by package.mjs).
    { from: "packaging/licences", to: "licences" },
    { from: "out/TRAY-HELPER-LICENCES.txt", to: "TRAY-HELPER-LICENCES.txt" },
    // ShowSteward's own licence, and the name and logo policy it refers to as "beside this file".
    { from: "../../LICENSE.md", to: "LICENSE.md" },
    { from: "../../TRADEMARKS.md", to: "TRADEMARKS.md" },
  ],

  // Switches set inside Electron's program itself (SEC-07). scripts/check-packed.mjs reads them back.
  electronFuses: {
    // Must stay on: the Core and the assistants' bridge are this same program started with ELECTRON_RUN_AS_NODE=1 (decision record 1).
    runAsNode: true,
    // NODE_OPTIONS, NODE_EXTRA_CA_CERTS and --inspect could put somebody else's code in the running app and its Core. (With
    // ELECTRON_RUN_AS_NODE it is plain Node, which still takes --inspect, and runs whatever file it is given.)
    enableNodeOptionsEnvironmentVariable: false,
    enableNodeCliInspectArguments: false,
    // The app's code comes from app.asar only, and only when it is as it was packed.
    onlyLoadAppFromAsar: true,
    enableEmbeddedAsarIntegrityValidation: true,
    // The web player's sign-ins are encrypted on disk, with a key Windows or the Keychain keeps. Never to be turned off
    // again: the cookies saved with it could then not be read.
    enableCookieEncryption: true,
    // Changing the program undoes Electron's own ad-hoc signature, which an unsigned Apple silicon build needs.
    resetAdHocDarwinSignature: true,
  },
  npmRebuild: false,

  win: {
    target: [{ target: "nsis", arch: ["x64"] }],
    icon: `${brand}/showsteward-icon.ico`,
    // Signed as well as the .exe files, when signing is on: FFmpeg's DLLs (see ffmpegDlls above).
    signExts: [...ffmpegDlls, ...SHERPA_DLLS],
    // Registered per user by the one-click installer (HKCU\Software\Classes, the SHELL_CONTEXT of a
    // per-user install) and removed by the uninstaller. The name is the registry ProgID in the
    // electron-builder this repo uses (so no spaces); the description is what Explorer shows as the type.
    fileAssociations: [{ ext: ANIMATION_EXT, name: "ShowSteward.Animation", description: ANIMATION_TYPE }],
    // SIGNING (Windows): deliberately not configured here, so a build on any computer is
    // unsigned. The packaging workflow (.github/workflows/package.yml) adds Azure Trusted Signing
    // on the command line (-c.win.azureSignOptions.*) only when the Azure secrets are present.
    // electron-builder then signs ShowSteward.exe, the uninstaller, the installer and every .exe
    // copied in as an extra resource (the tray helper). See docs/v2/release.md, "Signing".
  },
  nsis: {
    // Per user, no administrator rights: installs to %LOCALAPPDATA%\Programs\ShowSteward.
    oneClick: true,
    perMachine: false,
    artifactName: "ShowSteward-Setup-${version}.${ext}",
    shortcutName: "ShowSteward",
    uninstallDisplayName: "ShowSteward",
    // Settings, logs and media stay on uninstall; removing them is the user's choice.
    deleteAppDataOnUninstall: false,
  },

  mac: {
    target: [
      { target: "dmg", arch: ["arm64", "x64"] },
      // The zip is what auto-update downloads on a Mac.
      { target: "zip", arch: ["arm64", "x64"] },
    ],
    icon: `${brand}/png/icon-1024.png`,
    category: "public.app-category.video",
    hardenedRuntime: true,
    artifactName: "ShowSteward-${version}-${arch}-mac.${ext}",
    entitlements: "packaging/entitlements.mac.plist",
    entitlementsInherit: "packaging/entitlements.mac.plist",
    // CFBundleDocumentTypes: ShowSteward opens the file (Viewer: it reads it and never writes it back)
    // and is its owner. The exported UTI below tells macOS what the extension is.
    fileAssociations: [{ ext: ANIMATION_EXT, name: ANIMATION_TYPE, role: "Viewer", rank: "Owner" }],
    extendInfo: {
      // S-32 "Make your own voice" records a short clip; macOS shows this when it first asks.
      NSMicrophoneUsageDescription: "ShowSteward records a short clip when you make a Read aloud voice of your own. The recording stays on this Mac.",
      // W-05 asks OBS to quit before its setting is changed, when the streamer asks for that.
      NSAppleEventsUsageDescription: "ShowSteward asks OBS to close, to switch on OBS's remote control or to restart OBS, when you press the button for it.",
      UTExportedTypeDeclarations: [
        {
          UTTypeIdentifier: ANIMATION_UTI,
          UTTypeDescription: ANIMATION_TYPE,
          UTTypeConformsTo: ["public.data", "public.content"],
          UTTypeTagSpecification: { "public.filename-extension": [ANIMATION_EXT] },
        },
      ],
    },
    // SIGNING (Mac): happens when CSC_LINK and CSC_KEY_PASSWORD hold a Developer ID Application
    // certificate; every binary inside the app is signed, the tray helper included.
    // ffmpeg and ffprobe in resources/ffmpeg are signed the same way (with the hardened runtime and
    // entitlementsInherit): they are static Mach-O programs with no libraries of their own. It is
    // notarised when APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD and APPLE_TEAM_ID are also set (the
    // workflow passes -c.mac.notarize=true as well, to say so plainly). Without a certificate the app is unsigned
    // (Apple silicon builds get an ad-hoc signature) and cannot update itself. See
    // docs/v2/release.md, "Signing".
  },
  dmg: {
    artifactName: "ShowSteward-${version}-${arch}.${ext}",
  },

  // Update files (latest.yml and friends) are written only when there is a feed. Every build
  // writes the files for every channel, so a stable release also reaches people on beta.
  publish: UPDATE_FEED_URL ? [{ provider: "generic", url: UPDATE_FEED_URL }] : null,
  generateUpdatesFilesForAllChannels: true,
};

export default config;
