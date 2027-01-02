/**
 * Channel rewards in the Studio (mock-ups S-14 Channel rewards and X-12 Not an Affiliate yet,
 * docs/v2/mockups/studio.html and states.html), and the way into S-15's editor (reward-editor.tsx).
 *
 *   #rewards         S-14: rewards made in ShowSteward (On, Reward with a Hidden, Paused or Used up
 *                    chip, Cost, Limits, What plays, Done, Test, Edit; over 12 of them, Find a reward
 *                    and Sort by: UX-064), then those made elsewhere, which can be seen but not
 *                    changed, each with "Recreate in ShowSteward"; or X-12 when Twitch has not given
 *                    the channel points. Both lists are in the streamer's own order (decision 109),
 *                    put right with each row's grip, by dragging or with the arrow keys.
 *   #rewards/new     S-15 for a new reward.
 *   #rewards/<id>    S-15 for a reward ShowSteward made.
 *
 * Everything comes from the Core's rewards.* methods; `rewards.changed` says when to ask again.
 */
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type DragEvent,
  type FormEvent,
  type ReactElement,
} from "react";
import { REWARD_LIMITS, type AlertsCatalogue, type Reward, type RewardsPage, type TwitchFeature } from "@showsteward/protocol";
import { autofocus, Banner, Button, Dialog, EmptyState, Icon, PageHeader, Switch, useToaster } from "@showsteward/ui";
import type { ConnectionState, ShowStewardBridge } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { clockText, failureText } from "../commands/commands-format.js";
import { isActivationLink } from "../status/twitch-format.js";
import { RewardEditor } from "./reward-editor.js";
import { RewardSoundCell } from "../sounds/sounds-links.js";
import {
  AFFILIATE_HELP,
  checkedAgain,
  doneText,
  FIND_FROM,
  keepRewards,
  limitsCell,
  pointsText,
  recreateName,
  REWARD_SORTS,
  rewardStatus,
  shownRewards,
  twitchRewardsPage,
  usedText,
  type RewardSort,
} from "./rewards-format.js";

// ---------- data ----------

export type RewardsLoad = { kind: "loading" } | { kind: "error" } | { kind: "ready"; page: RewardsPage };

export interface RewardsData {
  state: RewardsLoad;
  /** Asks again; answers with the newest page, or null when the Core did not answer. */
  load: () => Promise<RewardsPage | null>;
}

/**
 * The rewards page, loaded when the Core is there and again whenever rewards or rules change. A
 * refresh Twitch does not answer keeps the rewards it had, so an open editor keeps its reward.
 */
export function useRewardsData(bridge: ShowStewardBridge, connection: ConnectionState | null): RewardsData {
  const [state, setState] = useState<RewardsLoad>({ kind: "loading" });
  const busy = useRef<Promise<RewardsPage | null> | null>(null);
  /** Asked for again while a request was on its way: that answer may be from before the change. */
  const again = useRef(false);
  const load = useCallback((): Promise<RewardsPage | null> => {
    if (busy.current) {
      again.current = true;
      return busy.current;
    }
    busy.current = (async () => {
      let page: RewardsPage | null;
      do {
        again.current = false;
        page = await bridge.request("rewards.list", {}).catch(() => null);
        const got = page;
        setState((s) => (got ? { kind: "ready", page: keepRewards(s.kind === "ready" ? s.page : null, got) } : s.kind === "ready" ? s : { kind: "error" }));
      } while (again.current);
      return page;
    })().finally(() => {
      busy.current = null;
    });
    return busy.current;
  }, [bridge]);
  useEffect(() => {
    if (connection !== "connected") return;
    void load();
    const stops = [
      bridge.subscribe("rewards.changed", () => void load()),
      bridge.subscribe("settings.changed", ({ area }) => {
        if (area === "rules") void load();
      }),
      bridge.subscribe("twitch.auth", () => void load()),
    ];
    return () => {
      for (const stop of stops) stop();
    };
  }, [bridge, connection, load]);
  return { state, load };
}

// ---------- the title bar's reward name ----------

let openReward: { id: string; name: string } | null = null;
let openVersion = 0;
const openListeners = new Set<() => void>();

function setOpenReward(next: { id: string; name: string } | null): void {
  if (openReward?.id === next?.id && openReward?.name === next?.name) return;
  openReward = next;
  openVersion++;
  for (const listener of openListeners) listener();
}

/** The name of the reward open in S-15, for the Studio's title bar. */
export const openRewardName = (id: string): string | undefined => (openReward?.id === id ? openReward.name : undefined);
export const subscribeOpenReward = (listener: () => void): (() => void) => {
  openListeners.add(listener);
  return () => openListeners.delete(listener);
};
export const openRewardVersion = (): number => openVersion;

/** Keeps the title bar on the reward being edited. */
export function useOpenRewardTitle(id: string | null, name: string): void {
  useEffect(() => {
    setOpenReward(id ? { id, name } : null);
  }, [id, name]);
  useEffect(() => () => setOpenReward(null), []);
}

/** Re-renders when the reward open in S-15 changes its name. */
export const useOpenRewardVersion = (): number => useSyncExternalStore(subscribeOpenReward, openRewardVersion);

// ---------- permission ----------

/** "Allow on Twitch": a new sign-in that adds the rewards permission, as the rule editor does. */
export function useAllowOnTwitch(): (feature: TwitchFeature) => Promise<void> {
  const bridge = useBridge();
  const toaster = useToaster();
  return async (feature) => {
    try {
      const signIn = await bridge.request("twitch.signIn", { slot: "broadcaster", features: [feature] });
      if (isActivationLink(signIn.verificationUri)) window.open(signIn.verificationUri, "_blank", "noopener");
      toaster.show({ kind: "done", title: "Twitch's page is open in your browser", text: `Enter the code ${signIn.userCode} there if Twitch asks for it.` });
    } catch (err) {
      toaster.show({ kind: "problem", title: "Twitch sign-in did not start", text: failureText(err, "change") });
    }
  };
}

// ---------- the screen ----------

export interface RewardsScreenProps {
  hash: string;
  connection: ConnectionState | null;
  /** The animations to pick from (the Alerts screens' catalogue); null until it has loaded. */
  catalogue: AlertsCatalogue | null;
  /** Reads the catalogue again (a copy made to edit). */
  refreshCatalogue: () => Promise<void>;
}

export function RewardsScreen({ hash, connection, catalogue, refreshCatalogue }: RewardsScreenProps): ReactElement {
  const bridge = useBridge();
  const data = useRewardsData(bridge, connection);
  const part = hash.split("/")[1];
  if (part) {
    let id: string;
    try {
      id = decodeURIComponent(part);
    } catch {
      id = part;
    }
    return <RewardEditor key={id} id={id === "new" ? null : id} data={data} catalogue={catalogue} refreshCatalogue={refreshCatalogue} />;
  }
  return <RewardsList data={data} />;
}

/** Tests a reward as its redemption would play: its rule, or the Channel reward alert. Nothing reaches Twitch. */
export function useRewardTest(): (reward: Pick<Reward, "title" | "cost" | "rule" | "skipQueue">) => Promise<void> {
  const bridge = useBridge();
  const toaster = useToaster();
  return async (reward) => {
    try {
      if (reward.rule) {
        // "I'll approve each one" plays once the redemption is accepted: its second trigger.
        const result = await bridge.request("rules.test", { id: reward.rule, sample: { trigger: reward.skipQueue ? 0 : 1 } });
        toaster.show(
          result.fired
            ? { kind: "done", title: "Test redemption played", text: "No points were spent. Nothing was sent to Twitch." }
            : { kind: "warning", title: "The test did not play", text: result.message },
        );
        return;
      }
      const alerts = await bridge.request("alerts.list", {});
      const alert = alerts.alerts.find((a) => a.type === "reward");
      if (!alert) {
        toaster.show({ kind: "warning", title: "Nothing to test", text: "This reward plays nothing of its own, and there is no Channel reward alert." });
        return;
      }
      const result = await bridge.request("alerts.test", { id: alert.id, sample: { reward: reward.title.slice(0, 45), amount: reward.cost } });
      toaster.show(
        result.played.length
          ? { kind: "done", title: "Test redemption played", text: "The Channel reward alert played. No points were spent." }
          : { kind: "warning", title: "The test did not play", text: result.message },
      );
    } catch (err) {
      toaster.show({ kind: "problem", title: "Could not test the reward", text: failureText(err, "change") });
    }
  };
}

/** A reward's place among those of its own list, and what its row and its grip need to change it. */
interface Place {
  at: number;
  of: number;
  /** One is dragged over this one: where it would go. */
  over: "above" | "below" | undefined;
  onKey: (up: boolean) => void;
  start: (event: DragEvent<HTMLButtonElement>) => void;
  end: () => void;
  dragOver: (event: DragEvent<HTMLElement>) => void;
  drop: (event: DragEvent<HTMLElement>) => void;
}

/** The rewards in the streamer's own order, as the page shows them: at once where they were put, whatever Twitch answers. */
function useOwnOrder(rewards: readonly Reward[], reload: () => Promise<unknown>) {
  const bridge = useBridge();
  const toaster = useToaster();
  const root = useRef<HTMLElement>(null);
  const dragged = useRef<string | null>(null);
  const [over, setOver] = useState<{ id: string; below: boolean } | null>(null);
  const [said, setSaid] = useState("");
  const [moved, setMoved] = useState<{ from: readonly Reward[]; ids: string[] } | null>(null);
  const [focusGrip, setFocusGrip] = useState<{ id: string } | null>(null);
  // The Core's own list, which came since, is the newer.
  const ids = moved?.from === rewards ? moved.ids : null;
  const ordered = ids ? [...rewards].sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)) : [...rewards];

  // A reward moved from the keyboard keeps the focus on its grip, wherever it is now (lesson 104).
  useLayoutEffect(() => {
    if (focusGrip) root.current?.querySelector<HTMLElement>(`[data-reward="${CSS.escape(focusGrip.id)}"] .alerts-grip`)?.focus();
  }, [focusGrip, moved]);

  async function move(list: readonly Reward[], reward: Reward, to: number, words: string, byKeys: boolean): Promise<void> {
    const from = list.indexOf(reward);
    if (from < 0 || to < 0 || to >= list.length || to === from) return;
    const next = list.filter((r) => r !== reward);
    next.splice(to, 0, reward);
    const others = ordered.filter((r) => !list.includes(r));
    setMoved({ from: rewards, ids: [...next, ...others].map((r) => r.id) });
    if (byKeys) setFocusGrip({ id: reward.id });
    setSaid(`Moved ${reward.title} ${words}, ${to + 1} of ${list.length}`);
    try {
      await bridge.request("rewards.move", { id: reward.id, before: next[to + 1]?.id ?? null });
    } catch (err) {
      setMoved(null);
      setSaid("");
      toaster.show({ kind: "problem", title: `Could not move "${reward.title}"`, text: failureText(err, "change") });
      await reload();
    }
  }

  /** This reward's place in the list it is shown in. */
  const placeOf = (list: readonly Reward[], reward: Reward): Place => {
    const at = list.indexOf(reward);
    const below = (id: string): boolean => list.findIndex((r) => r.id === id) < at;
    return {
      at,
      of: list.length,
      over: over?.id === reward.id ? (over.below ? "below" : "above") : undefined,
      onKey: (up) => void move(list, reward, at + (up ? -1 : 1), up ? "up" : "down", true),
      start: (event) => {
        dragged.current = reward.id;
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", reward.title);
        const row = event.currentTarget.closest("[data-reward]");
        if (row) event.dataTransfer.setDragImage(row, 12, 12);
      },
      end: () => {
        dragged.current = null;
        setOver(null);
      },
      dragOver: (event) => {
        const from = dragged.current;
        // One of the other list has no place in this one.
        if (from === null || !list.some((r) => r.id === from)) return;
        event.preventDefault();
        const next = from === reward.id ? null : { id: reward.id, below: below(from) };
        if (next?.id !== over?.id || next?.below !== over?.below) setOver(next);
      },
      drop: (event) => {
        const moving = list.find((r) => r.id === dragged.current);
        if (!moving) return;
        event.preventDefault();
        dragged.current = null;
        setOver(null);
        void move(list, moving, at, `to place ${at + 1}`, false);
      },
    };
  };
  return { root, ordered, placeOf, said };
}

function RewardGrip({ reward, place }: { reward: Reward; place: Place }): ReactElement {
  return (
    <button
      className="alerts-grip hit"
      type="button"
      draggable
      aria-label={`Move ${reward.title}, ${place.at + 1} of ${place.of}`}
      title="Drag to move, or use the up and down arrow keys"
      onKeyDown={(event) => {
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
        event.preventDefault();
        place.onKey(event.key === "ArrowUp");
      }}
      onDragStart={place.start}
      onDragEnd={place.end}
    >
      <Icon name="grip" size="sm" />
    </button>
  );
}

/** How many made-elsewhere rewards show before "Show all". */
const ELSEWHERE_SHOWN = 3;
const NONE: readonly Reward[] = [];

function RewardsList({ data }: { data: RewardsData }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const auth = useTopic("twitch.auth");
  const allow = useAllowOnTwitch();
  const test = useRewardTest();
  const [showAll, setShowAll] = useState(false);
  const [find, setFind] = useState("");
  const [sort, setSort] = useState<RewardSort>("order");
  const [recreating, setRecreating] = useState<Reward | null>(null);
  const [switching, setSwitching] = useState<Readonly<Record<string, boolean>>>({});
  const own = useOwnOrder(data.state.kind === "ready" ? data.state.page.rewards : NONE, data.load);
  const login = auth?.broadcaster.account?.login ?? null;
  const canManage = auth?.broadcaster.status === "signed-in" && auth.broadcaster.granted.includes("rewards");

  const head = (count: number | null, newOk: boolean) => (
    <PageHeader
      title="Channel rewards"
      headingId="rewards-title"
      lead="Things viewers spend channel points on. Rewards made here can play an animation and be marked as done for you."
      actions={
        <>
          {count !== null && (
            <span className="chip" title={`Twitch allows ${REWARD_LIMITS.maxRewards} custom rewards a channel`}>
              {usedText(count)}
            </span>
          )}
          {newOk ? (
            <a className="btn primary" href="#rewards/new">
              <Icon name="plus" size="sm" /> New reward
            </a>
          ) : (
            <button
              className="btn primary"
              type="button"
              disabled
              title={count !== null && count >= REWARD_LIMITS.maxRewards ? "Twitch allows 50 rewards a channel." : undefined}
            >
              <Icon name="plus" size="sm" /> New reward
            </button>
          )}
        </>
      }
    />
  );

  if (data.state.kind === "loading")
    return (
      <section className="rewards-page" aria-labelledby="rewards-title">
        {head(null, false)}
        <div className="empty">
          <span className="spinner" aria-hidden="true" />
          <p>Asking Twitch for your rewards…</p>
        </div>
      </section>
    );
  if (data.state.kind === "error")
    return (
      <section className="rewards-page" aria-labelledby="rewards-title">
        {head(null, false)}
        <Banner
          tone="warn"
          title="Your rewards could not be loaded"
          text="ShowSteward's background service did not answer. They load again as soon as it does."
          actions={<Button label="Try again" size="sm" onClick={() => void data.load()} />}
        />
      </section>
    );

  const page = data.state.page;
  if (page.status === "not-affiliate") return <NotAffiliate page={page} reload={data.load} />;
  // Twitch did not answer this time: the rewards from its last answer stay, under a line that says so.
  const kept = page.status === "unavailable" && page.rewards.length > 0;
  if (page.status !== "ready" && !kept)
    return (
      <section className="rewards-page" aria-labelledby="rewards-title">
        {head(null, false)}
        <div className="panel">
          <EmptyState
            icon="award"
            title={page.status === "not-signed-in" ? "Connect Twitch to see your rewards" : "Twitch did not answer"}
            text={page.message ?? undefined}
            asWritten
            action={<Button label="Try again" size="sm" onClick={() => void data.load()} />}
          />
        </div>
      </section>
    );

  const mine = own.ordered.filter((r) => r.madeHere);
  // Over 12 rewards: Find a reward and Sort by (UX-064).
  const finding = mine.length > FIND_FROM;
  const listed = finding ? shownRewards(mine, find, sort) : mine;
  // In another order, or with some of them out of sight, there is no telling where one would go.
  const moving = mine.length > 1 && (!finding || (sort === "order" && find.trim() === ""));
  const elsewhere = own.ordered.filter((r) => !r.madeHere);
  const shown = showAll ? elsewhere : elsewhere.slice(0, ELSEWHERE_SHOWN);

  async function setEnabled(reward: Reward, enabled: boolean): Promise<void> {
    setSwitching((s) => ({ ...s, [reward.id]: enabled }));
    try {
      await bridge.request("rewards.setEnabled", { id: reward.id, enabled });
      await data.load();
    } catch (err) {
      toaster.show({
        kind: "problem",
        title: enabled ? `Could not show "${reward.title}"` : `Could not hide "${reward.title}"`,
        text: failureText(err, "change"),
      });
    } finally {
      setSwitching((s) => {
        const next = { ...s };
        delete next[reward.id];
        return next;
      });
    }
  }

  const newOk = canManage && page.rewards.length < REWARD_LIMITS.maxRewards;
  return (
    <section className="rewards-page" aria-labelledby="rewards-title" ref={own.root}>
      <span className="sr-only" role="status">
        {own.said}
      </span>
      {head(page.rewards.length, newOk)}
      {kept && (
        <Banner
          tone="warn"
          title="Twitch did not answer"
          text={`These are your rewards from the last time it did. ${page.message ?? ""}`.trim()}
          asWritten
          actions={<Button label="Try again" size="sm" onClick={() => void data.load()} />}
          className="rewards-banner"
        />
      )}
      {auth?.broadcaster.status === "signed-in" && !canManage && (
        <Banner
          tone="warn"
          title="ShowSteward needs Twitch's permission to make and change rewards"
          text="It can already see your rewards and play an animation when one is redeemed. To make, change, pause or mark rewards as done, allow it on Twitch."
          actions={<Button label="Allow on Twitch" size="sm" onClick={() => void allow("rewards")} />}
          className="rewards-banner"
        />
      )}
      {finding && (
        <div className="row rewards-find">
          <input
            className="input rewards-find-box"
            type="search"
            placeholder="Find a reward"
            aria-label="Find a reward"
            autoComplete="off"
            value={find}
            onChange={(e) => setFind(e.currentTarget.value)}
          />
          <span className="spacer" />
          <label className="small muted" htmlFor="rewards-sort">
            Sort by
          </label>
          <select id="rewards-sort" className="select rewards-sort" value={sort} onChange={(e) => setSort(e.currentTarget.value as RewardSort)}>
            {REWARD_SORTS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
      )}
      <h2 className="sec-title rewards-h">Made in ShowSteward · {mine.length}</h2>
      <div className="panel">
        {finding && listed.length === 0 ? (
          <EmptyState
            icon="search"
            title="No reward matches"
            text={`None of your ${mine.length} rewards has "${find.trim()}" in its name or description.`}
            asWritten
            action={<Button label="Show them all" size="sm" onClick={() => setFind("")} />}
          />
        ) : mine.length === 0 ? (
          <EmptyState
            icon="award"
            title="No rewards made here yet"
            text="A reward made here can play an animation and be marked as done for you."
            action={
              newOk ? (
                <a className="btn sm" href="#rewards/new">
                  New reward
                </a>
              ) : undefined
            }
          />
        ) : (
          <table className="table rewards-table">
            <caption className="sr-only">Rewards made in ShowSteward</caption>
            <thead>
              <tr>
                {moving && (
                  <th scope="col" className="rewards-col-grip">
                    <span className="sr-only">Order</span>
                  </th>
                )}
                <th scope="col" className="rewards-col-on">
                  On
                </th>
                <th scope="col">Reward</th>
                <th scope="col" className="rewards-col-cost">
                  Cost
                </th>
                <th scope="col" className="rewards-col-wide">
                  Limits
                </th>
                <th scope="col" className="rewards-col-wide">
                  What plays
                </th>
                <th scope="col" className="rewards-col-done">
                  Done
                </th>
                <th scope="col">
                  <span className="sr-only">Test and edit</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {listed.map((r) => {
                const on = switching[r.id] ?? r.enabled;
                const dim = on ? undefined : "dim";
                const status = rewardStatus({ ...r, enabled: on });
                const place = own.placeOf(mine, r);
                return (
                  <tr key={r.id} className={on ? undefined : "off"} data-reward={r.id} data-over={place.over} onDragOver={place.dragOver} onDrop={place.drop}>
                    {moving && (
                      <td className="rewards-col-grip">
                        <RewardGrip reward={r} place={place} />
                      </td>
                    )}
                    <td>
                      <Switch
                        label={`${r.title} shown to viewers`}
                        on={on}
                        disabled={!canManage || r.id in switching}
                        onChange={(next) => void setEnabled(r, next)}
                      />
                    </td>
                    <td>
                      <div className="row rewards-name-row">
                        <span className="sw rewards-sw" style={{ background: r.colour, opacity: on ? 1 : 0.5 }} aria-hidden="true" />
                        <a className="rewards-name" href={`#rewards/${encodeURIComponent(r.id)}`}>
                          <b className={dim}>{r.title}</b>
                        </a>
                        {status && (
                          <span className={`chip rewards-status${status.tone === "warn" ? " warn" : ""}`} title={status.help}>
                            {status.label}
                            <span className="sr-only">{`: ${status.help}`}</span>
                          </span>
                        )}
                      </div>
                      {/* In a narrow page, Limits and What plays fold under the name (the mock-up's portrait frame). */}
                      <div className={`small muted rewards-sub ${dim ?? ""}`}>
                        {[
                          r.cooldownSeconds === null && r.maxPerStream === null ? "No limits" : limitsCell(r),
                          r.happens.sound ? `Plays the sound #${r.happens.sound.name}` : r.happens.summary,
                        ].join(" · ")}
                      </div>
                    </td>
                    <td className={`num rewards-col-cost ${dim ?? ""}`}>{pointsText(r.cost)}</td>
                    <td className={`small rewards-col-wide ${dim ?? ""}`}>{limitsCell(r)}</td>
                    <td className={`small rewards-col-wide ${dim ?? ""}`}>
                      {/* Decision record 66: a sound's reward opens the sound (S-14). */}
                      {r.happens.sound ? <RewardSoundCell sound={r.happens.sound} /> : r.happens.summary}
                    </td>
                    <td className={`small rewards-col-done ${dim ?? ""}`}>{doneText(r)}</td>
                    <td>
                      <div className="row end rewards-row-actions">
                        <Button label="Test" variant="ghost" size="sm" className="rewards-test" aria-label={`Test ${r.title}`} onClick={() => void test(r)} />
                        <a className="btn sm" href={`#rewards/${encodeURIComponent(r.id)}`} aria-label={`Edit ${r.title}`}>
                          Edit
                        </a>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      {elsewhere.length > 0 && (
        <>
          <h2 className="sec-title rewards-h rewards-h-gap">Made elsewhere · {elsewhere.length}</h2>
          <Banner
            tone="info"
            icon="lock"
            title="These can be seen here, but not changed"
            text="Twitch only lets an app edit, pause or mark as done the rewards it made itself. ShowSteward can still play an animation when one of these is redeemed. To manage one fully from here, recreate it: ShowSteward makes a matching reward, and you delete the old one on Twitch."
            className="rewards-banner"
          />
          <div className="panel">
            <ul className="list" aria-label="Rewards made elsewhere">
              {shown.map((r) => {
                const place = own.placeOf(elsewhere, r);
                return (
                  <li key={r.id} className="item" data-reward={r.id} data-over={place.over} onDragOver={place.dragOver} onDrop={place.drop}>
                    {elsewhere.length > 1 && <RewardGrip reward={r} place={place} />}
                    <Icon name="lock" size="sm" className="dim" />
                    <div className="grow">
                      <div className="t">{r.title}</div>
                      <div className="s">{`${pointsText(r.cost)} points · made on Twitch or by another app${r.enabled ? "" : " · hidden"}`}</div>
                    </div>
                    <span className={r.rule ? "small muted" : "small dim"}>{r.happens.summary}</span>
                    <Button label="Recreate in ShowSteward" size="sm" disabled={!canManage} onClick={() => setRecreating(r)} />
                  </li>
                );
              })}
              {(elsewhere.length > ELSEWHERE_SHOWN || login) && (
                <li className="item">
                  <span className="small dim grow">
                    {!showAll && elsewhere.length > ELSEWHERE_SHOWN ? `and ${elsewhere.length - ELSEWHERE_SHOWN} more` : ""}
                  </span>
                  {elsewhere.length > ELSEWHERE_SHOWN && (
                    <Button
                      label={showAll ? "Show fewer" : "Show all"}
                      variant="ghost"
                      size="sm"
                      aria-expanded={showAll}
                      onClick={() => setShowAll(!showAll)}
                    />
                  )}
                  <a className="btn ghost sm" href={twitchRewardsPage(login)} target="_blank" rel="noopener noreferrer">
                    Manage on Twitch <Icon name="external" size="sm" />
                  </a>
                </li>
              )}
            </ul>
          </div>
        </>
      )}
      {page.rewards.length > 1 && (
        <p className="small muted rewards-foot">
          Your order is for ShowSteward's own lists: drag a reward by its dots, or use the up and down arrow keys on them. Twitch has its own order for viewers,
          which no app can change.
        </p>
      )}
      <p className="small dim rewards-foot">Channel rewards need Twitch Affiliate or Partner. Your channel has them, so you are all set.</p>
      {recreating && (
        <RecreateDialog
          reward={recreating}
          taken={page.rewards.map((r) => r.title)}
          used={page.rewards.length}
          login={login}
          onDone={() => {
            setRecreating(null);
            void data.load();
          }}
        />
      )}
    </section>
  );
}

/** S-14 "Recreate in ShowSteward": a copy ShowSteward can manage, under a name Twitch will take. */
function RecreateDialog({
  reward,
  taken,
  used,
  login,
  onDone,
}: {
  reward: Reward;
  taken: readonly string[];
  used: number;
  login: string | null;
  onDone: () => void;
}): ReactElement {
  const id = useId();
  const bridge = useBridge();
  const toaster = useToaster();
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(() => recreateName(reward.title, taken));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const clash = taken.some((t) => t.toLowerCase() === name.trim().toLowerCase());

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (busy || !name.trim() || clash) return;
    setBusy(true);
    setError(null);
    try {
      const made = await bridge.request("rewards.recreate", { id: reward.id, title: name.trim() });
      toaster.show({
        kind: "done",
        title: `Made "${made.title}"`,
        text: "Delete the old one on Twitch to finish. Twitch's rewards page is open in your browser.",
      });
      window.open(twitchRewardsPage(login), "_blank", "noopener");
      dialog.current?.close("done");
    } catch (err) {
      setError(failureText(err, "save"));
      setBusy(false);
    }
  }

  return (
    <Dialog ref={dialog} question labelledBy={`${id}-title`} describedBy={`${id}-lead`} onClose={onDone}>
      <form className="col rewards-dialog" onSubmit={(e) => void submit(e)}>
        <h2 id={`${id}-title`}>Recreate "{reward.title}" in ShowSteward?</h2>
        <p id={`${id}-lead`}>
          ShowSteward will make a new reward with the same cost and settings. The new one can be edited, paused and marked as done from here.
        </p>
        <div className="field">
          <label htmlFor={`${id}-name`}>Name of the new reward</label>
          <input
            id={`${id}-name`}
            ref={autofocus}
            className="input"
            value={name}
            maxLength={REWARD_LIMITS.maxTitle}
            aria-invalid={clash || error ? true : undefined}
            aria-describedby={`${id}-help`}
            onChange={(e) => setName(e.currentTarget.value)}
          />
          <span className="help" id={`${id}-help`}>
            {clash
              ? "You already have a reward with this name. Twitch needs each reward to have its own name."
              : "Twitch needs each reward to have its own name, so the copy has a new one until the old reward is deleted. Rename it afterwards if you like."}
          </span>
        </div>
        <Banner
          tone="warn"
          icon="info"
          title="Two things to know"
          text="Twitch doesn't let apps copy a reward's icon, so the new one starts with Twitch's standard icon until you set one on Twitch. And the old reward stays until you delete it on Twitch; we will open that page for you."
        />
        <p className="small">{`This uses one more of your ${REWARD_LIMITS.maxRewards} rewards until the old one is deleted (${used + 1} of ${REWARD_LIMITS.maxRewards}).`}</p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="row end">
          <button type="button" className="btn ghost" onClick={() => dialog.current?.close("cancel")}>
            Not now
          </button>
          <Button label="Recreate" variant="primary" type="submit" busy={busy} disabled={!name.trim() || clash || used >= REWARD_LIMITS.maxRewards} />
        </div>
      </form>
    </Dialog>
  );
}

/** X-12: Twitch has not given this channel channel points yet. */
function NotAffiliate({ page, reload }: { page: RewardsPage; reload: () => Promise<RewardsPage | null> }): ReactElement {
  const toaster = useToaster();
  const [checking, setChecking] = useState(false);
  async function check(): Promise<void> {
    setChecking(true);
    const now = await reload();
    setChecking(false);
    toaster.show(checkedAgain(now));
  }
  return (
    <section className="rewards-page" aria-labelledby="rewards-title">
      <PageHeader title="Channel rewards" headingId="rewards-title" />
      <div className="col rewards-x12">
        <div className="card row top">
          <Icon name="award" size="xl" className="dim" />
          <div className="col grow">
            <h2>Channel points aren't switched on for your channel yet</h2>
            <p className="muted">
              Twitch offers channel points to Affiliates and Partners. It is Twitch's rule, not a limit in ShowSteward, and there is nothing you need to set up
              here in the meantime.
            </p>
            <div className="row wrap">
              <a className="btn" href={AFFILIATE_HELP} target="_blank" rel="noopener noreferrer">
                <Icon name="external" size="sm" /> See how Affiliate works on Twitch
              </a>
              <Button label="Check again now" variant="ghost" busy={checking} onClick={() => void check()} />
            </div>
          </div>
        </div>
        <Banner
          tone="info"
          icon="refresh"
          title="ShowSteward checks for you"
          text={`Each time you open this page, ShowSteward asks Twitch whether channel points are available. The day they are, this page fills with your rewards. Last checked today at ${clockText(page.checkedAt)}.`}
        />
        <h2 className="sec-title">What works today instead</h2>
        <div className="grid g3">
          <div className="card col">
            <Icon name="command" className="accent" />
            <b>Commands</b>
            <span className="muted small">Viewers type !hype or !hydrate and the same animations play. Cooldowns keep it fair.</span>
            <a href="#commands" className="small">
              Open Commands
            </a>
          </div>
          <div className="card col">
            <Icon name="bell" className="accent" />
            <b>Alerts</b>
            <span className="muted small">Follows, raids and Ko-fi donations all have alerts, each with a built-in animation already chosen.</span>
            <a href="#alerts" className="small">
              Open Alerts
            </a>
          </div>
          <div className="card col">
            <Icon name="zap" className="accent" />
            <b>Automation</b>
            <span className="muted small">Rules with Triggers, Checks and Actions, such as a welcome for a viewer's first message.</span>
            <a href="#automation" className="small">
              Open Automation
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
