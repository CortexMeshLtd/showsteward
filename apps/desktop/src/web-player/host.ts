/**
 * The web player in the window process (S-M17, decision record 50): one site at a time in its panel
 * (panel.ts), its sound on the way to the music pages (sound-host.ts), and its only way out (gate.ts).
 *
 * The Core decides: whether it is on, which sites there are, and who gets the sound (`webPlayer.state`
 * and `webPlayer.links`). This says back what is open and whether it sounds, every few seconds, and
 * nothing of the page.
 *
 * It plays on when the streamer goes to another page or closes the Studio: this process stays while it
 * does (`holding`). Silent with nobody looking for IDLE_MS, the site is closed.
 */
import { BrowserWindow, type WebContents } from "electron";
import type { IpcClient } from "@showsteward/core/ipc-client";
import type { AppContract, WebPlayerState, WebSoundLinks } from "@showsteward/protocol";
import type { BridgeResponse } from "../bridge/api.js";
import { handle, handleState, listen, refuse, stopHandling } from "../bridge/trusted.js";
import { WEB_PANEL_ACTIONS, WEB_PLAYER_CHANNELS, type WebPanelAction, type WebPanelState } from "../bridge/web-player-api.js";
import type { AppFileRoots } from "../window/policy.js";
import { oneGate, startGate, type GateOptions } from "./gate.js";
import { parsePlacement, type Placement } from "./guards.js";
import { clearLeftovers } from "./leftovers.js";
import { watchMedia } from "./media-watch.js";
import { createPanel, type Panel } from "./panel.js";
import { HEARD_WITHIN_MS } from "./session-holder.js";
import { clearSite, siteSession } from "./site-session.js";
import { createSiteList } from "./site-list.js";
import { createSoundHost, type SoundHost } from "./sound-host.js";
import type { Withdrawn } from "./withdrawn.js";

/** The Core takes 15 seconds of silence for this process having gone. */
const REPORT_MS = 5_000;
export const IDLE_MS = 20 * 60_000;
/** With the Core gone nobody can say who may have the sound, so after this nobody gets it. */
const ALONE_MS = 10_000;

export interface WebPlayerHostOptions {
  client: IpcClient<AppContract>;
  roots: AppFileRoots;
  /** Where Electron keeps the sites' sessions: its session data folder's "Partitions". */
  partitions: string;
  /** Tests only (webPlayerTestOrigin). */
  testOrigin: string | null;
  /** A test's data folder: nothing is let out to the internet (webPlayerInTests). */
  shut: boolean;
  /** Tests only: the made-up internet that the gate lets out to. */
  internet?: Pick<GateOptions, "lookupAll" | "interfaces" | "connect">;
  hidden: boolean;
  openExternal: (url: string) => void;
  /** Reads which presets were withdrawn; null when this copy has no update feed. Asked when a site is opened. */
  withdrawn: (() => Promise<Withdrawn | null>) | null;
  /** Started or stopped needing this process with no window open. */
  onHolding: (holding: boolean) => void;
  log: (message: string, error?: unknown) => void;
}

export interface WebPlayerHost {
  /** It plays, or did a moment ago: the process stays with no window open. */
  holding(): boolean;
  /** The panel and its sound go at once. */
  close(): void;
  stop(): void;
}

interface Open {
  readonly site: string;
  readonly panel: Panel;
  readonly sound: SoundHost;
  lastHeard: number;
}

const NOTHING: WebPanelState = { site: null, address: "", loading: false, canGoBack: false, refused: null, failed: null };

export function startWebPlayerHost(options: WebPlayerHostOptions): WebPlayerHost {
  const { client } = options;
  let core: WebPlayerState | null = null;
  const sites = createSiteList();
  let links: WebSoundLinks["links"] = [];
  let open: Open | null = null;
  const gate = oneGate(() => startGate({ ...options.internet, log: options.log, shut: options.shut }));
  /** Numbers each opening: one still getting ready when another was asked for, or all was closed, gives way. */
  let turn = 0;
  let placedBy: WebContents | null = null;
  let heldBefore = false;
  let alone: ReturnType<typeof setTimeout> | undefined;
  let settling: ReturnType<typeof setTimeout> | undefined;
  let ticker: ReturnType<typeof setInterval> | undefined;
  let withdrawnAsked = false;
  let swept = false;
  let reported = "";
  let stopped = false;
  const pages = new Set<WebContents>();

  const panelState = (): WebPanelState => (open ? { site: open.site, ...open.panel.state() } : NOTHING);
  const tellPages = (): void => {
    const state = panelState();
    for (const contents of pages) if (!contents.isDestroyed()) contents.send(WEB_PLAYER_CHANNELS.changed, state);
  };

  function report(always = false, withdrawn?: Withdrawn): void {
    const now = {
      open: open?.site ?? null,
      audible: open?.panel.audible() ?? false,
      problem: open?.panel.state().failed ?? null,
      session: open ? media.holder(open.panel.contents) : ("other" as const),
      ...(open ? { pageTitle: open.panel.title().trim().slice(0, 300) } : {}),
    };
    const text = JSON.stringify(now);
    if (!always && text === reported && !withdrawn) return;
    reported = text;
    if (client.state !== "connected") return;
    client.request("webPlayer.report", { ...now, ...(withdrawn ? { withdrawn } : {}) }, { timeoutMs: 3_000 }).catch(() => (reported = ""));
  }

  // From the start: who played last, before a site was opened, counts too.
  const media = watchMedia(() => {
    if (!open) return;
    report();
    // Time alone settles whose it is, a moment after a page started or stopped.
    clearTimeout(settling);
    settling = setTimeout(() => open && report(), HEARD_WITHIN_MS + 100);
  });

  const holding = (): boolean => open !== null && Date.now() - open.lastHeard < IDLE_MS && open.lastHeard > 0;
  function checkHolding(): void {
    const now = holding();
    if (now === heldBefore) return;
    heldBefore = now;
    options.onHolding(now);
  }

  function tick(): void {
    if (!open) return;
    const now = Date.now();
    if (open.panel.audible()) open.lastHeard = now;
    else if (!open.panel.window() && now - Math.max(open.lastHeard, openedAt) > IDLE_MS) return close();
    report(true);
    checkHolding();
  }
  let openedAt = 0;

  /** `replaced`: another site opens in its place, so the page is not told there is none. */
  function close(replaced = false): void {
    turn++;
    const was = open;
    open = null;
    clearInterval(ticker);
    if (was) {
      was.sound.stop();
      was.panel.close();
      report();
      if (!replaced) tellPages();
    }
    checkHolding();
  }

  async function openSite(id: string): Promise<BridgeResponse> {
    if (!core) {
      core = await client.request("webPlayer.get", {});
      sites.take(core, null);
    }
    if (!core.on) return refuse("unavailable", "The web player is switched off. Turn it on in Sources.");
    const site = core.sites.find((s) => s.id === id);
    if (!site) return refuse("not_found", "That site is not there any more.");
    if (site.withdrawn !== null) return refuse("unavailable", site.withdrawn);
    if (open?.site === id) return { ok: true, result: panelState() };
    close(true);
    const mine = ++turn;
    const session = await siteSession(id, {
      gatePort: (await gate.get()).port,
      testOrigin: options.testOrigin,
      onRefused: (contents, why) => open?.panel.refused(contents, why),
      onAnswered: (contents) => open?.panel.answered(contents),
      log: options.log,
    });
    if (mine !== turn) return { ok: true, result: panelState() };
    const panel = createPanel({
      session,
      home: site.url,
      testOrigin: options.testOrigin,
      hidden: options.hidden,
      openOutside: options.openExternal,
      onChange: () => {
        report();
        tellPages();
      },
      onAudible: () => {
        if (open && open.panel.audible()) open.lastHeard = Date.now();
        report();
        checkHolding();
      },
      log: options.log,
    });
    const sound = createSoundHost({
      roots: options.roots,
      onOffer: (link, key, sdp) => void client.request("webPlayer.linkOffer", { id: link, key, sdp }, { timeoutMs: 3_000 }).catch(() => undefined),
      onTaking: (taking) => panel.silence(!taking),
      log: options.log,
    });
    open = { site: id, panel, sound, lastHeard: 0 };
    openedAt = Date.now();
    ticker = setInterval(tick, REPORT_MS);
    sound.links(links);
    report(true);
    tellPages();
    // Its sound is taken before the site is there, so not a moment of it goes to the speakers.
    await sound.take(panel.contents);
    if (mine === turn) panel.load();
    if (!withdrawnAsked && options.withdrawn) {
      withdrawnAsked = true;
      void options.withdrawn().then((list) => list && report(true, list));
    }
    return { ok: true, result: panelState() };
  }

  const unsubscribe = [
    client.subscribe("webPlayer.state", (state) => {
      core = state;
      const { close: closes, gone } = sites.take(state, open?.site ?? null);
      if (closes) close();
      // A site taken away leaves nothing behind.
      const uncleared = (error: unknown): void => options.log("A removed site's data was not cleared", error);
      if (!swept && !state.sitesUnread) {
        swept = true;
        void clearLeftovers(
          options.partitions,
          state.sites.map((s) => s.id),
        ).catch(uncleared);
      }
      for (const id of gone) clearSite(id).catch(uncleared);
    }),
    client.subscribe("webPlayer.links", (state) => {
      links = state.links;
      open?.sound.links(links);
    }),
    client.onStateChange((state) => {
      clearTimeout(alone);
      if (state === "connected") {
        reported = "";
        if (open) report(true);
        return;
      }
      alone = setTimeout(() => {
        links = [];
        open?.sound.links(links);
      }, ALONE_MS);
    }),
  ];

  // ---- The page's end ----

  function watch(contents: WebContents): void {
    if (pages.has(contents)) return;
    pages.add(contents);
    // A reload, or the window closing: the page that laid the panel is gone, and the panel goes on without it.
    const left = (): void => {
      if (placedBy === contents) lay(contents, null);
    };
    contents.on("did-start-navigation", (details) => {
      if (details.isMainFrame && !details.isSameDocument) left();
    });
    const win = BrowserWindow.fromWebContents(contents);
    win?.once("closed", () => {
      pages.delete(contents);
      left();
    });
  }

  function lay(contents: WebContents, placement: Placement | null): void {
    if (placement === null) {
      if (placedBy !== contents) return; // another page has it by now
      placedBy = null;
      open?.panel.place(null, null, 1);
      return;
    }
    const win = contents.isDestroyed() ? null : BrowserWindow.fromWebContents(contents);
    if (!win || !open) return;
    placedBy = contents;
    open.panel.place(win, placement, contents.getZoomFactor());
  }

  handleState<WebPanelState>(WEB_PLAYER_CHANNELS.state, NOTHING, (event) => {
    watch(event.sender);
    return panelState();
  });
  handle(WEB_PLAYER_CHANNELS.open, async (event, site) => {
    watch(event.sender);
    return typeof site === "string" ? openSite(site) : refuse("bad_request", "That is not a site.");
  });
  listen(WEB_PLAYER_CHANNELS.place, (event, raw) => {
    if (raw === null) return lay(event.sender, null);
    const placement = parsePlacement(raw);
    if (placement) lay(event.sender, placement);
  });
  handle(WEB_PLAYER_CHANNELS.run, (event, action) => {
    if (!(WEB_PANEL_ACTIONS as readonly unknown[]).includes(action)) return refuse("bad_request", "The web player can't do that.");
    if (!open) return refuse("not_found", "No site is open.");
    const run: Record<WebPanelAction, () => void> = {
      back: open.panel.back,
      reload: open.panel.reload,
      browser: open.panel.openInBrowser,
      focus: open.panel.focus,
    };
    run[action as WebPanelAction]();
    return { ok: true, result: null };
  });
  handle(WEB_PLAYER_CHANNELS.clear, async (event, site) => {
    if (typeof site !== "string" || !core?.sites.some((s) => s.id === site)) return refuse("not_found", "That site is not there any more.");
    if (open?.site === site) close();
    await clearSite(site);
    return { ok: true, result: null };
  });

  return {
    holding,
    close: () => close(),
    stop() {
      if (stopped) return;
      stopped = true;
      close();
      clearTimeout(alone);
      clearTimeout(settling);
      media.stop();
      for (const off of unsubscribe) off();
      gate.close();
      stopHandling([WEB_PLAYER_CHANNELS.state, WEB_PLAYER_CHANNELS.open, WEB_PLAYER_CHANNELS.run, WEB_PLAYER_CHANNELS.clear, WEB_PLAYER_CHANNELS.place]);
    },
  };
}
