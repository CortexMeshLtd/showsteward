/**
 * The dashboard's Activity panel (mock-ups D-19 to D-22, D-25, D-28; D-02 for the portrait look).
 *
 * - Head: "Activity", the tabs All, Alerts, Mod and System (D-19), Run (D-22 "Run now": a command,
 *   rule or timer played by hand, a wheel's spin, and "Start a Coins raffle" while the raffle is on,
 *   decision 68) and Test (D-21 "Send a test" and Test mode). One row (UX-009, PanelHead): narrower, Run and Test become their icons, then move into the panel's More menu as
 *   "Run now" and "Test" with their lists; the tabs stay longest, then go there too under "Show".
 * - Under it, the Alerts strip (D-20): what is playing and waiting, Pause, Skip, Clear and the ⋯
 *   menu with Hold; Mute alert sounds and the two volumes; while alerts are held, D-28's strip with
 *   "Catch up in one" and "Play them one by one"; alerts waiting for approval; and what Read aloud is
 *   reading now. These are the alert queue panel's own parts (alert-queue-panel.tsx), not a copy.
 * - Then the feed, newest first, from the Core's Activity list (`activity.log`, kept on disk): each
 *   line marked "Held", "In the catch-up" or "Test" as the queue has it, with Replay while the queue
 *   still has the play (past the newest four a catch-up named, "and 4 more in the catch-up" folds the rest), and the line's own button (Start recording, Open OBS settings, Fix, Turn on shield mode, and Open on a regular who is back, D-48).
 * - What a chat filter took out has the same buttons here as in chat (D-40, chat/chat-caught.tsx).
 * - A raid still offered has Welcome them on its line, and "While it happens" sits over the feed (D-46,
 *   raid-welcome/raid-welcome-activity.tsx).
 * - With nothing yet, D-25's line: "Follows, subs, donations and commands will appear here."
 * - A mod's line from the mod view (D-50) and the changes held while ShowSteward was closed (D-51) are drawn by
 *   modview-dash/mod-lines.tsx, with their Undo and Open; a raid suggestion's Open opens the chat panel's Raid drawer, or
 *   one of this panel's own when no chat panel is drawn.
 *
 * `compact` is D-02's portrait look: the head has only Test, and the feed follows; the Alerts strip
 * comes back while alerts are held, so they can be let go from here.
 *
 * Mount it with the window's connection and test mode, as the top bar has them:
 *   <ActivityPanel connection={connection} testMode={testMode} />
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import type { ActivityEntry, ChatCaught, RaidOffer, RegularWho, RuleView } from "@showsteward/protocol";
import { Button, Icon, Segmented, useToaster, type IconName, type MenuItem } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { siteAllowed } from "../chat/caught-format.js";
import { CaughtInActivity } from "../chat/chat-caught.js";
import { useAllowOnTwitch } from "../chat/chat-tools.js";
import { PanelHead, type HeadAction } from "../dashboard/panel-frame.js";
import { offerFor } from "../raid-welcome/raid-welcome-format.js";
import { RaidWelcomePanel, WelcomeButton } from "../raid-welcome/raid-welcome-activity.js";
import { timeOfDay, timeStyle, type TimeStyle } from "../clock.js";
import { folderHref } from "../music/music-format.js";
import { ReadAloudStrip } from "../read-aloud/read-aloud-activity.js";
import { openPersonCard, RegularDrawer } from "../regulars/person-card.js";
import { ModActivityLine } from "../modview-dash/mod-lines.js";
import { openRaidBox, type RaidAsk } from "../modview-dash/raid-suggestions.js";
import { RaidDrawer } from "../raids/raid-drawer.js";
import { Popover } from "../shell/popover.js";
import { TestMenu, testMenuItems, useTestActions } from "../shell/test-menu.js";
import {
  ACTIVITY_TABS,
  caughtById,
  caughtMessageId,
  emptyText,
  entryClass,
  entryLook,
  entryText,
  eventPlays,
  feedRows,
  filterActivity,
  mergeActivity,
  offerLabel,
  runNowLines,
  type ActivityTab,
  type EventPlay,
  type RunNowItem,
} from "./activity-format.js";
import { spinnable } from "../wheels/wheels-format.js";
import { AlertQueueStrip, useAlertQueue } from "./alert-queue-panel.js";

const errorText = (err: unknown): string => {
  const message = (err as { message?: unknown } | null)?.message;
  return typeof message === "string" && message ? message : "The background service did not answer. Try again.";
};

export interface ActivityPanelProps {
  /** The window's connection to the Core: tests and Run now wait for it. */
  connection: ConnectionState | null;
  /** Test mode as the Core has it (useTestMode), for the Test button's look. */
  testMode: boolean;
  /** D-02's portrait look. */
  compact?: boolean;
}

/** The Core's Activity list, kept in step with `activity.log`. Null until it has arrived. */
function useActivityList(): ActivityEntry[] | null {
  const bridge = useBridge();
  const [entries, setEntries] = useState<ActivityEntry[] | null>(null);
  useEffect(() => bridge.subscribe("activity.log", (change) => setEntries((current) => mergeActivity(current ?? [], change))), [bridge]);
  return entries;
}

export function ActivityPanel({ connection, testMode, compact = false }: ActivityPanelProps): ReactElement {
  const queue = useAlertQueue(connection);
  const entries = useActivityList();
  const [tab, setTab] = useState<ActivityTab>("all");
  const plays = useMemo(() => eventPlays(queue.queue), [queue.queue]);
  const filters = useTopic("chatFilters.state");
  const known = useRef<Map<string, ChatCaught>>(new Map());
  const caught = useMemo(() => (known.current = caughtById(filters?.caught.newest ?? [], known.current)), [filters]);
  const sites = filters?.settings.links.sites ?? [];
  const shown = filterActivity(entries ?? [], compact ? "all" : tab);
  // D-28: the catch-ups whose folded alerts are shown.
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
  const unfold = (key: string, open: boolean): void => setUnfolded((keys) => new Set(open ? [...keys, key] : [...keys].filter((k) => k !== key)));
  const replay = useRef(queue.replay);
  replay.current = queue.replay;
  const onReplay = useCallback((jobId: string, label: string): void => void replay.current(jobId, label), []);
  const clock = timeStyle();
  // D-48: a regular's card, when there is no chat panel to open it in.
  const [card, setCard] = useState<RegularWho | null>(null);
  const onCard = useCallback((who: RegularWho): void => {
    if (!openPersonCard(who)) setCard(who);
  }, []);
  // D-52: a raid suggestion's raid box, when there is no chat panel to open it in.
  const [raidAsk, setRaidAsk] = useState<RaidAsk | null>(null);
  const onRaid = useCallback((ask: RaidAsk): void => {
    if (!openRaidBox(ask)) setRaidAsk(ask);
  }, []);
  const auth = useTopic("twitch.auth");
  const showStrip = !compact || queue.look.held;
  // D-46: a raid still offered has Welcome them on its line.
  const raids = useTopic("raidWelcome.state");
  const source = useRunNowSource(connection);
  const tests = useTestActions(connection);

  // UX-009: Run gives way first (its icon, then the More menu), then Test; the tabs stay longest.
  const actions: HeadAction[] = [
    ...(compact
      ? []
      : [
          {
            key: "tabs",
            priority: 30,
            shortens: true,
            render: (short: boolean) => (
              <Segmented
                label="Show"
                className={short ? "activity-tabs short" : "activity-tabs"}
                options={ACTIVITY_TABS.map((t) => ({ label: t.label }))}
                value={ACTIVITY_TABS.findIndex((t) => t.id === tab)}
                onChange={(i) => setTab(ACTIVITY_TABS[i]?.id ?? "all")}
              />
            ),
            menu: (): MenuItem[] =>
              ACTIVITY_TABS.map((t, i) => ({ label: t.label, checked: t.id === tab, ...(i === 0 ? { group: "Show" } : {}), onSelect: () => setTab(t.id) })),
          },
          {
            key: "run",
            priority: 10,
            shortens: true,
            render: (short: boolean) => <RunNowMenu source={source} short={short} />,
            menu: (): MenuItem[] => [runNowMenuItem(source)],
          },
        ]),
    {
      key: "test",
      priority: 20,
      shortens: true,
      render: (short) => <TestMenu connection={connection} testMode={testMode} id="activity-test-button" short={short} />,
      menu: () => [{ label: "Test", icon: "flag", submenu: () => testMenuItems(tests, testMode) }],
    },
  ];

  return (
    <section className={compact ? "panel activity-panel compact live-data" : "panel activity-panel live-data"} aria-labelledby="activity-title">
      <PanelHead titleId="activity-title" title="Activity" actions={actions} measure={testMode ? "test-on" : ""} />
      {showStrip && (
        <div className="activity-strip">
          <AlertQueueStrip model={queue}>
            <ReadAloudStrip connected={queue.connected} skipped={false} />
          </AlertQueueStrip>
        </div>
      )}
      <RaidWelcomePanel offline={!queue.connected} />
      <div className="panel-body flush activity-feed">
        {entries === null ? null : shown.length === 0 ? (
          <p className="activity-empty small muted">{emptyText(compact ? "all" : tab, entries.length > 0)}</p>
        ) : (
          <ul className="activity-list" aria-label="Activity">
            {feedRows(shown, plays, unfolded).map(({ entry, fold }) => {
              if (fold)
                return (
                  <li className="ev ev-more" key={`more-${fold.key}`}>
                    <time aria-hidden="true" />
                    <Icon name="more" size="sm" />
                    <div className="grow small muted">{fold.text}</div>
                    <Button
                      label={fold.open ? "Hide" : "Show"}
                      size="sm"
                      variant="ghost"
                      aria-label={`${fold.open ? "Hide" : "Show"} the rest of the catch-up`}
                      aria-expanded={fold.open}
                      onClick={() => unfold(fold.key, !fold.open)}
                    />
                  </li>
                );
              if (entry.mod) return <ModActivityLine key={entry.id} entry={entry} clock={clock} offline={!queue.connected} onCard={onCard} onRaid={onRaid} />;
              const taken = caught.get(caughtMessageId(entry) ?? "");
              return (
                <ActivityLine
                  key={entry.id}
                  entry={entry}
                  caught={taken}
                  allowed={siteAllowed(taken?.site ?? null, sites)}
                  plays={plays}
                  replaying={queue.busy}
                  onReplay={onReplay}
                  clock={clock}
                  offline={!queue.connected}
                  onCard={onCard}
                  welcome={offerFor(raids, entry.eventId, Date.now())}
                />
              );
            })}
          </ul>
        )}
      </div>
      {card && <RegularDrawer key={card.id} who={card} onClose={() => setCard(null)} />}
      {raidAsk && <RaidDrawer key={raidAsk.login} auth={auth} ask={raidAsk} onClose={() => setRaidAsk(null)} fallbackFocus={() => null} />}
    </section>
  );
}

/** Offers that only open the Studio, which work while the background service is gone. */
const OPENS_STUDIO: ReadonlySet<ActivityEntry["offer"]> = new Set(["obs-settings", "read-aloud", "plex", "music-folder", "mixer"] as const);

/** The Studio page an offer opens, for those that only open one. */
function studioPage(entry: ActivityEntry): string | null {
  switch (entry.offer) {
    case "obs-settings":
      return "#obs";
    case "read-aloud":
      return "#read-aloud";
    case "mixer":
      return "#mixer";
    case "plex":
      return "#music/plex";
    case "music-folder":
      // The folder's own page; one listed without its folder opens the list of folders.
      return entry.source ? folderHref(entry.source) : "#music/folders";
    default:
      return null;
  }
}

/** One line; up to 500 are shown, so a line is drawn again only when it changes. */
const ActivityLine = memo(function ActivityLine({
  entry,
  caught,
  allowed,
  plays,
  replaying,
  onReplay,
  offline,
  onCard,
  welcome,
}: {
  entry: ActivityEntry;
  /** D-40: what a chat filter took out, while ShowSteward still has it. */
  caught: ChatCaught | undefined;
  /** Links to its site are allowed already. */
  allowed: boolean;
  plays: ReadonlyMap<string, EventPlay>;
  /** What the queue controls wait for ("replay:…" for a replay). */
  replaying: ReadonlySet<string>;
  onReplay: (jobId: string, label: string) => void;
  /** S-02's Clock and Language: every line is drawn again when either changes. */
  clock: TimeStyle;
  offline: boolean;
  /** D-48: open a regular's card. */
  onCard: (who: RegularWho) => void;
  /** D-46: the raid on this line can still be welcomed. */
  welcome: RaidOffer | null;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const allow = useAllowOnTwitch();
  const [busy, setBusy] = useState(false);
  const look = entryLook(entry, plays);
  const offer = offerLabel(entry.offer);
  const text = entryText(entry);

  const press = (): void => {
    if (entry.offer === "open-card") {
      if (entry.person) onCard(entry.person);
      return;
    }
    const page = studioPage(entry);
    if (page !== null) {
      void bridge.windows.open("studio", page).catch((err: unknown) => toaster.show({ kind: "problem", title: "Studio did not open", text: errorText(err) }));
      return;
    }
    setBusy(true);
    if (entry.offer === "shield-mode") {
      bridge
        .request("shield.set", { on: true })
        .then(
          (result) => {
            if (result.ok) return toaster.show({ kind: "done", title: result.done });
            const { feature } = result;
            toaster.show({
              kind: "problem",
              title: "Shield mode is not on",
              text: result.reason,
              ...(feature ? { action: { label: "Allow on Twitch", run: () => void allow(feature) } } : {}),
            });
          },
          (err: unknown) => toaster.show({ kind: "problem", title: "Shield mode is not on", text: errorText(err) }),
        )
        .finally(() => setBusy(false));
      return;
    }
    const start = entry.offer === "start-recording";
    bridge
      .request("obs.setRecording", { recording: start })
      .then(
        () => toaster.show({ kind: "done", title: start ? "Recording started" : "Recording stopped" }),
        (err: unknown) => toaster.show({ kind: "problem", title: start ? "Recording didn't start" : "Recording didn't stop", text: errorText(err) }),
      )
      .finally(() => setBusy(false));
  };

  return (
    <li className={entryClass(entry)} data-group={entry.group} data-id={entry.id}>
      <time className="num" dateTime={new Date(entry.at).toISOString()}>
        {timeOfDay(entry.at)}
      </time>
      <Icon name={entry.icon} size="sm" />
      <div className="grow">
        {entry.words.map((w, i) => (w.bold ? <b key={i}>{w.text}</b> : <span key={i}>{w.text}</span>))}
        {look.note && <span className="muted small"> · {look.note}</span>}
        {entry.detail && <div className="muted small">{entry.detail}</div>}
        {caught && <CaughtInActivity caught={caught} allowed={allowed} offline={offline} />}
      </div>
      {look.chip && <span className={look.chip.tone ? `chip ${look.chip.tone}` : "chip"}>{look.chip.text}</span>}
      {/* Only the Core offers: never for a Test-menu raid, and for a rehearsal's, so it can be practised (RAID4-5). */}
      {welcome && <WelcomeButton offer={welcome} offline={offline} />}
      {offer && (
        <Button
          label={offer}
          asWritten
          variant="ghost"
          size="sm"
          busy={busy}
          disabled={offline && !OPENS_STUDIO.has(entry.offer)}
          onClick={press}
          {...(entry.offer === "open-card" && entry.person ? { "aria-label": `Open ${entry.person.name || entry.person.login}'s card` } : {})}
        />
      )}
      {look.replay && (
        <Button
          label="Replay"
          size="sm"
          variant="ghost"
          aria-label={`Replay ${text}`}
          disabled={offline}
          busy={replaying.has(`replay:${look.replay.jobId}`)}
          onClick={() => {
            const replay = look.replay;
            if (replay) onReplay(replay.jobId, replay.label);
          }}
        />
      )}
    </li>
  );
});

/** Run now's list (D-22) and running one: asked for again each time it is opened, so a command made a moment ago is there. */
interface RunNowSource {
  offline: boolean;
  rules: RuleView[] | null;
  wheels: { id: string; name: string }[];
  /** Decision 68: the Coins raffle is switched on in Games, so Run now offers to start one. */
  raffle: boolean;
  /** When the list was last asked for. */
  asked: { current: number };
  load: () => void;
  run: (item: RunNowItem) => Promise<void>;
}

function useRunNowSource(connection: ConnectionState | null): RunNowSource {
  const bridge = useBridge();
  const toaster = useToaster();
  const [rules, setRules] = useState<RuleView[] | null>(null);
  const [wheels, setWheels] = useState<{ id: string; name: string }[]>([]);
  const games = useTopic("games.state");
  const raffle = games?.settings.raffle.on === true;
  const asked = useRef(0);
  const say = useRef(toaster);
  say.current = toaster;

  const load = useCallback((): void => {
    asked.current = Date.now();
    bridge.request("rules.list", {}).then(
      (r) => setRules(r.rules),
      (err: unknown) => {
        setRules((now) => now ?? []);
        say.current.show({ kind: "problem", title: "ShowSteward could not list your commands", text: errorText(err) });
      },
    );
    // Decision record 58: the wheels switched on. One that can't be listed is left out quietly; the commands' failure says enough.
    bridge.request("wheels.get", {}).then(
      (state) => setWheels(spinnable(state)),
      () => undefined,
    );
  }, [bridge]);

  const run = useCallback(
    async (item: RunNowItem): Promise<void> => {
      const toast = say.current;
      try {
        if (item.kind === "wheel") {
          const result = await bridge.request("wheels.spin", { id: item.id, from: "dashboard" });
          toast.show({ kind: result.ok ? "done" : "problem", title: result.message });
          return;
        }
        if (item.kind === "raffle") {
          // The usual pot and time (S-51); the Core says why one can't start (switched off, not live, a giveaway open).
          const result = await bridge.request("games.raffle", { pot: null, seconds: null });
          toast.show(
            result.ok ? { kind: "done", title: result.message ?? "The raffle started." } : { kind: "problem", title: "No raffle started", text: result.reason },
          );
          return;
        }
        if (item.kind === "timer") {
          const result = await bridge.request("timedMessages.postNow", { id: item.id });
          toast.show({ kind: result.posted ? "done" : "problem", title: result.posted ? "Posted in chat" : result.message });
          return;
        }
        const result = await bridge.request("rules.runNow", { id: item.id });
        toast.show({ kind: result.ok ? "done" : "problem", title: result.message });
      } catch (err) {
        toast.show({ kind: "problem", title: `ShowSteward could not run ${item.label}`, text: errorText(err) });
      }
    },
    [bridge],
  );

  return { offline: connection !== "connected", rules, wheels, raffle, asked, load, run };
}

const runNowIcon = (kind: RunNowItem["kind"]): IconName =>
  kind === "command" ? "command" : kind === "timer" ? "clock" : kind === "wheel" ? "repeat" : kind === "raffle" ? "dice" : "sparkle";

/**
 * UX-009: Run now in Activity's More menu once it has moved there, its list as a second list with the same box to
 * find one. Opening the list asks for it again (when it was last asked for more than a few seconds ago).
 */
function runNowMenuItem(source: RunNowSource): MenuItem {
  return {
    label: "Run now",
    icon: "zap",
    submenuFilter: { label: "Find a command, rule or timer", placeholder: "Find a command, rule or timer", after: 0, none: "Nothing matches." },
    submenu: (query) => {
      if (Date.now() - source.asked.current > 3_000) {
        source.asked.current = Date.now();
        queueMicrotask(source.load);
      }
      return runNowLines(source.rules, query, source.wheels, source.raffle).map(({ item, label }) =>
        item
          ? {
              label,
              icon: runNowIcon(item.kind),
              hint: item.hint,
              ...(source.offline ? { later: "Not connected" } : {}),
              onSelect: () => void source.run(item),
            }
          : // A line that says something and does nothing: shown, never chosen.
            { label, later: "\u00a0" },
      );
    },
  };
}

/** D-22 "Run now": find a command, rule or timer that is switched on, and play it now. `short`: the zap alone (UX-009). */
function RunNowMenu({ source, short }: { source: RunNowSource; short: boolean }): ReactElement {
  return (
    <Popover
      id="activity-run-button"
      trigger={
        short ? (
          <Icon name="zap" size="sm" />
        ) : (
          <>
            <Icon name="zap" size="sm" />
            <span>Run</span>
          </>
        )
      }
      triggerClass={short ? "btn sm ghost icon" : "btn sm ghost"}
      triggerLabel="Run now"
      label="Run now"
      className="run-now-menu"
    >
      {(close) => <RunNowList source={source} close={close} />}
    </Popover>
  );
}

/** The menu's inside: the list is asked for each time it opens. */
function RunNowList({ source, close }: { source: RunNowSource; close: () => void }): ReactElement {
  const [query, setQuery] = useState("");
  const { load } = source;
  useEffect(() => load(), [load]);
  const lines = runNowLines(source.rules, query, source.wheels, source.raffle);

  return (
    <>
      <h4>Run now</h4>
      <div className="search">
        <Icon name="search" size="sm" />
        <input
          className="input"
          type="search"
          placeholder="Find a command, rule or timer"
          aria-label="Find a command, rule or timer"
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
      </div>
      {lines.map(({ item, label }) =>
        item ? (
          <button
            key={item.id}
            type="button"
            disabled={source.offline}
            onClick={() => {
              close();
              void source.run(item);
            }}
          >
            <Icon name={runNowIcon(item.kind)} size="sm" /> {item.label}
            <span className="hint">{item.hint}</span>
          </button>
        ) : (
          <p key="note" className="small muted run-now-note">
            {label}
          </p>
        ),
      )}
    </>
  );
}
