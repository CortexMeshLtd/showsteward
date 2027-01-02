/**
 * A giveaway's settings (mock-up S-63; decision 68): one editor for a new giveaway (#giveaways/new) and for changing
 * one (#giveaways/<id>). Everything saves as it is changed, through the giveaway's keeper (giveaway-keeper.ts): the
 * keepers live in GiveawaysScreen (useGiveawayKeepers), so what was typed a moment ago is sent when the page is left,
 * one leave guard covers every way out (lesson 2), and a change a mod made from the mod view shows here at once.
 *
 * A box holds what was typed until it can be used (an empty prize, a number out of range, a word with a space): only
 * then does it go to the keeper, and only what the streamer changed is sent (lessons 5 and 195).
 */
import { useEffect, useId, useLayoutEffect, useReducer, useRef, useState, type ReactElement, type ReactNode } from "react";
import {
  type ANNOUNCEMENT_COLOURS,
  GIVEAWAY_CARD_WIDGET,
  GIVEAWAY_CLAIM_START,
  GIVEAWAY_LIMITS,
  GIVEAWAY_LINE_LABELS,
  GIVEAWAY_LINE_SET_NAMES,
  GIVEAWAY_LINE_SETS,
  GIVEAWAY_LINE_WORDS,
  GIVEAWAY_LINES,
  GIVEAWAY_READY_LINES,
  GIVEAWAY_WORD_HELP,
  giveawayLine,
  newGiveaway,
  ROLE_COLOUR_HEX,
  type GiveawayLine,
  type GiveawayLineSet,
  type GiveawaySetup,
  type GiveawaysState,
  type GiveawayWho,
} from "@showsteward/protocol";
import { Banner, Button, buttonClass, EditorFooter, Icon, PageHeader, Segmented, SettingRow, Switch, useConfirm, useToaster, spell } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { useLayoutContents, useLayouts } from "../overlays/overlay-frame.js";
import { layoutRoute } from "../overlays/layouts-format.js";
import { LineBox } from "../points/line-box.js";
import { useLeaveGuard } from "../shell/leave-guard.js";
import { isTextBox, useHalfTyped, useKeepersLeft } from "../shell/typing.js";
import { studioCrumbs } from "../studio/studio-routes.js";
import { createGiveawayKeeper, type GiveawayChange, type GiveawayKeeper } from "./giveaway-keeper.js";
import {
  chatSamples,
  clockWords,
  giveawayRoute,
  GIVEAWAYS_ROUTE,
  lengthWords,
  newGiveawayId,
  readAnywhereWord,
  readCommandWord,
  readCount,
  runBlockedWhy,
  setupProblem,
  whoLine,
} from "./giveaways-format.js";
import { CantOpen, useGiveawaysCall } from "./giveaway-parts.js";

const OFFLINE = "ShowSteward's background service isn't running";

/** S-63's announcement colours, in the mock-up's order. "primary" is Twitch's own word for the channel's colour. */
const COLOUR_WORDS: Readonly<Record<(typeof ANNOUNCEMENT_COLOURS)[number], string>> = {
  purple: "Purple",
  primary: "Your colour",
  blue: "Blue",
  green: "Green",
  orange: "Orange",
};
const COLOUR_ORDER = ["purple", "primary", "blue", "green", "orange"] as const;
const WHO_ORDER: readonly GiveawayWho[] = ["anyone", "followers", "only"];
const WHO_LABELS: Readonly<Record<GiveawayWho, string>> = { anyone: "Anyone in chat", followers: "Followers", only: "Only…" };
const LINE_NOTES: Partial<Record<GiveawayLine, string>> = {
  opening: "Twitch's promotion line is in it",
  accepted: "With how they get it",
  youreIn: "Only with entry replies on",
  notThisTime: "Only with entry replies on",
};

// ---------------------------------------------------------------- the keepers (one per giveaway, for the whole screen)

export interface GiveawayKeepers {
  /** The keeper for #giveaways/<wanted>; "new" is the giveaway being made. Null when there is no such giveaway. */
  keeperOf(wanted: string): GiveawayKeeper | null;
}

/** The keepers of every giveaway opened on this screen, and the one leave guard over them (lesson 2). `wanted`: the giveaway the address asks for. */
export function useGiveawayKeepers(state: GiveawaysState | null, connection: ConnectionState | null, wanted: string | null): GiveawayKeepers {
  const bridge = useBridge();
  const online = connection === "connected";
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const keepers = useRef(new Map<string, GiveawayKeeper>());
  /** The id of the giveaway New giveaway is making, until its first save. */
  const draft = useRef<string | null>(null);
  /** The screen showed something else since the draft was made: once it is saved, the next New giveaway starts afresh. */
  const moved = useRef(false);
  if (wanted !== "new") moved.current = true;
  const make = (g: GiveawaySetup, saved: boolean): GiveawayKeeper => {
    const keeper = createGiveawayKeeper(g, saved, {
      send: (base, giveaway) => bridge.request("giveaways.save", { giveaway, base }),
      changed: redraw,
      typing: () => isTextBox(document.activeElement),
    });
    keeper.connected(online);
    keepers.current.set(g.id, keeper);
    return keeper;
  };
  useLayoutEffect(() => {
    if (!state) return;
    for (const [id, keeper] of keepers.current) {
      const found = state.saved.find((g) => g.id === id) ?? null;
      // A New giveaway isn't in the Core's list until its first save; its keeper reads that save's answer itself.
      if (found || keeper.saved()) keeper.follow(found);
    }
  }, [state]);
  useEffect(() => {
    for (const keeper of keepers.current.values()) keeper.connected(online);
  }, [online, state]);
  useKeepersLeft(keepers);
  useEffect(() => {
    const all = keepers.current;
    // The page goes: what was typed a moment ago is sent, not dropped (lesson 3).
    return () => {
      for (const keeper of all.values()) {
        keeper.stop();
        if (keeper.dirty()) void keeper.settle();
      }
    };
  }, []);
  useLeaveGuard({
    name: () => [...keepers.current.values()].find((k) => k.dirty())?.now().name ?? "your giveaway",
    dirty: () => [...keepers.current.values()].some((k) => k.dirty()),
    save: async () => {
      for (const keeper of keepers.current.values()) {
        const saved = await keeper.settle();
        if (saved !== true) return saved;
      }
      return true;
    },
    discard: () => keepers.current.forEach((keeper) => keeper.discard()),
    quiet: true,
    within: (route) => route === GIVEAWAYS_ROUTE || route.startsWith(`${GIVEAWAYS_ROUTE}/`),
  });
  return {
    keeperOf(wanted) {
      if (wanted === "new") {
        const current = draft.current ? keepers.current.get(draft.current) : undefined;
        // Still being made; or its first save has just landed and its editor is moving it to its own address, so the
        // page stays (a fresh draft here would empty the form the streamer was typing in).
        if (current && (!current.saved() || !moved.current)) {
          // Come back to before it was saved: the first save from here leaves it on the page too.
          moved.current = false;
          return current;
        }
        const id = newGiveawayId();
        draft.current = id;
        moved.current = false;
        return make(newGiveaway(id), false);
      }
      const kept = keepers.current.get(wanted);
      if (kept) return kept;
      const found = state?.saved.find((g) => g.id === wanted);
      return found ? make(found, true) : null;
    },
  };
}

// ---------------------------------------------------------------- S-63

export function GiveawayEditor({
  keeper,
  state,
  online,
  connection,
}: {
  keeper: GiveawayKeeper;
  state: GiveawaysState;
  online: boolean;
  connection: ConnectionState | null;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const call = useGiveawaysCall();
  const [confirm, confirmDialog] = useConfirm();
  const points = useTopic("points.state");
  const regulars = useTopic("regulars.state");
  const g = keeper.now();
  const saved = keeper.saved();
  const [running, setRunning] = useState(false);
  const [trying, setTrying] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const ids = useId();

  // The first save of a New giveaway gives it its own address, so Back and a reload find it.
  useEffect(() => {
    if (saved && readHashGiveaway() === "new") location.replace(giveawayRoute(g.id));
  }, [saved, g.id]);

  const change = (c: GiveawayChange, key?: string, typing = false): void => keeper.change(c, { key, typing });
  const currencyName = (id: string): string =>
    state.facts.currencies.find((c) => c.id === id)?.name ?? points?.currencies.find((c) => c.id === id)?.name ?? "Coins";
  const roleName = (id: string): string | null => regulars?.roles.find((r) => r.id === id)?.name ?? null;
  const firstCurrency = state.facts.currencies[0] ?? null;
  const ways = [g.enter.command.on, g.enter.reward.on, g.enter.anywhere.on].filter(Boolean).length;
  const lastWay = "At least one way to enter must be on.";
  const rewardsNo = state.facts.rewards === false;

  const runWhy = !online ? OFFLINE : !saved ? (keeper.held() ?? "Write the prize first.") : runBlockedWhy(state, g);
  const tryWhy = !online ? OFFLINE : !saved ? (keeper.held() ?? "Write the prize first.") : (setupProblem(g) ?? tryBlocked(state));

  /** What the Core does with the giveaway goes after what was just typed. */
  const settled = async (): Promise<boolean> => {
    const result = await keeper.settle();
    if (result === true) return true;
    toaster.show({ kind: "problem", title: "A change isn't saved", text: result });
    return false;
  };
  const runNow = async (): Promise<void> => {
    if (running || runWhy) return;
    setRunning(true);
    try {
      if (!(await settled())) return;
      const result = await bridge.request("giveaways.run", { id: g.id });
      if (result.ok) {
        toaster.show({ kind: "done", title: result.message, text: "Run it from the Giveaway panel on your dashboard." });
        void bridge.windows.open("dashboard");
      } else setRefused(result.reason);
    } catch (err) {
      setRefused(failureText(err, "change"));
    } finally {
      setRunning(false);
    }
  };
  const tryIt = async (): Promise<void> => {
    if (trying || tryWhy) return;
    setTrying(true);
    try {
      if (!(await settled())) return;
      const result = await call(() => bridge.request("giveaways.try", { id: g.id }), "It didn't start");
      if (result?.ok) {
        toaster.show({ kind: "done", title: "Pretend giveaway running on your dashboard. Nothing goes to chat." });
        void bridge.windows.open("dashboard");
      }
    } finally {
      setTrying(false);
    }
  };
  const remove = async (): Promise<void> => {
    const ok = await confirm({
      title: `Delete ${g.name}?`,
      body: saved
        ? `It goes from Your giveaways${g.enter.reward.id ? ", and its channel point reward from Twitch" : ""}. History keeps the giveaways it ran. This can't be undone.`
        : "It hasn't been saved yet, so nothing else changes.",
      confirmLabel: "Delete",
      cancelLabel: "Keep it",
      tone: "danger",
    });
    if (!ok) return;
    if (!saved) {
      keeper.discard();
      location.hash = GIVEAWAYS_ROUTE;
      return;
    }
    keeper.discard();
    const result = await call(() => bridge.request("giveaways.remove", { id: g.id }), "It wasn't deleted");
    if (result?.ok) {
      location.hash = GIVEAWAYS_ROUTE;
      toaster.show({ kind: "done", title: result.message });
    }
  };
  const duplicate = async (): Promise<void> => {
    if (!(await settled())) return;
    const result = await call(() => bridge.request("giveaways.duplicate", { id: g.id }), "It wasn't copied");
    if (result?.ok && result.id) {
      location.hash = giveawayRoute(result.id);
      toaster.show({ kind: "done", title: result.message });
    }
  };

  // Ctrl + Enter is Run now (S-63 "Keyboard").
  const latest = useRef(runNow);
  latest.current = runNow;
  useEffect(() => {
    const keys = (event: KeyboardEvent): void => {
      if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
      if (document.querySelector("dialog[open]")) return;
      event.preventDefault();
      void latest.current();
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, []);

  if (keeper.gone())
    return (
      <section className="gvs-page" aria-labelledby={`${ids}-gone`}>
        <PageHeader title="This giveaway has been deleted" headingId={`${ids}-gone`} crumbs={studioCrumbs("giveaways", { label: g.name, asWritten: true })} />
        <p className="muted">
          It was deleted somewhere else, perhaps by a mod in the mod view. <a href={GIVEAWAYS_ROUTE}>Your giveaways</a>
        </p>
      </section>
    );

  const problem = keeper.problem();
  const held = keeper.held();
  const status = problem
    ? { text: `Not saved: ${problem}`, tone: "bad" as const }
    : held
      ? { text: `Not saved yet: ${held}`, tone: "warn" as const }
      : !online && keeper.dirty()
        ? { text: "Saved when ShowSteward's background service is back", tone: "warn" as const }
        : keeper.dirty()
          ? { text: isTextBox(document.activeElement) ? "Saves when you leave the box" : "Saving…", tone: "quiet" as const }
          : saved
            ? { text: "Saved", tone: "saved" as const }
            : { text: "Not saved yet: write the prize", tone: "quiet" as const };
  const wordTaken = problem !== null && g.enter.command.on && problem.includes(`!${g.enter.command.word}`) ? problem : null;

  return (
    <section className="cmd-editor gvs-editor" aria-labelledby={`${ids}-title`}>
      <div className="cmd-ed-body">
        <PageHeader
          title={
            <>
              <span className="sr-only" id={`${ids}-title`}>
                {g.name}
              </span>
              <TypedBox
                label="Name of this giveaway"
                className="gvs-namebox"
                value={g.name}
                max={GIVEAWAY_LIMITS.name}
                read={(t) => (t.trim() ? { ok: t.trim() } : { problem: "Give it a name." })}
                onValue={(name) => change((x) => ({ ...x, name }), "name", true)}
              />
            </>
          }
          crumbs={studioCrumbs("giveaways", { label: g.name, asWritten: true })}
          lead="Only you see this name. Viewers see the prize."
        />
        {keeper.elsewhere() && (
          <Banner
            tone="info"
            icon="refresh"
            className="gvs-banner"
            title="Changed somewhere else"
            text="Someone changed this giveaway while it was open here, perhaps a mod in the mod view. This is it as it is now, with your own changes kept."
            actions={<Button label="OK" size="sm" onClick={() => keeper.seen()} />}
          />
        )}
        <div className="gvs-two">
          <div className="col gvs-main">
            {/* ---------- The prize ---------- */}
            <Section id={`${ids}-prize`} title="The prize">
              <div className="card gvs-fields">
                <TypedBox
                  label="Prize"
                  shownLabel
                  value={g.prize}
                  max={GIVEAWAY_LIMITS.prize}
                  help={(t) => `${lengthWords(t, GIVEAWAY_LIMITS.prize)} · shown in chat and on stream`}
                  read={(t) => (t.trim() ? { ok: t.trim() } : { problem: "Write the prize." })}
                  onValue={(prize) => change((x) => ({ ...x, prize }), "prize", true)}
                  startEmpty={!saved && g.prize === ""}
                  autoFocus={!saved}
                />
                <TypedBox
                  label="How the winner gets it"
                  shownLabel
                  optional
                  multiline
                  value={g.how}
                  max={GIVEAWAY_LIMITS.how}
                  help={() => "Said in chat after you press Accept. ShowSteward never collects addresses or other details."}
                  read={(t) => ({ ok: t.trim() })}
                  onValue={(how) => change((x) => ({ ...x, how }), "how", true)}
                />
              </div>
            </Section>

            {/* ---------- How to enter ---------- */}
            <Section id={`${ids}-enter`} title="How to enter" lead="One entry each, whichever way they come in.">
              <div className="card gvs-routes">
                <Route
                  icon="command"
                  title="A chat command"
                  text="Typed at the start of a message"
                  on={g.enter.command.on}
                  disabledWhy={g.enter.command.on && ways === 1 ? lastWay : null}
                  onChange={(on) => change((x) => ({ ...x, enter: { ...x.enter, command: { ...x.enter.command, on } } }), "enter.command")}
                >
                  <TypedBox
                    label="Entry command"
                    className="gvs-word"
                    mono
                    value={g.enter.command.word}
                    max={GIVEAWAY_LIMITS.word + 1}
                    error={wordTaken}
                    read={(t) => {
                      const r = readCommandWord(t);
                      return "word" in r ? { ok: r.word } : r;
                    }}
                    shown={(word) => `!${word}`}
                    onValue={(word) => change((x) => ({ ...x, enter: { ...x.enter, command: { ...x.enter.command, word } } }), "enter.command.word", true)}
                  />
                  <span className="small muted">Changeable. Refused if a command or a sound already uses it.</span>
                </Route>
                <Route
                  icon="award"
                  title="A channel point reward"
                  text={
                    rewardsNo
                      ? "Twitch gives channel points to Affiliates and Partners only."
                      : "ShowSteward makes it on Twitch, paused while this giveaway isn't open"
                  }
                  on={g.enter.reward.on}
                  disabledWhy={
                    rewardsNo && !g.enter.reward.on
                      ? "Twitch gives channel points to Affiliates and Partners only."
                      : g.enter.reward.on && ways === 1
                        ? lastWay
                        : null
                  }
                  onChange={(on) => change((x) => ({ ...x, enter: { ...x.enter, reward: { ...x.enter.reward, on } } }), "enter.reward")}
                >
                  <TypedBox
                    label="Reward title"
                    className="gvs-reward-title"
                    value={g.enter.reward.title}
                    max={GIVEAWAY_LIMITS.rewardTitle}
                    read={(t) => (t.trim() ? { ok: t.trim() } : { problem: "Give the reward a name." })}
                    onValue={(title) => change((x) => ({ ...x, enter: { ...x.enter, reward: { ...x.enter.reward, title } } }), "enter.reward.title", true)}
                  />
                  <span className="amt">
                    <NumberField
                      label="Reward cost"
                      value={g.enter.reward.cost}
                      min={GIVEAWAY_LIMITS.rewardCost.min}
                      max={GIVEAWAY_LIMITS.rewardCost.max}
                      wide
                      onValue={(cost) => change((x) => ({ ...x, enter: { ...x.enter, reward: { ...x.enter.reward, cost } } }), "enter.reward.cost", true)}
                    />{" "}
                    points
                  </span>
                  <span className="small muted">It waits in Twitch's queue: marked done when the entry counts, refunded when it doesn't.</span>
                </Route>
                <Route
                  icon="chat"
                  title="A word anywhere in a message"
                  text="Any capitals, as a whole word"
                  on={g.enter.anywhere.on}
                  disabledWhy={g.enter.anywhere.on && ways === 1 ? lastWay : null}
                  onChange={(on) => change((x) => ({ ...x, enter: { ...x.enter, anywhere: { ...x.enter.anywhere, on } } }), "enter.anywhere")}
                >
                  <TypedBox
                    label="Entry word"
                    className="gvs-word"
                    mono
                    value={g.enter.anywhere.word}
                    max={30}
                    read={(t) => {
                      const r = readAnywhereWord(t);
                      return "word" in r ? { ok: r.word } : r;
                    }}
                    onValue={(word) => change((x) => ({ ...x, enter: { ...x.enter, anywhere: { ...x.enter.anywhere, word } } }), "enter.anywhere.word", true)}
                  />
                </Route>
              </div>
            </Section>

            {/* ---------- Cost ---------- */}
            <Section id={`${ids}-cost`} title="Cost">
              <div className="card setting-list">
                <SettingRow
                  className={!state.facts.pointsOn && !g.price ? "gvs-off" : undefined}
                  title="Entering costs Coins"
                  text={
                    !state.facts.pointsOn ? (
                      <>
                        Viewer points are off. <a href="#viewer-points">Viewer points</a>
                      </>
                    ) : (
                      "The same flat price for everyone, one entry each. Taken when the entry counts; given back if you cancel."
                    )
                  }
                  control={(names) => (
                    <span className="row gvs-ctl">
                      {state.facts.currencies.length > 1 && g.price && (
                        <select
                          className="select gvs-currency"
                          aria-label="Paid in"
                          value={g.price.currency}
                          onChange={(e) => {
                            const currency = e.currentTarget.value;
                            change((x) => (x.price ? { ...x, price: { ...x.price, currency } } : x), "price.currency");
                          }}
                        >
                          {state.facts.currencies.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      )}
                      <span className={g.price ? "amt" : "amt gvs-dim"}>
                        <NumberField
                          label="Coins price"
                          value={g.price?.amount ?? 100}
                          min={1}
                          max={1_000_000_000}
                          wide
                          disabled={!g.price}
                          onValue={(amount) => change((x) => (x.price ? { ...x, price: { ...x.price, amount } } : x), "price.amount", true)}
                        />{" "}
                        {g.price ? currencyName(g.price.currency) : (firstCurrency?.name ?? "Coins")}
                      </span>
                      <Switch
                        {...names}
                        on={g.price !== null}
                        disabled={(!state.facts.pointsOn || !firstCurrency) && !g.price}
                        title={!state.facts.pointsOn && !g.price ? "Viewer points are off." : undefined}
                        onChange={(on) =>
                          change((x) => ({ ...x, price: on ? { amount: x.price?.amount ?? 100, currency: firstCurrency?.id ?? "coins" } : null }), "price")
                        }
                      />
                    </span>
                  )}
                />
              </div>
            </Section>

            {/* ---------- Who can enter ---------- */}
            <Section id={`${ids}-who`} title="Who can enter" lead="Checked once, when they enter.">
              <div className="card setting-list">
                <SettingRow
                  title="Who"
                  control={
                    <Segmented
                      label="Who can enter"
                      options={WHO_ORDER.map((w) => ({ label: WHO_LABELS[w] }))}
                      value={WHO_ORDER.indexOf(g.who.who)}
                      onChange={(i) => change((x) => ({ ...x, who: { ...x.who, who: WHO_ORDER[i]! } }), "who.who")}
                    />
                  }
                />
                {g.who.who === "followers" && (
                  <OptionalNumber
                    title="Following for at least"
                    text="Twitch says when each follower followed"
                    label="Days following"
                    unit="days"
                    value={g.who.followDays}
                    start={7}
                    min={GIVEAWAY_LIMITS.days.min}
                    max={GIVEAWAY_LIMITS.days.max}
                    onValue={(followDays, typing) => change((x) => ({ ...x, who: { ...x.who, followDays } }), "who.followDays", typing)}
                  />
                )}
                {g.who.who === "only" && (
                  <div className="gvs-only">
                    <span className="small muted">Only people with any of these. Mods, VIPs and your own roles (Viewers).</span>
                    <div className="gvs-chips" role="group" aria-label="Only people with any of these">
                      <RoleChip
                        label="Mods"
                        on={g.who.only.mods}
                        onChange={(mods) => change((x) => ({ ...x, who: { ...x.who, only: { ...x.who.only, mods } } }), "who.only")}
                      />
                      <RoleChip
                        label="VIPs"
                        on={g.who.only.vips}
                        onChange={(vips) => change((x) => ({ ...x, who: { ...x.who, only: { ...x.who.only, vips } } }), "who.only")}
                      />
                      {(regulars?.roles ?? []).map((r) => (
                        <RoleChip
                          key={r.id}
                          label={r.name}
                          colour={ROLE_COLOUR_HEX[r.colour]}
                          on={g.who.only.roles.includes(r.id)}
                          onChange={(on) =>
                            change(
                              (x) => ({
                                ...x,
                                who: {
                                  ...x.who,
                                  only: {
                                    ...x.who.only,
                                    roles: on ? [...x.who.only.roles.filter((id) => id !== r.id), r.id] : x.who.only.roles.filter((id) => id !== r.id),
                                  },
                                },
                              }),
                              "who.only",
                            )
                          }
                        />
                      ))}
                    </div>
                    {g.who.only.roles.some((id) => roleName(id) === null) && regulars && (
                      <span className="small muted">A role chosen here has been deleted in Viewers, so nobody has it.</span>
                    )}
                    <span className="small muted">The other checks (follow age, account age, watch time) still apply on top.</span>
                  </div>
                )}
                <OptionalNumber
                  title="Twitch account at least"
                  label="Account age in days"
                  unit="days old"
                  value={g.who.accountDays}
                  start={30}
                  min={GIVEAWAY_LIMITS.days.min}
                  max={GIVEAWAY_LIMITS.days.max}
                  onValue={(accountDays, typing) => change((x) => ({ ...x, who: { ...x.who, accountDays } }), "who.accountDays", typing)}
                />
                <OptionalNumber
                  title="Watched at least"
                  text="This stream, from ShowSteward's own watch time"
                  label="Minutes watched"
                  unit="minutes"
                  value={g.who.watchMinutes}
                  start={10}
                  min={GIVEAWAY_LIMITS.watchMinutes.min}
                  max={GIVEAWAY_LIMITS.watchMinutes.max}
                  onValue={(watchMinutes, typing) => change((x) => ({ ...x, who: { ...x.who, watchMinutes } }), "who.watchMinutes", typing)}
                />
                <SettingRow
                  toggles
                  title="Leave out past winners of this giveaway"
                  control={(names) => (
                    <Switch
                      {...names}
                      on={g.who.leaveOutPastWinners}
                      onChange={(leaveOutPastWinners) => change((x) => ({ ...x, who: { ...x.who, leaveOutPastWinners } }), "who.past")}
                    />
                  )}
                />
                <SettingRow
                  toggles
                  title="Tell people in chat when they're in, or why not"
                  text="Off: entries are quiet, so chat isn't flooded"
                  control={(names) => <Switch {...names} on={g.replies} onChange={(replies) => change((x) => ({ ...x, replies }), "replies")} />}
                />
                <div className="gvs-chips gvs-never">
                  <span className="small muted">Never entered:</span>
                  <span className="chip">You</span>
                  <span className="chip">{state.facts.bot ? `${state.facts.bot}, your bot account` : "your bot account"}</span>
                  <span className="chip">Nightbot</span>
                  <span className="chip">StreamElements</span>
                  <span className="chip">known bots</span>
                  {state.settings.neverEnter.length > 0 && <span className="chip">{state.settings.neverEnter.length} more</span>}
                  <a className="small" href="#giveaways/settings">
                    Settings
                  </a>
                </div>
              </div>
              <p className="small dim gvs-who-now">Who can enter now: {whoLine(g.who, roleName)}.</p>
            </Section>

            {/* ---------- Timer ---------- */}
            <Section id={`${ids}-timer`} title="Timer">
              <div className="card setting-list">
                <OptionalNumber
                  title="Close entries by itself after"
                  text="You can always close it by hand"
                  label="Minutes open"
                  unit="minutes"
                  value={g.timer.closeMinutes}
                  start={5}
                  min={GIVEAWAY_LIMITS.closeMinutes.min}
                  max={GIVEAWAY_LIMITS.closeMinutes.max}
                  onValue={(closeMinutes, typing) => change((x) => ({ ...x, timer: { ...x.timer, closeMinutes } }), "timer.close", typing)}
                />
                <OptionalNumber
                  title="Remind chat every"
                  text="While it's open"
                  label="Minutes between reminders"
                  unit="minutes"
                  value={g.timer.remindMinutes}
                  start={2}
                  min={GIVEAWAY_LIMITS.remindMinutes.min}
                  max={GIVEAWAY_LIMITS.remindMinutes.max}
                  onValue={(remindMinutes, typing) => change((x) => ({ ...x, timer: { ...x.timer, remindMinutes } }), "timer.remind", typing)}
                />
              </div>
            </Section>

            {/* ---------- Winners ---------- */}
            <Section id={`${ids}-winners`} title="Winners">
              <div className="card setting-list">
                <SettingRow
                  title="How many"
                  control={
                    <span className="row gvs-ctl">
                      <span className="amt">
                        <NumberField
                          label="Number of winners"
                          value={g.winners.count}
                          min={GIVEAWAY_LIMITS.winners.min}
                          max={GIVEAWAY_LIMITS.winners.max}
                          onValue={(count) => change((x) => ({ ...x, winners: { ...x.winners, count } }), "winners.count", true)}
                        />
                      </span>
                      <Segmented
                        label="How the winners are drawn"
                        options={[{ label: "One at a time" }, { label: "All at once" }]}
                        value={g.winners.mode === "oneByOne" ? 0 : 1}
                        onChange={(i) => change((x) => ({ ...x, winners: { ...x.winners, mode: i === 0 ? "oneByOne" : "allAtOnce" } }), "winners.mode")}
                      />
                    </span>
                  }
                />
                <SettingRow
                  toggles
                  title="Must still be in chat at the draw"
                  text="Checked against Twitch's list of who is in chat. If Twitch can't say, nobody is left out."
                  control={(names) => (
                    <Switch
                      {...names}
                      on={g.winners.inChat}
                      onChange={(inChat) => change((x) => ({ ...x, winners: { ...x.winners, inChat } }), "winners.inChat")}
                    />
                  )}
                />
                <OptionalNumber
                  title="Claim timer"
                  text="The winner types anything in chat within this time. You still press Accept or Draw again: nobody is drawn again by itself."
                  label="Seconds to answer"
                  unit="seconds"
                  value={g.winners.claimSeconds}
                  start={GIVEAWAY_CLAIM_START}
                  min={GIVEAWAY_LIMITS.claimSeconds.min}
                  max={GIVEAWAY_LIMITS.claimSeconds.max}
                  onValue={(claimSeconds, typing) => change((x) => ({ ...x, winners: { ...x.winners, claimSeconds } }), "winners.claim", typing)}
                />
              </div>
            </Section>

            {/* ---------- In chat ---------- */}
            <section className="sec" aria-labelledby={`${ids}-chat`}>
              <div className="row gvs-sec-head">
                <h2 className="grow" id={`${ids}-chat`}>
                  In chat
                </h2>
                <span className="small muted">Start from</span>
                <select
                  className="select gvs-set"
                  aria-label="Ready-made lines"
                  value={g.lineSet}
                  onChange={(e) => {
                    const lineSet = e.currentTarget.value as GiveawayLineSet;
                    // Lines left as the old set had them follow the new set; the streamer's own lines stay.
                    change((x) => ({ ...x, lineSet, lines: ownLines(x.lines, x.lineSet) }), "lineSet");
                  }}
                >
                  {GIVEAWAY_LINE_SETS.map((set) => (
                    <option key={set} value={set}>
                      {GIVEAWAY_LINE_SET_NAMES[set]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="card gvs-lines">
                {GIVEAWAY_LINES.map((key) => (
                  <LineBox
                    key={key}
                    label={spell(GIVEAWAY_LINE_LABELS[key])}
                    note={LINE_NOTES[key]}
                    value={giveawayLine(g.lines, g.lineSet, key)}
                    ready={GIVEAWAY_READY_LINES[g.lineSet][key]}
                    words={GIVEAWAY_LINE_WORDS[key]}
                    help={GIVEAWAY_WORD_HELP}
                    max={GIVEAWAY_LIMITS.line}
                    disabled={(key === "youreIn" || key === "notThisTime") && !g.replies}
                    onChange={(text) =>
                      change(
                        (x) => {
                          const lines = { ...x.lines };
                          // Only lines that differ from the set's are kept, so "Start from" swaps the rest.
                          if (text === GIVEAWAY_READY_LINES[x.lineSet][key]) delete lines[key];
                          else lines[key] = text;
                          return { ...x, lines };
                        },
                        `line.${key}`,
                        true,
                      )
                    }
                  />
                ))}
                <p className="small dim gvs-lines-foot">
                  A word in braces that isn't one of those offered is left as it is. Each line can be up to {GIVEAWAY_LIMITS.line} characters; an empty line
                  says nothing. Changes to the lines apply at once, even while it's open.
                </p>
              </div>
              <div className="card setting-list gvs-after-lines">
                <SettingRow
                  title="Send the opening and winner lines as an announcement"
                  text="Twitch's coloured box in chat"
                  control={(names) => (
                    <span className="row gvs-ctl">
                      <select
                        className="select gvs-colour"
                        aria-label={spell("Colour")}
                        value={g.announce ?? "purple"}
                        disabled={g.announce === null}
                        onChange={(e) => {
                          const announce = e.currentTarget.value as (typeof ANNOUNCEMENT_COLOURS)[number];
                          change((x) => ({ ...x, announce }), "announce");
                        }}
                      >
                        {COLOUR_ORDER.map((c) => (
                          <option key={c} value={c}>
                            {spell(COLOUR_WORDS[c])}
                          </option>
                        ))}
                      </select>
                      <Switch
                        {...names}
                        on={g.announce !== null}
                        onChange={(on) => change((x) => ({ ...x, announce: on ? (x.announce ?? "purple") : null }), "announce")}
                      />
                    </span>
                  )}
                />
                <SettingRow
                  toggles
                  title="Pin a message while it's open"
                  text={
                    <>{`"Giveaway open: type ${g.enter.command.on ? `!${g.enter.command.word}` : g.enter.anywhere.on ? `"${g.enter.anywhere.word}"` : `the reward "${g.enter.reward.title}"`}". Taken off when entries close.`}</>
                  }
                  control={(names) => <Switch {...names} on={g.pin} onChange={(pin) => change((x) => ({ ...x, pin }), "pin")} />}
                />
              </div>
            </section>

            {/* ---------- On stream ---------- */}
            <Section id={`${ids}-stream`} title="On stream">
              <div className="card setting-list">
                <SettingRow
                  title="Giveaway card"
                  text={`The prize, how to enter, how many have entered and the time left, then the winner. ${layoutsWords(state.facts.cardLayouts)}`}
                  control={<CardSettingsLink connection={connection} />}
                />
                <SettingRow
                  title="At the draw"
                  text={`The wheel spins the names when ${GIVEAWAY_LIMITS.wheelNames} or fewer entered and the layout on air has a Wheel. Otherwise the card shows the winner.`}
                  control={
                    <Segmented
                      label="At the draw"
                      options={[{ label: "The card" }, { label: "Names on the wheel" }]}
                      value={g.drawLook === "card" ? 0 : 1}
                      onChange={(i) => change((x) => ({ ...x, drawLook: i === 0 ? "card" : "wheel" }), "drawLook")}
                    />
                  }
                />
              </div>
            </Section>

            {/* ---------- What chat sees ---------- */}
            <Section id={`${ids}-sees`} title="What chat sees">
              <div className="card gvs-chat" aria-label="An example of what chat sees">
                {chatSamples(g, state.facts.login, currencyName).map((line, i) => (
                  <div key={i} className="gvs-chat-line">
                    <time>{line.time}</time>
                    <div>
                      {line.from === "you" && <span className="badge host">you</span>}{" "}
                      <span className={line.from === "you" ? "gvs-who you" : "gvs-who"}>{line.name}</span>: {line.text}
                    </div>
                  </div>
                ))}
              </div>
              <p className="small muted">Lines come from your own Twitch account, like every command's, or your bot account if you use one.</p>
            </Section>
          </div>

          {/* ---------- the side column ---------- */}
          <aside className="col gvs-side" aria-label="As viewers see it">
            <h2 className="gvs-side-h">As viewers see it</h2>
            <CardPreview g={g} who={whoCardWords(g)} />
            <p className="small muted">Only here. Not on stream.</p>
            <Button
              label="Try it with pretend entrants"
              icon="play"
              busy={trying}
              disabled={tryWhy !== null}
              title={tryWhy ?? undefined}
              onClick={() => void tryIt()}
            />
            <div className="card small muted gvs-side-card">
              {spell(
                "Rules can start, close and draw it too, and its moments are triggers: opened, someone entered, closed, a winner drawn, accepted, cancelled.",
              )}{" "}
              <a href="#automation">Automation</a>
            </div>
          </aside>
        </div>
      </div>
      <EditorFooter
        start={
          <>
            <Button label="Delete" icon="trash" variant="danger" size="sm" disabled={!online && saved} onClick={() => void remove()} />
            <Button
              label="Duplicate"
              icon="copy"
              variant="ghost"
              size="sm"
              disabled={!online || !saved}
              title={!saved ? "Save it first: write the prize." : undefined}
              onClick={() => void duplicate()}
            />
          </>
        }
        status={
          problem ? (
            <span className="row gvs-status">
              {status.text}
              <Button label="Try again" size="sm" onClick={() => void keeper.settle()} />
              <Button label="Undo it" variant="ghost" size="sm" onClick={() => keeper.undo()} />
            </span>
          ) : (
            <>{status.text}</>
          )
        }
        tone={status.tone}
        primary={
          <Button
            label="Run now"
            variant="primary"
            busy={running}
            disabled={runWhy !== null}
            title={runWhy ?? "Ctrl + Enter"}
            aria-keyshortcuts="Control+Enter"
            onClick={() => void runNow()}
          />
        }
      />
      {refused !== null && <CantOpen name={g.name} reason={refused} onClose={() => setRefused(null)} />}
      {confirmDialog}
    </section>
  );
}

function readHashGiveaway(): string {
  return location.hash.replace(/^#/, "").split("/")[1] ?? "";
}

/** Why Try it can't start now: one giveaway or raffle at a time. */
function tryBlocked(state: GiveawaysState): string | null {
  const open = state.now && state.now.phase !== "done" ? state.now : null;
  if (open) return `${open.name} is open. Try it once it has ended.`;
  if (state.raffleRunning) return "A Coins raffle is running. Try it once it has ended.";
  return null;
}

/** "In 2 of your layouts." */
/** "Card settings": the Giveaway card in the first layout that has one (S-O30); Overlay layouts to add one when none has. */
function CardSettingsLink({ connection }: { connection: ConnectionState | null }): ReactElement {
  const { state: layouts } = useLayouts(connection);
  const contents = useLayoutContents(connection, layouts);
  const there = [...(contents ?? [])].flatMap(([layout, widgets]) =>
    widgets.filter((w) => w.type === GIVEAWAY_CARD_WIDGET).map((w) => ({ layout, id: w.id })),
  )[0];
  return there ? (
    <a className={buttonClass({ size: "sm" })} href={layoutRoute({ layout: there.layout, widget: there.id })}>
      Card settings
    </a>
  ) : (
    <a className={buttonClass({ size: "sm" })} href="#overlay-layout">
      Overlay layouts
    </a>
  );
}

export function layoutsWords(count: number): string {
  if (count === 0) return "It isn't in any of your layouts yet: add it from Overlay layouts.";
  return count === 1 ? "In 1 of your layouts." : `In ${count.toLocaleString("en-GB")} of your layouts.`;
}

/** The lines the streamer wrote themselves, as against the set they were changed from: those left as the set had them go. */
function ownLines(lines: GiveawaySetup["lines"], from: GiveawayLineSet): GiveawaySetup["lines"] {
  const out: GiveawaySetup["lines"] = {};
  for (const key of GIVEAWAY_LINES) {
    const text = lines[key];
    if (text !== undefined && text !== GIVEAWAY_READY_LINES[from][key]) out[key] = text;
  }
  return out;
}

/** The card's short "who" line (O-32): "Followers only", "Anyone in chat". */
function whoCardWords(g: GiveawaySetup): string {
  if (g.who.who === "anyone") return "Anyone in chat";
  if (g.who.who === "followers") return "Followers only";
  return "Only some can enter";
}

// ---------------------------------------------------------------- parts

function Section({ id, title, lead, children }: { id: string; title: string; lead?: string; children: ReactNode }): ReactElement {
  return (
    <section className="sec" aria-labelledby={id}>
      <div className="sec-head gvs-sec-head">
        <h2 id={id}>{title}</h2>
        {lead && <p className="small muted">{lead}</p>}
      </div>
      {children}
    </section>
  );
}

/** A way to enter (S-63 "How to enter"): its switch, and its settings under it, dimmed while off. */
function Route({
  icon,
  title,
  text,
  on,
  disabledWhy,
  onChange,
  children,
}: {
  icon: "command" | "award" | "chat";
  title: string;
  text: string;
  on: boolean;
  disabledWhy: string | null;
  onChange: (on: boolean) => void;
  children: ReactNode;
}): ReactElement {
  const id = useId();
  return (
    <div className={on ? "gvs-route" : "gvs-route off"}>
      <div className="row gvs-route-top">
        <Icon name={icon} />
        <div className="grow">
          <b id={`${id}-t`}>{title}</b>
          <span id={`${id}-s`}>{text}</span>
        </div>
        <Switch
          aria-labelledby={`${id}-t`}
          aria-describedby={`${id}-s`}
          on={on}
          disabled={disabledWhy !== null}
          title={disabledWhy ?? undefined}
          onChange={onChange}
        />
      </div>
      <div className="row wrap gvs-route-sub">{children}</div>
    </div>
  );
}

function RoleChip({ label, on, colour, onChange }: { label: string; on: boolean; colour?: string; onChange: (on: boolean) => void }): ReactElement {
  return (
    <button type="button" className={on ? "chip gvs-role on" : "chip gvs-role"} aria-pressed={on} onClick={() => onChange(!on)}>
      {on ? <Icon name="check" size="sm" /> : colour ? <span className="gvs-role-dot" style={{ background: colour }} aria-hidden="true" /> : null}
      {label}
    </button>
  );
}

type Read<T> = (text: string) => { ok: T } | { problem: string };

/**
 * A box that holds what was typed until it can be used. Until something is typed it follows the giveaway (a mod's
 * change shows); a value that can't be used stays as typed, with why, and is never sent.
 */
function TypedBox({
  label,
  value,
  max,
  read,
  onValue,
  shown,
  help,
  error,
  className,
  shownLabel = false,
  optional = false,
  multiline = false,
  mono = false,
  startEmpty = false,
  autoFocus = false,
}: {
  label: string;
  value: string;
  max: number;
  read: Read<string>;
  onValue: (value: string) => void;
  /** How a saved value shows in the box ("!join" for "join"). */
  shown?: (value: string) => string;
  help?: (text: string) => string;
  /** The Core's refusal about this box. */
  error?: string | null;
  className?: string;
  /** The label is drawn above the box (else it is only spoken). */
  shownLabel?: boolean;
  optional?: boolean;
  multiline?: boolean;
  mono?: boolean;
  /** A new giveaway's empty prize: no error until something is typed and taken away again. */
  startEmpty?: boolean;
  autoFocus?: boolean;
}): ReactElement {
  const id = useId();
  const [typed, setTyped] = useState<string | null>(null);
  const half = useHalfTyped(value, onValue);
  const text = typed ?? (shown ? shown(value) : value);
  const result = typed === null ? null : read(typed);
  const problem = result && "problem" in result ? result.problem : null;
  const why = problem ?? error ?? null;
  const type = (raw: string): void => {
    setTyped(raw);
    const r = read(raw);
    if ("ok" in r) half.usable(r.ok);
    else half.unusable();
  };
  const props = {
    id: `${id}-box`,
    className: ["input", mono && "mono", multiline && "gvs-area"].filter(Boolean).join(" "),
    maxLength: max,
    "aria-label": shownLabel ? undefined : label,
    "aria-invalid": why ? ("true" as const) : undefined,
    "aria-describedby": `${id}-help`,
    autoComplete: "off",
    spellCheck: !mono,
    value: text,
    autoFocus,
    placeholder: startEmpty ? "Elden Ring key (Steam)" : undefined,
    onBlur: () => {
      half.left();
      if (!problem) setTyped(null);
    },
  };
  return (
    <div className={["field gvs-field", className].filter(Boolean).join(" ")}>
      {shownLabel && (
        <label htmlFor={`${id}-box`}>
          {label} {optional && <span className="dim">(optional)</span>}
        </label>
      )}
      {multiline ? (
        <textarea {...props} rows={2} onChange={(e) => type(e.currentTarget.value)} />
      ) : (
        <input {...props} type="text" onChange={(e) => type(e.currentTarget.value)} />
      )}
      <span id={`${id}-help`} className={why ? "small error" : "small muted"} role={why ? "alert" : undefined}>
        {why ?? help?.(text) ?? ""}
      </span>
    </div>
  );
}

/** A whole number that is sent once it is in range; until then it stays as typed, with why. */
function NumberField({
  label,
  value,
  min,
  max,
  onValue,
  disabled = false,
  wide = false,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onValue: (n: number) => void;
  disabled?: boolean;
  wide?: boolean;
}): ReactElement {
  const [typed, setTyped] = useState<string | null>(null);
  const half = useHalfTyped(value, onValue);
  const result = typed === null ? null : readCount(typed, min, max);
  const problem = result && "problem" in result ? result.problem : null;
  return (
    <span className="gvs-num">
      <input
        className={wide ? "input num gvs-num-wide" : "input num"}
        inputMode="numeric"
        aria-label={label}
        disabled={disabled}
        aria-invalid={problem ? "true" : undefined}
        value={typed ?? value.toLocaleString("en-GB")}
        onChange={(e) => {
          const raw = e.currentTarget.value;
          setTyped(raw);
          const r = readCount(raw, min, max);
          if ("value" in r) half.usable(r.value);
          else half.unusable();
        }}
        onBlur={() => {
          half.left();
          if (!problem) setTyped(null);
        }}
      />
      {problem && (
        <span className="gvs-num-error small error" role="alert">
          {problem}
        </span>
      )}
    </span>
  );
}

/** A setting that is a number or off (S-63's switch beside a number): off is null, and on starts from `start`. */
function OptionalNumber({
  title,
  text,
  label,
  unit,
  value,
  start,
  min,
  max,
  onValue,
}: {
  title: string;
  text?: string;
  label: string;
  unit: string;
  value: number | null;
  start: number;
  min: number;
  max: number;
  onValue: (value: number | null, typing: boolean) => void;
}): ReactElement {
  // The number shown while off: the last one used here, else the ready-made one.
  const last = useRef(value ?? start);
  if (value !== null) last.current = value;
  return (
    <SettingRow
      title={title}
      text={text}
      control={(names) => (
        <span className="row gvs-ctl">
          <span className={value === null ? "amt gvs-dim" : "amt"}>
            <NumberField label={label} value={value ?? last.current} min={min} max={max} disabled={value === null} onValue={(n) => onValue(n, true)} /> {unit}
          </span>
          <Switch {...names} on={value !== null} onChange={(on) => onValue(on ? last.current : null, false)} />
        </span>
      )}
    />
  );
}

/** S-63 "As viewers see it": the Giveaway card, open, before anyone has entered. */
function CardPreview({ g, who }: { g: GiveawaySetup; who: string }): ReactElement {
  const ways: ReactNode[] = [
    ...(g.enter.command.on ? [<code key="c">!{g.enter.command.word}</code>] : []),
    ...(g.enter.reward.on ? [`redeem "${g.enter.reward.title}"`] : []),
    ...(g.enter.anywhere.on ? [`say "${g.enter.anywhere.word}"`] : []),
  ];
  return (
    <div className="gvs-stage" aria-label="The Giveaway card as viewers see it">
      <div className="gvs-card">
        <span className="gvs-card-lab">Giveaway</span>
        <div className="gvs-card-pz">
          <b>{g.prize || "Your prize"}</b>
          {g.timer.closeMinutes && <span>{clockWords(g.timer.closeMinutes * 60_000)}</span>}
        </div>
        <div className="gvs-card-how">
          {ways.length === 0
            ? "No way to enter yet"
            : ways.map((w, i) => (
                <span key={i}>{i === 0 ? typeof w === "string" ? w.charAt(0).toUpperCase() + w.slice(1) : <>Type {w}</> : <> or {w}</>}</span>
              ))}
        </div>
        {g.timer.closeMinutes && (
          <div className="gvs-card-bar">
            <i />
          </div>
        )}
        <div className="gvs-card-ft">
          <span>0 entered</span>
          <span>{who}</span>
        </div>
      </div>
    </div>
  );
}
