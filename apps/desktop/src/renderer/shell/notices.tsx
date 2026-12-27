/**
 * X-08 in the dashboard: the Core's notices as toasts and a short chime, and the window process's
 * own "Update ready" (the updater lives there). System notifications are sent by the tray helper
 * (no window open) or the window process (all windows minimised), never from here.
 *
 * The chime is made here with Web Audio, so it plays on this computer's default output and never
 * goes near OBS or the overlay.
 */
import { useEffect, useRef } from "react";
import { parseNotificationPrefs, routeNotice, type Notice } from "@showsteward/protocol";
import { useToaster } from "@showsteward/ui";
import type { ConnectionState, UpdateSnapshot } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";

let audio: AudioContext | null = null;

/** Two soft notes, about a third of a second. Quiet failure if audio is not available. */
export function playChime(): void {
  try {
    audio ??= new AudioContext();
    const start = audio.currentTime + 0.01;
    for (const [i, freq] of [880, 1318.5].entries()) {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      const at = start + i * 0.12;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(0.12, at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.25);
      osc.connect(gain).connect(audio.destination);
      osc.start(at);
      osc.stop(at + 0.26);
    }
  } catch {
    // No audio device: the toast still shows.
  }
}

/**
 * Whether a notice shows as a toast here. An alert waiting for your approval doesn't while the dashboard's
 * "Waiting for your approval" list is on screen: it already shows the alert with Accept and Reject (owner,
 * 2026-12-21). The chime still plays.
 */
export function showsToast(notice: Pick<Notice, "app" | "approval">, approvalsOnScreen: boolean): boolean {
  return notice.app && !(notice.approval && approvalsOnScreen);
}

/** The dashboard's list of alerts waiting for your approval, drawn and visible. */
const approvalsOnScreen = (): boolean => {
  const list = document.querySelector('ul[aria-label="Waiting for your approval"]');
  return list instanceof HTMLElement && list.getClientRects().length > 0;
};

export function useNotices(connection: ConnectionState | null, updates: UpdateSnapshot | null, inSetup: boolean): void {
  const bridge = useBridge();
  const toaster = useToaster();
  const latest = useRef(toaster);
  latest.current = toaster;
  const setupOpen = useRef(inSetup);
  setupOpen.current = inSetup;
  // The message that a connection is lost, until it is back.
  const lost = useRef(new Map<string, number>());

  useEffect(
    () =>
      bridge.subscribe("notifications.notice", (notice) => {
        const about = notice.connection;
        if (about) {
          const said = lost.current.get(about);
          if (said !== undefined) latest.current.dismiss(said);
          lost.current.delete(about);
          // Setup's own pages say how OBS is, and setup may be the one that closed it.
          if (about === "obs" && setupOpen.current) return;
        }
        if (showsToast(notice, approvalsOnScreen())) {
          const id = latest.current.show({ kind: notice.kind, title: notice.title, text: notice.text || undefined });
          if (about && notice.kind === "problem") lost.current.set(about, id);
        }
        // A system notification shown while this window is hidden makes its own sound, and a warning's always does (D-45).
        if (notice.sound && notice.always !== true && (document.visibilityState === "visible" || !notice.system)) playChime();
      }),
    [bridge],
  );

  // A background service that started again never knew of the loss, and a connection that is switched off or
  // signed out is not being tried: neither sends a notice that it is back.
  useEffect(() => {
    const settled = (about: "obs" | "twitch"): void => {
      const said = lost.current.get(about);
      if (said === undefined) return;
      lost.current.delete(about);
      latest.current.dismiss(said);
    };
    const stops = [
      bridge.subscribe("obs.state", ({ status }) => {
        if (status === "connected" || status === "off") settled("obs");
      }),
      bridge.subscribe("twitch.connection", ({ state }) => {
        if (state === "connected" || state === "off" || state === "idle") settled("twitch");
      }),
    ];
    return () => stops.forEach((stop) => stop());
  }, [bridge]);

  // "Update ready": once per version, routed by the same preferences.
  const told = useRef<string | null>(null);
  const readyVersion = updates?.state.kind === "ready" ? updates.state.version : null;
  const live = updates?.live ?? false;
  useEffect(() => {
    if (!readyVersion || told.current === readyVersion || connection !== "connected") return;
    told.current = readyVersion;
    void bridge.request("settings.get", { area: "notifications" }).then(
      ({ value }) => {
        const route = routeNotice(parseNotificationPrefs(value), "update", live);
        if (route?.app) {
          latest.current.show({
            kind: "info",
            title: `Update ready: ${readyVersion}`,
            text: live
              ? "It waits until you are not live. ShowSteward never restarts while you are live."
              : "Restart when you choose, from Update ready in the dashboard.",
          });
        }
        if (route?.sound) playChime();
      },
      () => undefined,
    );
  }, [bridge, connection, readyVersion, live]);
}
