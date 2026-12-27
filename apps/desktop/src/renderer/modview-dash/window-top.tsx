/**
 * MV-18 (decision record 64): the top of a mod view window, ShowSteward's own page above the relay's mod view page
 * (modview-window/host.ts puts that page under this one, TOP_HEIGHT down). The title bar says "Modding comedymonkey"
 * and the line under it, in that channel's colour, says whose channel it is, so it can't be mistaken for your own.
 * The channel is the page's hash (the window process loads modview-window.html#comedymonkey).
 *
 * Bundled by scripts/build-window.mjs into dist/renderer/modview-window.js. Its height is fixed (the page under it
 * starts below), so S-19's text size is not applied here: only the theme and the rest of the look.
 */
import { useEffect, useMemo, useState, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { modLoginSchema } from "@showsteward/protocol";
import { Button } from "@showsteward/ui";
import type { ConnectionState, ShowStewardBridge } from "../../bridge/api.js";
import { applyRememberedAppearance, useAppearance } from "../appearance.js";
import { BridgeContext, pageBridge, useTopic } from "../bridge.js";
import { useLanguageSetting } from "../language-setting.js";
import { channelName, channelTone, windowTopWords } from "./dash-format.js";

/** The channel this window is for, from its address; null when the address isn't one. */
export function windowChannel(hash: string): string | null {
  const login = decodeURIComponent(hash.replace(/^#/, ""));
  return modLoginSchema.safeParse(login).success ? login : null;
}

/** The look of the top, for the channel (pure, so the tests can draw it). */
export function WindowTop({ channel, name, words, onDashboard }: { channel: string; name: string; words: string; onDashboard: () => void }): ReactElement {
  return (
    <>
      <header className="titlebar">
        <span className="brand">ShowSteward</span>
        <span className="title" id="view-title">
          Modding {name}
        </span>
      </header>
      <div className="mvw-top" data-tone={channelTone(channel)} role="banner">
        <span className="mvw-avatar" data-tone={channelTone(channel)} aria-hidden="true">
          {(name || channel).charAt(0).toUpperCase()}
        </span>
        <div className="mvw-words">
          <b role="heading" aria-level={1}>
            {name}&apos;s channel
          </b>
          <span>{words}</span>
        </div>
        <Button size="sm" label="My dashboard" onClick={onDashboard} />
      </div>
    </>
  );
}

function Top({ bridge, channel }: { bridge: ShowStewardBridge; channel: string }): ReactElement {
  const [connection, setConnection] = useState<ConnectionState | null>(null);
  useEffect(() => {
    const stop = bridge.onConnectionChange(setConnection);
    void bridge.connectionState().then(setConnection);
    return stop;
  }, [bridge]);
  // The theme and the rest of the look; not the text size, which would push the top into the page under it.
  const looks = useMemo<ShowStewardBridge>(() => ({ ...bridge, windows: { ...bridge.windows, setTextSize: () => undefined } }), [bridge]);
  useAppearance(looks, connection);
  // S-02's Language: the button's spelling follows it, as in every window.
  useLanguageSetting(bridge, connection);
  const state = useTopic("modView.state");
  const live = useTopic("stream.live")?.live === true;
  const channels = state?.channels.channels ?? [];
  const name = channelName(channel, channels);
  const level = channels.find((c) => c.login === channel)?.level ?? null;
  useEffect(() => {
    document.title = `Modding ${name}`;
  }, [name]);
  return <WindowTop channel={channel} name={name} words={windowTopWords(level, live)} onDashboard={() => void bridge.windows.open("dashboard")} />;
}

function start(): void {
  if (navigator.userAgent.includes("Macintosh")) document.documentElement.dataset.platform = "mac";
  const bridge = pageBridge(window.showsteward);
  applyRememberedAppearance({ windows: { ...bridge.windows, setTextSize: () => undefined } });
  const root = document.getElementById("app");
  const channel = windowChannel(location.hash);
  if (!root || !channel) return;
  createRoot(root).render(
    <BridgeContext.Provider value={bridge}>
      <Top bridge={bridge} channel={channel} />
    </BridgeContext.Provider>,
  );
}

// Only in the window, never when a test imports it.
if (typeof document !== "undefined" && document.getElementById("app")?.classList.contains("mvw-app")) start();
