/**
 * The dashboard's Giveaway panel (D-55 to D-57, decision 68), added from "Add panel" (D-24) like Poll and prediction.
 *
 * - Nothing running: run a saved giveaway (greyed while a Coins raffle runs, which the panel shows), Pick someone in
 *   chat now (a short form: followers only, watched at least 10 minutes, an optional prize), New giveaway (S-63 in the
 *   Studio), and the last result.
 * - Open: the prize, the ways in as chips, the count and how many came in the last minute, the time left, the last
 *   50 who tried (anyone not let in, with the Core's reason) and a search; Close entries, and More with Send a
 *   reminder now, Add 5 minutes and Cancel and give everything back… (asked first, naming what goes back).
 * - Closed: Names on the wheel (for 50 or fewer, or the Core's reason why not), Draw a winner, Open again, Cancel….
 * - Drawing: the winner stays hidden until viewers see it (the Core sends it only then).
 * - The winner: in chat, follows, account age, the claim countdown, their chat since the draw; Accept, Draw again,
 *   Their card; once time runs out, Draw again and Accept anyway. Several winners one at a time (Draw another, End
 *   with N) or all at once (each its own Draw again, and Accept all N).
 * - Done (stored locally), cancelled (what was given back, and any refund Twitch refused), open again after a restart,
 *   and Twitch not saying who is in chat.
 * - Narrower than FOLD_BELOW_PX it folds to one row (the count and time left, and the one button that moves it on);
 *   pressing the row opens the whole panel as a drawer. The panel's own width decides, never the window's (lesson 188).
 * - The Giveaway icon's panel (D-70, dashboard/icons/giveaway-tool.tsx) is the same: useGiveaway and GiveawayBody, small:
 *   the count and the time left as two tiles, and no list of who entered.
 *
 * Every action goes to the Core (`giveaways.*`, `games.state` for the raffle). What it answers is shown: its message as
 * a toast, or its reason (lesson 51). The draw is the Core's; this panel never chooses anyone.
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode, type RefObject } from "react";
import type { GamesState, GiveawayFound, GiveawayNow, GiveawaysResult, GiveawaysState, GiveawayWinner, RegularWho } from "@showsteward/protocol";
import { GIVEAWAY_LIMITS } from "@showsteward/protocol";
import { Banner, Button, Chip, Drawer, Icon, MenuButton, Switch, useConfirm, useToaster, spell } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { timeOfDay } from "../clock.js";
import type { ChattersFeed } from "../chat/chatters-feed.js";
import { useNow } from "../connections/use-now.js";
import { PanelHead, type HeadAction } from "../dashboard/panel-frame.js";
import { openPersonCard, RegularDrawer } from "../regulars/person-card.js";
import {
  acceptedCount,
  agoShort,
  cancelledBanners,
  cancelQuestion,
  claimLeft,
  clockLeft,
  countWords,
  doneWords,
  entryHow,
  foldedRow,
  headChip,
  inChatUnknown,
  isFolded,
  isWaiting,
  lastResultLine,
  latestWaiting,
  openProgress,
  panelPhase,
  pickWho,
  PICK_FOLLOWS_UNKNOWN,
  PICK_WATCH_MINUTES,
  placeRows,
  raffleLine,
  restoredBanner,
  ROW_NEW_MS,
  setupOf,
  wayChips,
  wheelChoice,
  winnerFacts,
  winnerLine,
  type FoldAction,
  type HeadChip,
} from "./giveaway-panel-format.js";
import { whyNot } from "../shell/why-not.js";

const NO_ANSWER = "ShowSteward's background service did not answer.";
const TITLE_ID = "giveaway-panel-title";

/** The Studio's new giveaway (S-63) and History (S-62). */
const STUDIO_NEW = "#giveaways/new";
const STUDIO_HISTORY = "#giveaways/history";

/** One request at a time; the key says which button waits. */
type Act = (key: string, failTitle: string, run: () => Promise<GiveawaysResult>, options?: { quiet?: boolean; then?: () => void }) => Promise<void>;

export interface Shared {
  state: GiveawaysState;
  now: GiveawayNow | null;
  games: GamesState | null;
  nowMs: number;
  offline: boolean;
  busy: string | null;
  act: Act;
  askCancel: () => void;
  openCard: (who: RegularWho) => void;
  openStudio: (route: string) => void;
  /** In the icon's panel (D-70). */
  small: boolean;
}

function ChipView({ chip }: { chip: HeadChip }): ReactElement {
  return (
    <Chip tone={chip.tone ?? undefined} dot={chip.live} icon={chip.icon}>
      {chip.text}
    </Chip>
  );
}

/** The panel's own width, watched (lesson 188). 0 until measured. */
function useWidth(el: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const node = el.current;
    if (!node) return;
    setWidth(node.clientWidth);
    const watch = new ResizeObserver(() => setWidth(node.clientWidth));
    watch.observe(node);
    return () => watch.disconnect();
  }, [el]);
  return width;
}

/** The dashboard's route for D-57 asked from the Studio (S-62's Pick someone in chat now). */
export const GIVEAWAY_PICK_ROUTE = "#giveaway/pick";
const PICK_EVENT = "showsteward:giveaway-pick";
let pickAsked = false;
/** Opens the pick form: now if the panel is on the dashboard, or as soon as it is put there. */
export function askGiveawayPick(): void {
  pickAsked = true;
  window.dispatchEvent(new Event(PICK_EVENT));
}

export interface GiveawayData {
  /** Null until the Core has said how things are. */
  shared: Shared | null;
  phase: ReturnType<typeof panelPhase>;
  picking: boolean;
  setPicking: (on: boolean) => void;
  /** Whose card is open here, where there is no chat panel to open it. */
  card: RegularWho | null;
  closeCard: () => void;
  confirmDialog: ReactNode;
}

/** The giveaway as the panel and the icon show and run it. `shown`: its time is on view, so it counts. */
export function useGiveaway(connection: ConnectionState | null, { small = false, shown = true }: { small?: boolean; shown?: boolean } = {}): GiveawayData {
  const bridge = useBridge();
  const toaster = useToaster();
  const [confirm, confirmDialog] = useConfirm();
  const topic = useTopic("giveaways.state");
  const games = useTopic("games.state");
  // The newest of the topic and the last answer: an answer is the state just after the change (lesson 75).
  const [state, setState] = useState<GiveawaysState | null>(null);
  useEffect(() => {
    if (topic) setState(topic);
  }, [topic]);
  const [busy, setBusy] = useState<string | null>(null);
  const busyRef = useRef<string | null>(null);
  const [card, setCard] = useState<RegularWho | null>(null);
  const [picking, setPicking] = useState(false);
  const offline = connection !== "connected";
  const now = state?.now ?? null;
  const phase = panelPhase(now);
  const ticking = phase !== "idle" || games?.raffle != null;
  const nowMs = useNow(!shown ? null : ticking ? 1_000 : 30_000);
  // Pick someone in chat now's form is only for when nothing runs.
  useEffect(() => {
    if (phase !== "idle") setPicking(false);
  }, [phase]);

  const act: Act = async (key, failTitle, run, options = {}) => {
    // One at a time: a second press while the Core works on the first does nothing (a double Draw draws once).
    if (busyRef.current) return;
    busyRef.current = key;
    setBusy(key);
    try {
      const result = await run();
      setState(result.state);
      if (result.ok) {
        if (result.message && !options.quiet) toaster.show({ kind: "done", title: result.message });
        options.then?.();
      } else toaster.show({ kind: "problem", title: failTitle, text: result.reason });
    } catch (err) {
      toaster.show({ kind: "problem", title: failTitle, text: whyNot(err, NO_ANSWER) });
    } finally {
      busyRef.current = null;
      setBusy(null);
    }
  };

  const askCancel = (): void => {
    if (!now) return;
    const q = cancelQuestion(now);
    void confirm({ title: q.title, body: q.body, confirmLabel: "Cancel the giveaway", cancelLabel: "Keep it", tone: "danger" }).then((yes) => {
      // The Core says what is true when the yes arrives: one that ended meanwhile is refused with its reason (lesson 102).
      if (yes) void act("cancel", spell("Not cancelled"), () => bridge.request("giveaways.cancel", {}));
    });
  };

  const openCard = (who: RegularWho): void => {
    if (!openPersonCard(who)) setCard(who);
  };
  const openStudio = (route: string): void =>
    void bridge.windows.open("studio", route).catch(() => toaster.show({ kind: "problem", title: "Studio did not open", text: NO_ANSWER }));

  const shared: Shared | null = state ? { state, now, games, nowMs, offline, busy, act, askCancel, openCard, openStudio, small } : null;
  return { shared, phase, picking, setPicking, card, closeCard: () => setCard(null), confirmDialog };
}

export function GiveawayPanel({ connection, chatters }: { connection: ConnectionState | null; chatters: ChattersFeed }): ReactElement {
  const bridge = useBridge();
  const data = useGiveaway(connection);
  const { shared, phase, setPicking } = data;
  const [drawer, setDrawer] = useState(false);
  const section = useRef<HTMLElement>(null);
  const folded = isFolded(useWidth(section));
  const now = shared?.now ?? null;
  // A drawer opened from the folded row goes once the panel has room for itself again.
  useEffect(() => {
    if (!folded) setDrawer(false);
  }, [folded]);
  // Asked from the Studio: the pick form, in the drawer while the panel is folded.
  const foldedNow = useRef(folded);
  foldedNow.current = folded;
  useEffect(() => {
    const take = (): void => {
      if (!pickAsked) return;
      pickAsked = false;
      setPicking(true);
      if (foldedNow.current) setDrawer(true);
    };
    take();
    window.addEventListener(PICK_EVENT, take);
    return () => window.removeEventListener(PICK_EVENT, take);
  }, [setPicking]);

  const fold = foldedRow(now, shared?.games ?? null, shared?.nowMs ?? Date.now());
  const foldButton = (action: FoldAction, { act, offline, busy }: Shared): ReactElement => {
    const labels: Record<FoldAction, string> = { close: "Close", draw: "Draw", accept: "Accept", acceptAll: "Accept all", drawAnother: "Draw another" };
    const press = (): void => {
      const w = now ? latestWaiting(now) : null;
      switch (action) {
        case "close":
          return void act("close", "Entries not closed", () => bridge.request("giveaways.close", {}));
        case "draw":
        case "drawAnother":
          return void act("draw", "Not drawn", () => bridge.request("giveaways.draw", { look: null }));
        case "accept":
          return void act("accept", "Not accepted", () => bridge.request("giveaways.accept", { place: w?.place ?? null }));
        case "acceptAll":
          return void act("accept", "Not accepted", () => bridge.request("giveaways.accept", { place: null }));
      }
    };
    return <Button label={labels[action]} variant="primary" size="sm" disabled={offline || busy !== null} busy={busy !== null} onClick={press} />;
  };

  const body = <GiveawayView data={data} connection={connection} chatters={chatters} />;

  const headActions: HeadAction[] =
    folded && fold.action && shared ? [{ key: `fold-${fold.action}`, priority: 10, render: () => foldButton(fold.action!, shared) }] : [];
  const chip = folded ? fold.chip : headChip(now);

  return (
    <section
      ref={section}
      className="panel gw-panel live-data"
      aria-labelledby={TITLE_ID}
      data-phase={phase}
      data-folded={folded ? "true" : undefined}
      data-pretend={now?.pretend ? "true" : undefined}
    >
      <PanelHead
        titleId={TITLE_ID}
        title={
          folded ? (
            <button type="button" className="gwp-fold-open" aria-label="Open the giveaway panel" onClick={() => setDrawer(true)}>
              Giveaway
            </button>
          ) : (
            "Giveaway"
          )
        }
        chips={
          chip &&
          (folded ? (
            <button type="button" className="gwp-fold-chip" tabIndex={-1} aria-hidden="true" onClick={() => setDrawer(true)}>
              <ChipView chip={chip} />
            </button>
          ) : (
            <ChipView chip={chip} />
          ))
        }
        actions={headActions}
        measure={chip?.text ?? ""}
      />
      {!folded && body}
      {folded && drawer && (
        <Drawer title="Giveaway" id="giveaway-drawer" aside={chip ? <ChipView chip={chip} /> : undefined} onClose={() => setDrawer(false)}>
          <div className="gw-panel gw-panel-drawer">{body}</div>
        </Drawer>
      )}
      {data.card && <RegularDrawer key={data.card.id} who={data.card} onClose={data.closeCard} />}
      {data.confirmDialog}
    </section>
  );
}

/** What the panel shows under its head, the same in the panel, in the drawer of a folded one and in the icon's. */
export function GiveawayView({ data, connection, chatters }: { data: GiveawayData; connection: ConnectionState | null; chatters: ChattersFeed }): ReactElement {
  const { shared, picking, setPicking } = data;
  if (!shared)
    return (
      <p className="small muted gwp-note">
        {connection !== "connected" ? "Giveaways show here once ShowSteward's background service is running." : "Loading…"}
      </p>
    );
  return <GiveawayBody shared={shared} picking={picking} setPicking={setPicking} chatters={chatters} />;
}

export function GiveawayBody({
  shared,
  picking,
  setPicking,
  chatters,
}: {
  shared: Shared;
  picking: boolean;
  setPicking: (on: boolean) => void;
  chatters: ChattersFeed;
}): ReactElement {
  const { now } = shared;
  const phase = panelPhase(now);
  if (!now || phase === "idle")
    return picking ? (
      <PickForm shared={shared} chatters={chatters} onBack={() => setPicking(false)} />
    ) : (
      <IdleBody shared={shared} onPick={() => setPicking(true)} />
    );
  const pretend = now.pretend ? (
    <p className="small muted gwp-pretend">Pretend entrants: nothing is said in chat, no Coins move and Twitch isn't asked.</p>
  ) : null;
  let view: { main: ReactNode; acts: ReactNode };
  switch (phase) {
    case "open":
      view = openView(shared, now);
      break;
    case "closed":
      view = { main: <ClosedMain shared={shared} now={now} />, acts: <ClosedActs shared={shared} now={now} /> };
      break;
    case "drawing":
      view = drawingView(now);
      break;
    case "winner":
      view = winnerView(shared, now);
      break;
    case "between":
      view = betweenView(shared, now);
      break;
    case "done":
      view = doneView(shared, now);
      break;
    case "cancelled":
      view = cancelledView(shared, now);
      break;
  }
  // The actions come first for the keyboard (D-55 "Tab goes Close entries, More, then the search and the list") and
  // are drawn at the foot (gwp-acts' order).
  return (
    <div className="gwp-body">
      <div className="gwp-acts">{view.acts}</div>
      <div className="gwp-main">
        {pretend}
        {view.main}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- nothing running

function IdleBody({ shared, onPick }: { shared: Shared; onPick: () => void }): ReactElement {
  const { state, games, nowMs, offline, busy, act, openStudio } = shared;
  const bridge = useBridge();
  const [chosen, setChosen] = useState<string | null>(null);
  // Held by id (lesson 46): one deleted meanwhile falls back to the first.
  const pickedId = state.saved.some((g) => g.id === chosen) ? chosen : (state.saved[0]?.id ?? null);
  const raffle = raffleLine(games, nowMs);
  const blocked = state.raffleRunning ? "A Coins raffle is running. Run a giveaway once it has ended." : null;
  return (
    <div className="gwp-body">
      <div className="gwp-main">
        {state.saved.length > 0 ? (
          <div className="row gwp-run">
            <select
              className="select grow"
              aria-label="Giveaway to run"
              value={pickedId ?? ""}
              disabled={offline}
              onChange={(e) => setChosen(e.currentTarget.value)}
            >
              {state.saved.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
            <Button
              label="Run"
              variant="primary"
              size="sm"
              disabled={offline || busy !== null || blocked !== null || pickedId === null}
              busy={busy === "run"}
              title={blocked ?? undefined}
              onClick={() => pickedId && void act("run", "Not started", () => bridge.request("giveaways.run", { id: pickedId }))}
            />
          </div>
        ) : (
          <p className="small muted">No saved giveaways yet. Make one with New giveaway, then run it from here.</p>
        )}
        <div className="row wrap gwp-idle-more">
          <Button
            label="Pick someone in chat now"
            icon="users"
            size="sm"
            disabled={offline || blocked !== null}
            title={blocked ?? undefined}
            onClick={onPick}
          />
          <Button label="New giveaway" icon="plus" variant="ghost" size="sm" onClick={() => openStudio(STUDIO_NEW)} />
        </div>
        {raffle && (
          <p className="small gwp-raffle" role="status">
            <Icon name="dice" size="sm" /> {raffle.text}
          </p>
        )}
        {raffle?.pretend && <p className="small muted gwp-pretend">{raffle.pretend}</p>}
        {blocked && <p className="small muted">{blocked}</p>}
        <p className="small muted gwp-last">{lastResultLine(state.history[0], nowMs)}</p>
      </div>
    </div>
  );
}

/** D-57 Pick someone in chat now: Twitch's list of who is in chat is read when Draw is pressed. */
function PickForm({ shared, chatters, onBack }: { shared: Shared; chatters: ChattersFeed; onBack: () => void }): ReactElement {
  const bridge = useBridge();
  const { offline, busy, act } = shared;
  const [followers, setFollowers] = useState(true);
  const [watched, setWatched] = useState(false);
  const [prize, setPrize] = useState("");
  const answer = chatters.answer;
  const draw = (): void =>
    void act(
      "pick",
      "Nobody picked",
      () => bridge.request("giveaways.pick", { prize: prize.trim(), draw: true, who: pickWho(followers, watched ? PICK_WATCH_MINUTES : null) }),
      { quiet: true },
    );
  return (
    <div className="gwp-body">
      <div className="gwp-acts">
        <Button label="Draw" icon="star" variant="primary" size="sm" disabled={offline || busy !== null} busy={busy === "pick"} onClick={draw} />
        <Button label="Back" variant="ghost" size="sm" onClick={onBack} />
      </div>
      <div className="gwp-main">
        <div className="gwp-chip-row">
          <Chip>Pick from chat</Chip>
        </div>
        {answer?.ok ? (
          <div className="gwp-big">
            <b className="num">{answer.total.toLocaleString("en-GB")}</b>
            <span>in your chat now, lurkers too</span>
          </div>
        ) : (
          <p className="small muted">Twitch's list of who is in your chat is read when you press Draw.</p>
        )}
        <div className="gwp-settings">
          <label className="gwp-setting">
            <b>Followers only</b>
            <Switch on={followers} onChange={setFollowers} label="Followers only" />
          </label>
          <label className="gwp-setting">
            <b>Watched at least {PICK_WATCH_MINUTES} minutes</b>
            <Switch on={watched} onChange={setWatched} label="Watched at least 10 minutes" />
          </label>
          <div className="gwp-setting">
            <div className="grow">
              <b>Prize</b>
              <span>Optional, for chat and History</span>
            </div>
            <input
              className="input gwp-prize"
              placeholder="A shout-out"
              aria-label="Prize"
              maxLength={GIVEAWAY_LIMITS.prize}
              value={prize}
              onChange={(e) => setPrize(e.currentTarget.value)}
              onKeyDown={(e) => e.key === "Enter" && draw()}
            />
          </div>
        </div>
        <span className="small muted">
          {/* D-57 draws "96 of them follow you": Twitch can't say without a question about each person, so it isn't guessed. */}
          {answer?.ok && followers ? `${PICK_FOLLOWS_UNKNOWN} ` : ""}You, your bot account and known bots are left out.
        </span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- open

function MoreMenu({ shared, now }: { shared: Shared; now: GiveawayNow }): ReactElement {
  const bridge = useBridge();
  const { act, askCancel, offline, busy } = shared;
  return (
    <MenuButton
      label="More"
      align="left"
      trigger={
        <button type="button" className="btn ghost sm" disabled={offline || busy !== null}>
          More <Icon name="down" size="sm" />
        </button>
      }
      items={() => [
        {
          label: "Send a reminder now",
          icon: "megaphone",
          onSelect: () => void act("remind", "Reminder not sent", () => bridge.request("giveaways.remind", {})),
        },
        ...(now.endsAt !== null
          ? [
              {
                label: "Add 5 minutes",
                icon: "clock" as const,
                onSelect: () => void act("addTime", "No time added", () => bridge.request("giveaways.addTime", {})),
              },
            ]
          : []),
        { label: "Cancel and give everything back…", icon: "x", danger: true, divider: true, onSelect: askCancel },
      ]}
    />
  );
}

function openView(shared: Shared, now: GiveawayNow): { main: ReactNode; acts: ReactNode } {
  return { main: <OpenMain shared={shared} now={now} />, acts: <OpenActs shared={shared} now={now} /> };
}

function OpenActs({ shared, now }: { shared: Shared; now: GiveawayNow }): ReactElement {
  const bridge = useBridge();
  const { act, offline, busy, state } = shared;
  return (
    <>
      <Button
        label="Close entries"
        variant="primary"
        size="sm"
        disabled={offline || busy !== null}
        busy={busy === "close"}
        onClick={() => void act("close", "Entries not closed", () => bridge.request("giveaways.close", {}))}
      />
      <MoreMenu shared={shared} now={now} />
      {!shared.small && (
        <>
          <span className="spacer" />
          <span className="small muted gwp-card-where">
            <Icon name="tv" size="sm" />{" "}
            {state.facts.cardLayouts > 0
              ? `Card in ${state.facts.cardLayouts.toLocaleString("en-GB")} layout${state.facts.cardLayouts === 1 ? "" : "s"}`
              : "Chat only"}
          </span>
        </>
      )}
    </>
  );
}

function OpenMain({ shared, now }: { shared: Shared; now: GiveawayNow }): ReactElement {
  const { nowMs } = shared;
  const progress = openProgress(now, nowMs);
  const restored = restoredBanner(now, nowMs);
  return (
    <>
      {restored && <Banner tone="info" icon="gift" title={restored.title} text={restored.text} asWritten />}
      <div className="gwp-prize-name">{now.prize}</div>
      <div className="gwp-ways">
        {wayChips(now).map((c) => (
          <Chip key={c.key} icon={c.icon}>
            {c.mono ? <span className="mono">{c.text}</span> : <>{c.text}</>}
          </Chip>
        ))}
      </div>
      {shared.small ? (
        <dl className="gwp-tiles">
          <div>
            <dt>Entered</dt>
            <dd className="num">{now.count.toLocaleString("en-GB")}</dd>
          </div>
          <div>
            <dt>{now.endsAt === null ? "Closes" : "Closes in"}</dt>
            <dd className="num">{now.endsAt === null ? "When you say" : clockLeft(now.endsAt - nowMs)}</dd>
          </div>
        </dl>
      ) : (
        <div className="row gwp-count-row">
          <div className="gwp-big grow">
            <b className="num">{now.count.toLocaleString("en-GB")}</b>
            <span>{countWords(now, nowMs)}</span>
          </div>
          {now.endsAt !== null && (
            <div className="gwp-left">
              <Icon name="clock" size="sm" />
              <span className="num">{clockLeft(now.endsAt - nowMs)}</span> left
            </div>
          )}
        </div>
      )}
      {progress !== null && !shared.small && (
        <div className="progress gwp-progress" aria-hidden="true">
          <i style={{ "--v": `${Math.round(progress * 100)}%` } as CSSProperties} />
        </div>
      )}
      {!shared.small && <EntryList shared={shared} now={now} />}
    </>
  );
}

/** D-55: the last 50 who tried, newest first, and a search of everyone who entered (giveaways.find). */
function EntryList({ shared, now }: { shared: Shared; now: GiveawayNow }): ReactElement {
  const bridge = useBridge();
  const { nowMs } = shared;
  const [find, setFind] = useState("");
  const [found, setFound] = useState<GiveawayFound | null>(null);
  const asked = useRef(0);
  const query = find.trim();
  // The newest search wins; it is asked again as people come in.
  useEffect(() => {
    const n = ++asked.current;
    if (!query) {
      setFound(null);
      return;
    }
    const timer = setTimeout(() => {
      bridge.request("giveaways.find", { find: query.slice(0, 100) }).then(
        (rows) => n === asked.current && setFound(rows),
        () => n === asked.current && setFound([]),
      );
    }, 200);
    return () => clearTimeout(timer);
  }, [bridge, query, now.count, now.run]);
  const rows = query ? (found ?? []) : now.recent;
  return (
    <>
      <div className="search gwp-search">
        <Icon name="search" size="sm" />
        <input
          className="input"
          type="search"
          placeholder="Find someone who entered"
          aria-label="Find someone who entered"
          maxLength={100}
          value={find}
          onChange={(e) => setFind(e.currentTarget.value)}
        />
      </div>
      {rows.length === 0 ? (
        <p className="small muted gwp-none">
          {query ? (found === null ? "Looking…" : `Nobody who entered matches "${query.slice(0, 40)}".`) : "Nobody has tried to enter yet."}
        </p>
      ) : (
        <ul className="gwp-entries" aria-label={query ? "Who entered, found" : "Who tried to enter, newest first"}>
          {rows.map((row, i) => {
            const how = entryHow(row, now);
            const fresh = !query && i === 0 && nowMs - row.at < ROW_NEW_MS;
            return (
              <li
                key={`${row.user.id}-${row.at}-${i}`}
                className={["gwp-entry", fresh ? "new" : null, how.refused ? "no" : null].filter(Boolean).join(" ")}
                title={how.refused ? row.refused?.why : undefined}
              >
                <b>{row.user.name || row.user.login}</b>
                <span className="gwp-how">
                  {how.icon && <Icon name={how.icon} size="sm" />} {how.text}
                </span>
                <time dateTime={new Date(row.at).toISOString()}>{agoShort(row.at, nowMs)}</time>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

// ---------------------------------------------------------------- closed

function ClosedMain({ shared, now }: { shared: Shared; now: GiveawayNow }): ReactElement {
  const { nowMs } = shared;
  const restored = restoredBanner(now, nowMs);
  return (
    <>
      {restored && <Banner tone="info" icon="gift" title={restored.title} text={restored.text} asWritten />}
      {now.prize && <div className="gwp-prize-name">{now.prize}</div>}
      <div className="gwp-big">
        <b className="num">{now.count.toLocaleString("en-GB")}</b>
        <span>{countWords(now, nowMs)}</span>
      </div>
      {now.kind === "entries" && <WheelSwitch key={now.run} shared={shared} now={now} />}
      {now.kind === "pick" && <span className="small muted">You, your bot account and known bots are left out.</span>}
      {inChatUnknown(now) && <InChatUnknown />}
    </>
  );
}

/** The Names on the wheel choice, held per run while entries are closed; Draw a winner reads it. */
const wheelChoices = new Map<string, boolean>();

function WheelSwitch({ shared, now }: { shared: Shared; now: GiveawayNow }): ReactElement {
  const choice = wheelChoice(now, setupOf(shared.state.saved, now));
  const [on, setOn] = useState(wheelChoices.get(now.run) ?? choice.on);
  const shown = choice.usable && on;
  return (
    <label className={choice.usable ? "gwp-setting" : "gwp-setting gwp-off"}>
      <div className="grow">
        <b>Names on the wheel</b>
        <span>{choice.text}</span>
      </div>
      <Switch
        on={shown}
        disabled={!choice.usable}
        label="Names on the wheel"
        onChange={(v) => {
          wheelChoices.set(now.run, v);
          setOn(v);
        }}
      />
    </label>
  );
}

function ClosedActs({ shared, now }: { shared: Shared; now: GiveawayNow }): ReactElement {
  const bridge = useBridge();
  const { act, offline, busy, askCancel, state } = shared;
  const draw = (): void => {
    const choice = wheelChoice(now, setupOf(state.saved, now));
    const wheel = choice.usable && (wheelChoices.get(now.run) ?? choice.on);
    void act("draw", "Not drawn", () => bridge.request("giveaways.draw", { look: now.kind === "pick" ? "card" : wheel ? "wheel" : "card" }), { quiet: true });
  };
  return (
    <>
      <Button
        label={now.kind === "pick" ? "Draw" : "Draw a winner"}
        icon="star"
        variant="primary"
        size="sm"
        disabled={offline || busy !== null}
        busy={busy === "draw"}
        onClick={draw}
      />
      {now.kind === "entries" && (
        <Button
          label="Open again"
          variant="ghost"
          size="sm"
          disabled={offline || busy !== null}
          busy={busy === "reopen"}
          onClick={() => void act("reopen", "Not opened again", () => bridge.request("giveaways.reopen", {}))}
        />
      )}
      <span className="spacer" />
      <Button label="Cancel…" variant="ghost" size="sm" className="danger" disabled={offline || busy !== null} onClick={askCancel} />
    </>
  );
}

function InChatUnknown(): ReactElement {
  return (
    <Banner
      tone="warn"
      icon="users"
      title="Nobody was left out for being away"
      text="Twitch didn't answer with its list of who is in chat, so everyone who entered was in the draw."
    />
  );
}

// ---------------------------------------------------------------- drawing

function drawingView(now: GiveawayNow): { main: ReactNode; acts: ReactNode } {
  const wheel = now.drawingUntil === null;
  return {
    main: (
      <div className="gwp-shuffle" role="status">
        <span className="gwp-spin" aria-hidden="true" />
        <b>{wheel ? "Spinning the wheel…" : "Drawing…"}</b>
        <span>Showing on stream now. You see the winner when viewers do.</span>
      </div>
    ),
    acts: null,
  };
}

// ---------------------------------------------------------------- the winner

function WinnerCard({ shared, now, w }: { shared: Shared; now: GiveawayNow; w: GiveawayWinner }): ReactElement {
  const { nowMs } = shared;
  const claim = claimLeft(w, now.claimSeconds, nowMs);
  const line = winnerLine(w, now.claimSeconds);
  const facts = winnerFacts(w, nowMs);
  const showChat = w.chatSince.length > 0 || (now.claimSeconds !== null && w.state === "waiting");
  const tone = w.state === "answered" ? "ok" : w.state === "timedOut" ? "out" : "";
  const name = w.user.name || w.user.login;
  return (
    <div className={`gwp-win ${tone}`.trim()}>
      <div className="gwp-who">
        <span className="avatar" aria-hidden="true">
          {name.charAt(0).toUpperCase()}
        </span>
        <div className="grow">
          <b className="gwp-win-name">{name}</b>
          <div className={line.tone ? `small gwp-${line.tone}` : "small muted"}>{line.text}</div>
        </div>
        {claim && (
          <div
            className={claim.out ? "gwp-ring out" : "gwp-ring"}
            style={{ "--gwp-v": `${Math.round(claim.fraction * 100)}%` } as CSSProperties}
            role="timer"
            aria-label={claim.out ? "Time ran out" : `${claim.text} left to answer`}
          >
            <b className="num">{claim.text}</b>
          </div>
        )}
      </div>
      {facts.length > 0 && (
        <div className="gwp-facts">
          {facts.map((f) => (
            <Chip key={f.text} tone={f.tone ?? undefined} icon={f.icon}>
              {f.text}
            </Chip>
          ))}
        </div>
      )}
      {showChat && (
        <div className="gwp-since">
          <div className="gwp-since-h">Their chat since the draw</div>
          {w.chatSince.length === 0 ? (
            <div className="small muted gwp-since-none">Nothing yet</div>
          ) : (
            w.chatSince.map((m, i) => (
              <div key={`${m.at}-${i}`} className="gwp-since-line">
                <time className="num">{timeOfDay(m.at)}</time>
                <span>{m.text}</span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

function AcceptedList({ now, shared }: { now: GiveawayNow; shared: Shared }): ReactElement | null {
  const rows = placeRows(now, shared.nowMs).filter((r) => r.winner?.state === "accepted");
  if (rows.length === 0) return null;
  return (
    <div className="gwp-wl">
      {rows.map((r) => (
        <div key={r.place}>
          <span className="gwp-n">{r.place}</span>
          <b className="grow">{r.winner!.user.name}</b>
          <span className="small muted">accepted</span>
        </div>
      ))}
    </div>
  );
}

function winnerView(shared: Shared, now: GiveawayNow): { main: ReactNode; acts: ReactNode } {
  if (now.mode === "allAtOnce" && now.winnersWanted > 1) return allAtOnceView(shared, now);
  const w = latestWaiting(now);
  if (!w) return { main: null, acts: null };
  return {
    main: (
      <>
        {now.prize && <div className="gwp-prize-name">{now.prize}</div>}
        <AcceptedList now={now} shared={shared} />
        <WinnerCard shared={shared} now={now} w={w} />
        {w.state === "timedOut" && <span className="small muted">Nothing happens until you choose.</span>}
        {inChatUnknown(now) && <InChatUnknown />}
      </>
    ),
    acts: <WinnerActs shared={shared} now={now} w={w} />,
  };
}

function WinnerActs({ shared, now, w }: { shared: Shared; now: GiveawayNow; w: GiveawayWinner }): ReactElement {
  const bridge = useBridge();
  const { act, offline, busy, openCard } = shared;
  const out = w.state === "timedOut";
  const off = offline || busy !== null;
  const accept = (
    <Button
      key="accept"
      label={out ? "Accept anyway" : "Accept"}
      variant={out ? "default" : "primary"}
      size="sm"
      disabled={off}
      busy={busy === "accept"}
      onClick={() => void act("accept", "Not accepted", () => bridge.request("giveaways.accept", { place: w.place }))}
    />
  );
  const again = (
    <Button
      key="again"
      label="Draw again"
      icon="refresh"
      variant={out ? "primary" : "default"}
      size="sm"
      disabled={off}
      busy={busy === "redraw"}
      onClick={() => void act("redraw", "Not drawn again", () => bridge.request("giveaways.redraw", { place: w.place }), { quiet: true })}
    />
  );
  return (
    <>
      {out ? [again, accept] : [accept, again]}
      <span className="spacer" />
      {!now.pretend && (
        <Button label="Their card" variant="ghost" size="sm" onClick={() => openCard({ id: w.user.id, login: w.user.login, name: w.user.name })} />
      )}
    </>
  );
}

function allAtOnceView(shared: Shared, now: GiveawayNow): { main: ReactNode; acts: ReactNode } {
  return { main: <AllAtOnceMain shared={shared} now={now} />, acts: <AllAtOnceActs shared={shared} now={now} /> };
}

function AllAtOnceMain({ shared, now }: { shared: Shared; now: GiveawayNow }): ReactElement {
  const bridge = useBridge();
  const { act, offline, busy, nowMs, openCard } = shared;
  return (
    <>
      {now.prize && <div className="gwp-prize-name">{now.prize}</div>}
      <div className="gwp-wl">
        {placeRows(now, nowMs).map((r) => (
          <div key={r.place} className={r.winner ? undefined : "wait"}>
            <span className="gwp-n">{r.place}</span>
            {r.winner ? (
              <>
                <button
                  type="button"
                  className="gwp-name-btn grow"
                  disabled={now.pretend}
                  title={now.pretend ? undefined : "Their card"}
                  onClick={() => openCard({ id: r.winner!.user.id, login: r.winner!.user.login, name: r.winner!.user.name })}
                >
                  {r.winner.user.name}
                </button>
                <span className={r.tone ? `small gwp-${r.tone}` : "small muted"}>{r.status}</span>
                {isWaiting(r.winner) && (
                  <Button
                    label="Draw again"
                    variant="ghost"
                    size="sm"
                    aria-label={`Draw again for ${r.winner.user.name}`}
                    disabled={offline || busy !== null}
                    busy={busy === `redraw-${r.place}`}
                    onClick={() =>
                      void act(`redraw-${r.place}`, "Not drawn again", () => bridge.request("giveaways.redraw", { place: r.place }), { quiet: true })
                    }
                  />
                )}
              </>
            ) : (
              <span className="grow muted">{r.status}</span>
            )}
          </div>
        ))}
      </div>
      {inChatUnknown(now) && <InChatUnknown />}
    </>
  );
}

function AllAtOnceActs({ shared, now }: { shared: Shared; now: GiveawayNow }): ReactElement {
  const bridge = useBridge();
  const { act, offline, busy } = shared;
  const waiting = now.winners.filter(isWaiting).length;
  return (
    <Button
      label={`Accept all ${waiting.toLocaleString("en-GB")}`}
      variant="primary"
      size="sm"
      disabled={offline || busy !== null || waiting === 0}
      busy={busy === "accept"}
      onClick={() => void act("accept", "Not accepted", () => bridge.request("giveaways.accept", { place: null }))}
    />
  );
}

function betweenView(shared: Shared, now: GiveawayNow): { main: ReactNode; acts: ReactNode } {
  return {
    main: (
      <>
        {now.prize && <div className="gwp-prize-name">{now.prize}</div>}
        <div className="gwp-wl">
          {placeRows(now, shared.nowMs).map((r) => (
            <div key={r.place} className={r.winner ? undefined : "wait"}>
              <span className="gwp-n">{r.place}</span>
              {r.winner ? (
                <>
                  <b className="grow">{r.winner.user.name}</b>
                  <span className="small muted">{r.status}</span>
                </>
              ) : (
                <span className="grow muted">{r.status}</span>
              )}
            </div>
          ))}
        </div>
      </>
    ),
    acts: <BetweenActs shared={shared} now={now} />,
  };
}

function BetweenActs({ shared, now }: { shared: Shared; now: GiveawayNow }): ReactElement {
  const bridge = useBridge();
  const { act, offline, busy } = shared;
  const accepted = acceptedCount(now);
  return (
    <>
      <Button
        label="Draw another"
        icon="star"
        variant="primary"
        size="sm"
        disabled={offline || busy !== null}
        busy={busy === "draw"}
        onClick={() => void act("draw", "Not drawn", () => bridge.request("giveaways.draw", { look: null }), { quiet: true })}
      />
      <Button
        label={`End with ${accepted.toLocaleString("en-GB")}`}
        variant="ghost"
        size="sm"
        disabled={offline || busy !== null}
        busy={busy === "end"}
        onClick={() => void act("end", "Not ended", () => bridge.request("giveaways.end", {}))}
      />
    </>
  );
}

// ---------------------------------------------------------------- done and cancelled

function RunAnother({ shared }: { shared: Shared }): ReactElement {
  const bridge = useBridge();
  const { act, offline, busy } = shared;
  return (
    <Button
      label="Run another"
      size="sm"
      disabled={offline || busy !== null}
      busy={busy === "dismiss"}
      onClick={() => void act("dismiss", "Not cleared", () => bridge.request("giveaways.dismiss", {}), { quiet: true })}
    />
  );
}

function doneView(shared: Shared, now: GiveawayNow): { main: ReactNode; acts: ReactNode } {
  const words = doneWords(now, setupOf(shared.state.saved, now));
  return {
    main: (
      <>
        {now.prize && <div className="gwp-prize-name">{now.prize}</div>}
        <div className="gwp-win ok">
          <div className="gwp-who">
            <Icon name="gift" size="lg" className="gwp-good" />
            <div className="grow">
              <b className="gwp-win-name">{words.title}</b>
              <div className="small muted">{words.line}</div>
            </div>
          </div>
        </div>
        <span className="small muted">{words.stored}</span>
      </>
    ),
    acts: (
      <>
        <RunAnother shared={shared} />
        <Button label="History" variant="ghost" size="sm" onClick={() => shared.openStudio(STUDIO_HISTORY)} />
      </>
    ),
  };
}

function cancelledView(shared: Shared, now: GiveawayNow): { main: ReactNode; acts: ReactNode } {
  const banners = cancelledBanners(now);
  return {
    main: (
      <>
        {now.prize && <div className="gwp-prize-name">{now.prize}</div>}
        {banners && <Banner tone="good" title={banners.given.title} text={banners.given.text} asWritten />}
        {banners?.refused && <Banner tone="warn" icon="award" title={banners.refused.title} text={banners.refused.text} asWritten />}
      </>
    ),
    acts: <RunAnother shared={shared} />,
  };
}
