/**
 * The dashboard's top bar (D-01): the LIVE chip with how long the stream has run, how many are in
 * chat, Stream info (D-23), Test (D-21), the health pill that opens Connections (D-04, and D-18's
 * count of stream warnings), the streamer's extra windows (D-60, windows-menu.tsx), the button that starts editing the
 * layout (D-24), the question mark that opens the troubleshooting guide (X-10), and last, after a thin divider, the panic button (D-36).
 *
 * After "in chat" come viewers (while live), followers and subs, and after Stream info the ad chip
 * that opens Advertisements (D-14), all from the Core's `streamStats.state`. Only what Twitch has
 * said is shown: a figure the Core does not know is left out, never shown as 0, and subs and ads
 * are left out quietly for a channel that is not an Affiliate or Partner (stream-stats-format.ts).
 * While the channel is offline the next stream on its schedule is where the ad chip is (D-44).
 *
 * UX-010: the bar is one row at every size down to the window's smallest, and Panic stays last at its right end. When
 * it does not fit, it gives way in this order: the counts fold into the first one (the rest in its tip), Stream info and
 * the ad chip keep their icon and figure, the game layout (D-58) its icon, the health pill its icon and count, LIVE its dot and time, the first count its
 * figure, the divider before Panic goes, what is left moves closer together, and closer still, and last the first count goes (larger text in the smallest window).
 *
 * Decision record 64: "Modding comedymonkey" while a channel's mod view window is open (MV-18), and "2 mods here"
 * beside Stream info while mods have the mod view open (D-49); their words fold with Stream info's.
 *
 * Decision 77: before them the game whose layouts and theme are on stream (D-58, game-layout-menu.tsx), once one has been added.
 */
import { useRef, useState, type ReactElement, type ReactNode } from "react";
import type { HealthReport, MusicRouting, ObsWindowState, TwitchAuthState } from "@showsteward/protocol";
import { Icon } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useTopic } from "../bridge.js";
import type { ChattersFeed } from "../chat/chatters-feed.js";
import { useNow } from "../connections/use-now.js";
import { modsHere, modsHereCount } from "../modview-dash/dash-format.js";
import { ModdingChip, ModsHereChip } from "../modview-dash/top-bar-chips.js";
import { StatusPopover } from "../shell/status-popover.js";
import { HelpButton } from "../help/help-panel.js";
import { stopwatch } from "../status/obs-format.js";
import { StreamInfoDialog } from "../status/stream-info-dialog.js";
import { NextStreamChip } from "../schedule/next-stream-chip.js";
import { gameNow } from "../overlays/game-layouts-format.js";
import { AdsPopover } from "./ads-popover.js";
import { GameLayoutMenu } from "./game-layout-menu.js";
import { PanicButton, type PanicModel } from "./panic-ui.js";
import { useFitSteps } from "./panel-frame.js";
import { topStats, type TopStat as TopStatLook } from "./stream-stats-format.js";

export interface TopBarProps {
  connection: ConnectionState | null;
  auth: TwitchAuthState | null;
  health: HealthReport | null;
  obs: ObsWindowState | null;
  chatters: ChattersFeed;
  panic: PanicModel;
  /** The health pill, or the stream warnings' count while there are any (app.tsx TopPill). */
  pill: ReactNode;
  /** D-60's Windows button. It stays an icon at every width, as Edit layout beside it does. */
  windows: ReactNode;
  editing: boolean;
  onEditLayout: () => void;
  /** "ShowSteward Music" in OBS, for the Connections pop-over (D-04); null while not known. */
  musicSource?: MusicRouting["source"] | null;
}

export function TopBar({
  connection,
  auth,
  health,
  obs,
  chatters,
  panic,
  pill,
  windows,
  editing,
  onEditLayout,
  musicSource = null,
}: TopBarProps): ReactElement {
  const [infoOpen, setInfoOpen] = useState(false);
  const channelSignedIn = connection === "connected" && auth?.available === true && auth.broadcaster.status === "signed-in";
  const inChat = chatters.answer?.ok ? chatters.answer.total : null;
  const connected = connection === "connected";
  const stream = useTopic("stream.live");
  const live = connected && stream?.live === true;
  const stats = useTopic("streamStats.state");
  const shown = connected && channelSignedIn ? stats : null;
  const counts = topStats(shown, live);
  const viewers = counts.find((s) => s.key === "viewers");
  const inChatStat: Count | null =
    inChat === null
      ? null
      : {
          key: "in-chat",
          value: inChat.toLocaleString("en-GB"),
          label: "in chat",
          title: "Twitch's count of everyone in chat, lurkers and bots included. It runs a few minutes behind.",
        };
  const all = [viewers, inChatStat, ...counts.filter((s) => s !== viewers)].filter((s): s is Count => s != null);
  const modView = useTopic("modView.state");
  const modsKey = `${modsHereCount(modsHere(modView))},${(modView?.channels.open ?? []).join(" ")}`;
  const gameLayouts = useTopic("gameLayouts.state");
  const games = gameLayouts && gameLayouts.games.length > 0 ? gameLayouts : null;
  const bar = useRef<HTMLElement>(null);
  const step = useFitSteps(
    bar,
    FOLDS.length,
    all.map((s) => s.key).join(",") + String(channelSignedIn) + String(live) + modsKey + (games ? gameNow(games) : ""),
  );
  const folded = (fold: Fold): boolean => FOLDS.indexOf(fold) < step;
  const listed = folded("counts") ? all.slice(0, 1) : all;
  return (
    <header className="topbar" id="topbar" ref={bar} data-fit-step={step} data-fold={FOLDS.slice(0, step).join(" ") || undefined}>
      <LiveChip connected={connected} />
      {listed.map((s, i) => (
        <TopStat key={s.key} stat={s} title={folded("counts") && i === 0 && all.length > 1 ? all.map((c) => `${c.value} ${c.label}`).join(", ") : s.title} />
      ))}
      <span className="spacer" />
      {games && <GameLayoutMenu state={games} connection={connection} />}
      <ModdingChip state={modView} />
      <ModsHereChip state={modView} />
      {channelSignedIn && (
        <button
          type="button"
          className="btn ghost sm"
          id="stream-info-button"
          title="Edit title, category and tags"
          aria-label="Stream info"
          onClick={() => setInfoOpen(true)}
        >
          <Icon name="edit" size="sm" />
          <span className="topbar-words">Stream info</span>
        </button>
      )}
      <AdsPopover stats={shown} live={live} auth={auth} />
      <NextStreamChip offline={channelSignedIn && stream?.live === false} auth={auth} />
      <StatusPopover pill={pill} connection={connection} health={health} obs={obs} auth={auth} musicSource={musicSource} />
      <span className="topbar-icons">
        {windows}
        <button
          type="button"
          id="edit-layout-button"
          className={editing ? "btn ghost icon sm on" : "btn ghost icon sm"}
          aria-label="Edit layout"
          title="Edit layout"
          aria-pressed={editing}
          onClick={onEditLayout}
        >
          <Icon name="grid" size="sm" />
        </button>
        {/* X-10: the troubleshooting guide, also on F1. */}
        <HelpButton connection={connection} place="dashboard" />
      </span>
      {panic.state?.settings.shown && <span className="tsep" />}
      <PanicButton panic={panic} />
      {infoOpen && <StreamInfoDialog auth={auth} onClose={() => setInfoOpen(false)} />}
    </header>
  );
}

/** UX-010: what the top bar gives up when it does not fit, in order. */
const FOLDS = ["counts", "info", "ads", "game", "pill", "live", "label", "divider", "close", "tight", "first-count"] as const;
type Fold = (typeof FOLDS)[number];
/** A count in the bar: one of Twitch's (stream-stats-format.ts) or how many are in chat. */
type Count = Omit<TopStatLook, "key"> & { key: string };

/** One of D-01's counts: "128 viewers". */
function TopStat({ stat, title }: { stat: Count; title: string }): ReactElement {
  return (
    <div className="stat" id={`top-${stat.key}`} title={title}>
      <b className="num">{stat.value}</b>
      <span className="stat-label">{stat.label}</span>
    </div>
  );
}

/** LIVE and how long the stream has run (Twitch's start time); Offline when Twitch says so; nothing until it is known. */
function LiveChip({ connected }: { connected: boolean }): ReactElement | null {
  const stream = useTopic("stream.live");
  const live = connected && stream?.live === true;
  const now = useNow(live ? 1_000 : null);
  if (!connected || !stream || stream.live === null) return null;
  if (!live)
    return (
      <span className="chip" id="live-chip" data-live="false">
        <span className="dot" /> Offline
      </span>
    );
  return (
    <span className="chip accent" id="live-chip" data-live="true">
      <span className="dot live" /> <span className="live-word">LIVE</span>{" "}
      {stream.startedAt !== null && <span className="num">{stopwatch(now - stream.startedAt)}</span>}
    </span>
  );
}
