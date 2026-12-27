/**
 * The bridge (window.showsteward) for React components. All data comes through it; nothing in
 * the window talks to the Core directly.
 *
 *   const bridge = useBridge();               then bridge.request("commands.list", {})
 *   const obs = useTopic("obs.state");        the topic's latest payload, or null before the first
 */
import { createContext, useContext, useEffect, useState } from "react";
import type { AppContract, TopicPayload } from "@showsteward/protocol";
import type { BridgeError, BridgeTopic, ShowStewardBridge } from "../bridge/api.js";

declare global {
  interface Window {
    /** As the preload exposes it; pages use pageBridge(window.showsteward). */
    readonly showsteward: ShowStewardBridge;
  }
}

/**
 * A failed call as the page should see it: an Error with the bridge's `code` ("forbidden",
 * "not_found"…). The preload rejects with a plain { name, message, code } object, because the
 * context bridge would copy an Error with its message only (preload.cts failure()).
 */
export function asBridgeError(err: unknown): unknown {
  if (err instanceof Error || typeof err !== "object" || err === null) return err;
  const { message, code } = err as { message?: unknown; code?: unknown };
  if (typeof message !== "string" || typeof code !== "string") return err;
  const error = new Error(message) as BridgeError;
  error.code = code;
  return error;
}

/** The preload's bridge with every failure turned back into an Error with its code (asBridgeError). */
export function pageBridge(exposed: ShowStewardBridge): ShowStewardBridge {
  const fix = <R,>(call: Promise<R>): Promise<R> =>
    call.catch((err: unknown) => {
      throw asBridgeError(err);
    });
  const { updates, windows, files, packages, themes, looks, lookPreview, music, webPlayer, appPages, modViewWindows } = exposed;
  return {
    ...exposed,
    request: (method, params) => fix(exposed.request(method, params)),
    updates: { ...updates, run: (action) => fix(updates.run(action)) },
    windows: {
      ...windows,
      open: (target, route) => fix(windows.open(target, route)),
      setCompact: (on) => fix(windows.setCompact(on)),
      openExtra: (id, editing) => fix(windows.openExtra(id, editing)),
    },
    files: { pick: (kind) => fix(files.pick(kind)), dropped: (list) => fix(files.dropped(list)) },
    packages: {
      open: () => fix(packages.open()),
      save: (options, fileName) => fix(packages.save(options, fileName)),
      showFolder: () => fix(packages.showFolder()),
      given: () => fix(packages.given()),
      openPack: () => fix(packages.openPack()),
      savePack: (options, fileName) => fix(packages.savePack(options, fileName)),
    },
    themes: {
      exportFile: (id, options) => fix(themes.exportFile(id, options)),
      saveCopy: (id, kind, looks) => fix(themes.saveCopy(id, kind, looks)),
      makePage: (page) => fix(themes.makePage(page)),
      openPage: (file) => fix(themes.openPage(file)),
      showFile: (file) => fix(themes.showFile(file)),
      pagePicture: (id, looks) => fix(themes.pagePicture(id, looks)),
    },
    looks: {
      exportFile: (id) => fix(looks.exportFile(id)),
      saveCopy: (id) => fix(looks.saveCopy(id)),
      showFile: (file) => fix(looks.showFile(file)),
    },
    music: {
      addFolder: (options) => fix(music.addFolder(options)),
      chooseFolder: () => fix(music.chooseFolder()),
      addFolderAt: (folder, options) => fix(music.addFolderAt(folder, options)),
      findFolder: (group) => fix(music.findFolder(group)),
      findFile: (group) => fix(music.findFile(group)),
      useSuggestion: (group) => fix(music.useSuggestion(group)),
      importPlaylist: () => fix(music.importPlaylist()),
      exportPlaylist: (id) => fix(music.exportPlaylist(id)),
      openFolder: (source, path) => fix(music.openFolder(source, path)),
      outputDevices: () => fix(music.outputDevices()),
      onOutputDevicesChange: (listener) => music.onOutputDevicesChange(listener),
    },
    lookPreview: { ...lookPreview, arrange: (sheet) => fix(lookPreview.arrange(sheet)) },
    webPlayer: {
      ...webPlayer,
      state: () => fix(webPlayer.state()),
      open: (site) => fix(webPlayer.open(site)),
      run: (action) => fix(webPlayer.run(action)),
      clearSignIn: (site) => fix(webPlayer.clearSignIn(site)),
    },
    appPages: {
      about: () => fix(appPages.about()),
      notices: () => fix(appPages.notices()),
      openLink: (link) => fix(appPages.openLink(link)),
      open: (what) => fix(appPages.open(what)),
      startup: () => fix(appPages.startup()),
      setStartup: (on) => fix(appPages.setStartup(on)),
      saveBundle: () => fix(appPages.saveBundle()),
      showBundle: () => fix(appPages.showBundle()),
      exportProfile: (choice) => fix(appPages.exportProfile(choice)),
      pickProfile: () => fix(appPages.pickProfile()),
      importProfile: (viewers, shared) => fix(appPages.importProfile(viewers, shared)),
      saveNotices: () => fix(appPages.saveNotices()),
      openSite: (id) => fix(appPages.openSite(id)),
      saveImportList: (session) => fix(appPages.saveImportList(session)),
      saveQuotes: () => fix(appPages.saveQuotes()),
      saveGiveaways: () => fix(appPages.saveGiveaways()),
      signInHomeAssistant: (address) => fix(appPages.signInHomeAssistant(address)),
      chooseBackupFolder: () => fix(appPages.chooseBackupFolder()),
      pickBackup: (found) => fix(appPages.pickBackup(found)),
    },
    modViewWindows: {
      open: (channel) => fix(modViewWindows.open(channel)),
      closeAll: () => fix(modViewWindows.closeAll()),
    },
  };
}

export const BridgeContext = createContext<ShowStewardBridge | null>(null);

export function useBridge(): ShowStewardBridge {
  const bridge = useContext(BridgeContext);
  if (!bridge) throw new Error("useBridge() needs a <BridgeContext.Provider> above it");
  return bridge;
}

/**
 * Follows a topic while the component is on screen and returns its latest payload (null until the
 * first arrives). A topic with a current state sends it first, to every listener, and again when the
 * background service comes back, so nothing has to be asked for as well. For topics the whole window needs
 * from the start (so nothing is missed while another screen shows), subscribe in app.tsx instead.
 */
export function useTopic<T extends BridgeTopic>(topic: T): TopicPayload<AppContract, T> | null {
  const bridge = useBridge();
  const [payload, setPayload] = useState<TopicPayload<AppContract, T> | null>(null);
  useEffect(() => bridge.subscribe(topic, setPayload), [bridge, topic]);
  return payload;
}
