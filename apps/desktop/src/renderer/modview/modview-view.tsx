/**
 * S-55 Mod view (Studio, Safety; decision record 64): the page's switch, off in a new copy; what the
 * mod view is; the page's address for the mods with Copy link and the relay's state; "Your mods" as Twitch lists them,
 * each with a switch, a level (Helper, Trusted or Custom), when they last used it, Adjust and Take away; beside them the
 * ready-made levels (from MOD_TICKS and MOD_TICK_INFO, so the table can't drift from what the Core checks) and what is
 * never for mods.
 *
 * Everything comes from the Core (`modView.get`, then the `modView.state` topic) and changes through modView.setOn,
 * setMod, takeAway, readMods and retry. A change shows at once and goes one at a time (shell/change-queue.ts), and
 * what is shown afterwards is what the Core answered; a refusal is shown in the Core's own words (lessons 1, 51).
 * While the Core says the relay isn't online (`ready` false), the page is greyed with "Works once ShowSteward's relay
 * is online." and nothing can be switched on, as Sounds' list page is.
 */
import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import {
  MOD_AREA_LABELS,
  MOD_AREAS,
  MOD_LEVEL_LABELS,
  MOD_LEVELS,
  MOD_TICK_INFO,
  MOD_TICKS,
  MODVIEW_NEVER_WORDS,
  MODVIEW_WAITING_WORDS,
  levelOfTicks,
  ticksOf,
  ticksOfLevel,
  type ModEntry,
  type ModLevel,
  type ModTick,
  type ModViewResult,
  type ModViewSetModParams,
  type ModViewState,
} from "@showsteward/protocol";
import { autofocus, Banner, Button, Chip, Dialog, Icon, PageHeader, Segmented, Switch, useConfirm, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { copyText } from "../app-pages/app-pages-data.js";
import { useBridge, useTopic } from "../bridge.js";
import { createChangeQueue, type ChangeQueue } from "../shell/change-queue.js";
import {
  devicesLine,
  givesPanic,
  lastUsedWords,
  levelTable,
  modLine,
  modsInOrder,
  NOT_A_MOD_TEXT,
  PANIC_QUESTION_BODY,
  readAgainWords,
  RELAY_CHIP,
  relayDown,
  shownLink,
  TAKEN_AWAY_TEXT,
  twitchProblem,
} from "./modview-format.js";

const NO_ANSWER = "ShowSteward's background service did not answer. Try again.";

export const MODVIEW_LEAD =
  "Your mods can help run the stream from anywhere, on a page at showsteward.com: chat, viewers, quotes, wheels, games, giveaways, points, channel rewards, the stream's title and polls, and live controls, whichever you give each one. What each mod may do is stored locally on this computer, and we have no access to it; what you and your mods send each other passes through our relay locked, so we can't read it.";
/** S-55 for giveaways (decision 68, studio.html#S-55-giveaways). */
export const MODVIEW_GIVEAWAYS_OFF_WORDS =
  "A Trusted mod can prepare a saved giveaway (prize, how to enter, who can enter, the lines) from the sealed copy, as for wheels. It is made at the next start, with a line in Activity. Nobody can open or draw a giveaway while ShowSteward is off.";
export const MODVIEW_GIVEAWAYS_KEPT_WORDS =
  "Who entered and who won stay stored locally on your computer; the mod's page shows them while it is open and keeps nothing. We have no access to them.";
export const MODVIEW_OFF_WORDS = "Off. Nothing goes through the relay for the mod view until you switch it on and choose a mod.";
export const MODVIEW_LIST_NOTE =
  "Twitch says who your mods are: read when ShowSteward starts and every hour. Somebody you make a mod on Twitch appears here switched off. Switching the mod view off signs every mod out at once.";
export const MODVIEW_DEVICES_NOTE =
  "Each device a mod uses has a short id, shown under their name. Their page shows its own id as 'This device'. If theirs isn't listed here, take their mod view away and tell them.";
export const MODVIEW_NO_MODS = "Twitch lists no mods for your channel. Somebody you make a mod on Twitch appears here switched off.";
const ADJUST_NOTE = "Saved as you tick, stored locally on this computer, where we have no access to it. A mod with the page open sees the change at once.";

/** What the page can do; each answers once the Core has (true when it was done). */
export interface ModViewActions {
  setOn: (on: boolean) => void;
  setMod: (mod: ModEntry, change: Omit<ModViewSetModParams, "userId">) => void;
  /** The level list: Custom opens Adjust. */
  pickLevel: (mod: ModEntry, level: ModLevel) => void;
  adjust: (mod: ModEntry) => void;
  takeAway: (mod: ModEntry) => void;
  readMods: () => void;
  retry: () => void;
  copyLink: (link: string) => void;
}

/** A notice the page shows after something it did: "Rookwood's access taken away". */
export interface ModViewNotice {
  userId: string;
  title: string;
  text: string;
}

/** The page as drawn from one state: pure, so tests and the harness draw each state the mock-up shows. */
export function ModViewPage({
  state,
  offline,
  notice,
  actions,
  now = Date.now(),
}: {
  state: ModViewState | null;
  offline: boolean;
  notice: ModViewNotice | null;
  actions: ModViewActions;
  now?: number;
}): ReactElement {
  const ready = state?.ready === true;
  const on = state?.on === true;
  const head = (
    <PageHeader
      title="Mod view"
      headingId="modview-title"
      lead={MODVIEW_LEAD}
      actions={
        <Switch
          words
          label="Mod view"
          on={on && ready}
          disabled={offline || !ready}
          title={state && !ready ? "Not available yet" : undefined}
          onChange={(next) => actions.setOn(next)}
        />
      }
    />
  );
  if (!state)
    return (
      <section className="mv-page" aria-labelledby="modview-title">
        {head}
        <p className="muted">{offline ? "The mod view shows here once ShowSteward's background service is running." : "Loading…"}</p>
      </section>
    );

  const down = relayDown(state);
  return (
    <section className={ready ? "mv-page" : "mv-page mv-waiting"} aria-labelledby="modview-title">
      {head}
      <div className="mv-two page-beside">
        <div className="col mv-main">
          {!ready && (
            <div className="card row mv-wait-card" role="status">
              <Icon name="clock" size="sm" />
              <span className="grow">{MODVIEW_WAITING_WORDS}</span>
            </div>
          )}
          <div className="mv-how">
            <div>
              <Icon name="user" size="sm" />
              <span>Mods sign in with their own Twitch account. What they do in chat is done as them, so Twitch's logs show their name.</span>
            </div>
            <div>
              <Icon name="monitor" size="sm" />
              <span>It works while ShowSteward is running on this PC.</span>
            </div>
            <div>
              <Icon name="lock" size="sm" />
              <span>
                Changes they make while ShowSteward is closed are held, sealed so only this ShowSteward can read them, and made when it next starts, each with a
                line in Activity.
              </span>
            </div>
          </div>
          {ready && !on && <p className="small dim mv-off">{MODVIEW_OFF_WORDS}</p>}
          {ready && on && (
            <>
              {down && (
                <Banner
                  tone="warn"
                  title={down.title}
                  text={down.text}
                  asWritten
                  actions={<Button label="Try now" size="sm" disabled={offline} onClick={() => actions.retry()} />}
                />
              )}
              <LinkSection state={state} actions={actions} />
              <ModsSection state={state} offline={offline} notice={notice} actions={actions} now={now} />
            </>
          )}
        </div>
        <aside className="col mv-side" aria-labelledby="modview-levels">
          <LevelsTable />
          <p className="small muted mv-flat">A level is a starting point. Adjust gives one mod a tick for each of these, and their level then reads Custom.</p>
          <div className="mv-never">
            <Icon name="lock" size="sm" />
            <span>
              <b>Never for mods</b>, whatever you tick: {MODVIEW_NEVER_WORDS} {MODVIEW_GIVEAWAYS_KEPT_WORDS}
            </span>
          </div>
          <div className="mv-off-giveaways">
            <Icon name="gift" size="sm" />
            <span>
              <b>Giveaways while ShowSteward is off</b>: {MODVIEW_GIVEAWAYS_OFF_WORDS}
            </span>
          </div>
        </aside>
      </div>
    </section>
  );
}

/** "The page for your mods": its address, Copy link, and the relay's state. */
function LinkSection({ state, actions }: { state: ModViewState; actions: ModViewActions }): ReactElement {
  const chip = RELAY_CHIP[state.relay];
  return (
    <div className="sec">
      <h2 className="sec-title">The page for your mods</h2>
      <div className="card row mv-link">
        <Icon name="link" />
        <div className="grow mv-link-words">
          {state.link ? (
            <b className="mono mv-addr" title={shownLink(state.link)}>
              {shownLink(state.link)}
            </b>
          ) : (
            <b>Its address shows once you're signed in to Twitch</b>
          )}
          <div className="small muted">Only mods you switch on below can get past its sign-in.</div>
        </div>
        {chip && (
          <Chip tone={chip.tone} icon={chip.tone === "good" ? "check" : chip.tone === "warn" ? "alert" : undefined} className="mv-relay">
            {chip.label}
          </Chip>
        )}
        <Button label="Copy link" icon="copy" size="sm" disabled={!state.link} onClick={() => state.link && actions.copyLink(state.link)} />
      </div>
    </div>
  );
}

/** "Your mods": Twitch's list, each with a switch, a level, when they last used it, Adjust and Take away. */
function ModsSection({
  state,
  offline,
  notice,
  actions,
  now,
}: {
  state: ModViewState;
  offline: boolean;
  notice: ModViewNotice | null;
  actions: ModViewActions;
  now: number;
}): ReactElement {
  const problem = twitchProblem(state.twitch);
  const mods = modsInOrder(state.mods);
  const gone = mods.filter((m) => m.notAModSince !== null);
  return (
    <div className="sec">
      <div className="sec-head">
        <h2>Your mods</h2>
        <Button
          label="Read the list again"
          icon="refresh"
          size="sm"
          variant="ghost"
          disabled={offline || state.twitch === "signed-out"}
          onClick={() => actions.readMods()}
        />
      </div>
      {notice && <Banner tone="good" title={notice.title} text={notice.text} asWritten />}
      {gone.map((m) => (
        <Banner key={m.userId} tone="info" title={`${m.name} isn't a mod on Twitch any more`} text={NOT_A_MOD_TEXT} asWritten />
      ))}
      {problem && <p className={mods.length > 0 ? "small muted" : "muted"}>{problem}</p>}
      {mods.length === 0 ? (
        state.twitch === "ok" && <p className="muted">{MODVIEW_NO_MODS}</p>
      ) : (
        <div className="panel mv-mods-wrap">
          <table className="table mv-mods">
            <thead>
              <tr>
                <th>Mod</th>
                <th>Mod view</th>
                <th>Level</th>
                <th>Last used</th>
                <th>
                  <span className="sr-only">Change</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {mods.map((mod) => (
                <ModRow key={mod.userId} mod={mod} state={state} offline={offline} actions={actions} now={now} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="small dim mv-flat">{MODVIEW_LIST_NOTE}</p>
      {(state.devices ?? []).length > 0 && <p className="small dim mv-flat">{MODVIEW_DEVICES_NOTE}</p>}
    </div>
  );
}

function ModRow({
  mod,
  state,
  offline,
  actions,
  now,
}: {
  mod: ModEntry;
  state: ModViewState;
  offline: boolean;
  actions: ModViewActions;
  now: number;
}): ReactElement {
  const here = state.here.filter((h) => h.userId === mod.userId);
  const line = modLine(mod, here);
  const used = lastUsedWords(mod.lastUsedAt, line?.here === true, now);
  const devices = devicesLine(state.devices, mod.userId);
  if (mod.notAModSince !== null)
    return (
      <tr className="mv-gone">
        <td className="mv-nm">
          <b>{mod.name}</b>
          <div className="small">Not a mod on Twitch any more</div>
        </td>
        <td>
          <Chip>Ended</Chip>
        </td>
        <td>{MOD_LEVEL_LABELS[mod.level]}</td>
        <td className="small">{used}</td>
        <td className="small">Goes at the next start</td>
      </tr>
    );
  return (
    <tr>
      <td className="mv-nm">
        <b>{mod.name}</b>
        {line &&
          (line.here ? (
            <div className="small mv-here">
              <span className="dot good" /> {line.text}
            </div>
          ) : (
            <div className="small muted">{line.text}</div>
          ))}
        {devices && (
          <div className="small dim mv-devices" data-testid="mv-devices">
            {devices}
          </div>
        )}
      </td>
      <td>
        <Switch label={`${mod.name}'s mod view`} on={mod.on} disabled={offline} onChange={(next) => actions.setMod(mod, { on: next })} />
      </td>
      <td>
        <select
          className="select mv-level"
          aria-label={`${mod.name}'s level`}
          value={mod.level}
          disabled={offline || !mod.on}
          onChange={(e) => actions.pickLevel(mod, e.currentTarget.value as ModLevel)}
        >
          {MOD_LEVELS.map((level) => (
            <option key={level} value={level}>
              {MOD_LEVEL_LABELS[level]}
            </option>
          ))}
        </select>
      </td>
      <td className="small muted">{used}</td>
      <td className="mv-acts">
        {mod.on && (
          <>
            <Button label="Adjust" size="sm" variant="ghost" disabled={offline} onClick={() => actions.adjust(mod)} />{" "}
            <Button
              label="Take away"
              size="sm"
              variant="ghost"
              className="danger"
              title="Take access away at once"
              disabled={offline}
              onClick={() => actions.takeAway(mod)}
            />
          </>
        )}
      </td>
    </tr>
  );
}

/** S-55 "The ready-made levels": the same for everyone, from the protocol's table. */
export function LevelsTable(): ReactElement {
  return (
    <>
      <h3 aria-level={2} id="modview-levels" className="mv-h">
        The ready-made levels
      </h3>
      <div className="card mv-levels-card">
        <table className="mv-levels">
          <thead>
            <tr>
              <th>What they can use</th>
              <th>Helper</th>
              <th>Trusted</th>
            </tr>
          </thead>
          <tbody>
            {levelTable().map((group) => [
              <tr key={group.area} className="mv-area">
                <td colSpan={3}>{group.label}</td>
              </tr>,
              ...group.rows.map((row) => (
                <tr key={row.tick}>
                  <td>{row.label}</td>
                  <td className={row.helper ? "mv-y" : "mv-n"}>{row.helper ? "Yes" : "No"}</td>
                  <td className={row.trusted ? "mv-y" : "mv-n"}>{row.trusted ? "Yes" : "No"}</td>
                </tr>
              )),
            ])}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** Hints after a tick's words in Adjust. */
const TICK_HINTS: Partial<Readonly<Record<ModTick, string>>> = {
  "viewers.yourNotes": "only you have seen them so far",
  "live.panic": "asks you first",
};

/** S-55 "Adjust, for one mod": the level, then a tick per area. Each tick saves at once. */
export function AdjustTicks({
  mod,
  disabled,
  titleId,
  onLevel,
  onTick,
}: {
  mod: ModEntry;
  disabled: boolean;
  titleId: string;
  onLevel: (level: ModLevel) => void;
  onTick: (tick: ModTick, on: boolean) => void;
}): ReactElement {
  const has = ticksOf(mod);
  return (
    <div className="col mv-adjust">
      <div className="row">
        <h2 className="grow" id={titleId}>
          {mod.name}
        </h2>
        <Chip>{MOD_LEVEL_LABELS[mod.level]}</Chip>
      </div>
      <Segmented
        label={`${mod.name}'s level`}
        options={MOD_LEVELS.map((level) => ({ label: MOD_LEVEL_LABELS[level] }))}
        value={MOD_LEVELS.indexOf(mod.level)}
        onChange={(i) => !disabled && onLevel(MOD_LEVELS[i] ?? mod.level)}
      />
      <div className="mv-ticks">
        {MOD_AREAS.map((area) => {
          const ticks = MOD_TICKS.filter((t) => MOD_TICK_INFO[t].area === area);
          if (ticks.length === 0) return null;
          return (
            <div key={area} className="mv-tick-area" role="group" aria-labelledby={`${titleId}-${area}`}>
              <h4 id={`${titleId}-${area}`}>{MOD_AREA_LABELS[area]}</h4>
              {ticks.map((tick) => (
                <label key={tick} className="check mv-tick">
                  <input type="checkbox" className="box" checked={has.has(tick)} disabled={disabled} onChange={(e) => onTick(tick, e.currentTarget.checked)} />{" "}
                  {MOD_TICK_INFO[tick].short}
                  {TICK_HINTS[tick] && <span className="small dim"> · {TICK_HINTS[tick]}</span>}
                </label>
              ))}
            </div>
          );
        })}
      </div>
      <span className="small dim">{ADJUST_NOTE}</span>
    </div>
  );
}

/** The ticks after one is ticked or unticked, and the level they read as. */
export function afterTick(mod: ModEntry, tick: ModTick, on: boolean): { level: ModLevel; ticks: ModTick[] } {
  const now = ticksOf(mod);
  const ticks = MOD_TICKS.filter((t) => (t === tick ? on : now.has(t)));
  return { level: levelOfTicks(ticks), ticks };
}

/** The state with one mod changed as a change asks, to show at once. */
function withMod(state: ModViewState, userId: string, change: Omit<ModViewSetModParams, "userId">): ModViewState {
  return {
    ...state,
    mods: state.mods.map((m) =>
      m.userId === userId
        ? {
            ...m,
            ...(change.on === undefined ? {} : { on: change.on }),
            ...(change.level === undefined ? {} : { level: change.level }),
            ...(change.ticks === undefined ? {} : { ticks: change.ticks }),
            ...(change.panicAllowed === undefined ? {} : { panicAllowed: change.panicAllowed }),
          }
        : m,
    ),
  };
}

/** The screen: the Core's state, the changes on their way, and the questions S-55 asks. */
export function ModViewScreen({ connection }: { connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [confirm, confirmDialog] = useConfirm();
  const topic = useTopic("modView.state");
  const offline = connection !== "connected";
  const [shown, setShown] = useState<ModViewState | null>(null);
  const [notice, setNotice] = useState<ModViewNotice | null>(null);
  const [adjusting, setAdjusting] = useState<string | null>(null);
  const queue = useRef<ChangeQueue<ModViewState> | null>(null);
  queue.current ??= createChangeQueue<ModViewState>(setShown);
  const adjustId = useId();

  useEffect(() => {
    if (topic) queue.current!.follow(topic);
  }, [topic]);

  // A notice about a mod goes once they are switched on again, or are no longer listed (lesson 80).
  const noticeGone = notice !== null && shown !== null && !shown.mods.some((m) => m.userId === notice.userId && !m.on);
  useEffect(() => {
    if (noticeGone) setNotice(null);
  }, [noticeGone]);

  /** One change: shown at once, sent in turn; the Core's answer is what stays. Null once done, else why not. */
  const change = async (apply: (s: ModViewState) => ModViewState, call: () => Promise<ModViewResult>, failTitle: string): Promise<boolean> => {
    let refused: string | null = null;
    let note: string | null = null;
    const problem = await queue.current!.change(apply, async () => {
      const result = await call();
      if (!result.ok) refused = result.message ?? "Not changed.";
      else note = result.message;
      return result.state;
    });
    const why = refused ?? (problem === null ? null : NO_ANSWER);
    if (why !== null) toaster.show({ kind: "problem", title: failTitle, text: why });
    // Done here, with something still to come at the relay (its answers with a message).
    else if (note !== null) toaster.show({ kind: "warning", title: "Changed here", text: note });
    return why === null;
  };

  /** The mod as the screen shows it now, changes on their way included (lesson 48). */
  const current = (userId: string): ModEntry | undefined => queue.current!.now()?.mods.find((m) => m.userId === userId);

  const setMod = async (mod: ModEntry, patch: Omit<ModViewSetModParams, "userId">): Promise<boolean> => {
    const now = current(mod.userId) ?? mod;
    const next = {
      level: patch.level ?? now.level,
      ticks: patch.ticks ?? (patch.level === undefined ? now.ticks : [...ticksOf({ ...now, level: patch.level })]),
    };
    let full = patch;
    if (patch.panicAllowed === undefined && givesPanic(now, next)) {
      const yes = await confirm({
        title: `Let ${now.name} press the panic button?`,
        body: PANIC_QUESTION_BODY,
        confirmLabel: "Let them",
        cancelLabel: "Cancel",
        tone: "primary",
      });
      if (!yes) return false;
      full = { ...patch, panicAllowed: true };
    }
    return change(
      (s) => withMod(s, mod.userId, full),
      () => bridge.request("modView.setMod", { userId: mod.userId, ...full }),
      full.on === false ? `${now.name} not switched off` : full.on === true ? `${now.name} not switched on` : `${now.name}'s access not changed`,
    );
  };

  const actions: ModViewActions = {
    setOn: (on) =>
      void change(
        (s) => ({ ...s, on }),
        () => bridge.request("modView.setOn", { on }),
        on ? "The mod view was not switched on" : "The mod view was not switched off",
      ),
    setMod: (mod, patch) => void setMod(mod, patch),
    pickLevel: (mod, level) => {
      if (level === "custom") {
        const now = current(mod.userId) ?? mod;
        void setMod(mod, { level: "custom", ticks: [...ticksOf(now)] });
        setAdjusting(mod.userId);
      } else void setMod(mod, { level, ticks: ticksOfLevel(level) });
    },
    adjust: (mod) => setAdjusting(mod.userId),
    takeAway: (mod) =>
      void change(
        (s) => withMod(s, mod.userId, { on: false }),
        () => bridge.request("modView.takeAway", { userId: mod.userId }),
        `${mod.name}'s access not taken away`,
      ).then((done) => done && setNotice({ userId: mod.userId, title: `${mod.name}'s access taken away`, text: TAKEN_AWAY_TEXT })),
    readMods: () =>
      void bridge.request("modView.readMods", {}).then(
        (result) => {
          queue.current!.follow(result.state);
          toaster.show(
            result.ok
              ? { kind: "done", title: readAgainWords(result.state.mods) }
              : { kind: "problem", title: "Not read again", text: result.message ?? NO_ANSWER },
          );
        },
        () => toaster.show({ kind: "problem", title: "Not read again", text: NO_ANSWER }),
      ),
    retry: () =>
      void bridge.request("modView.retry", {}).then(
        (result) => {
          queue.current!.follow(result.state);
          if (!result.ok) toaster.show({ kind: "problem", title: "Still can't reach the relay", text: result.message ?? NO_ANSWER });
        },
        () => toaster.show({ kind: "problem", title: "Still can't reach the relay", text: NO_ANSWER }),
      ),
    copyLink: (link) =>
      void copyText(link).then((copied) => toaster.show(copied ? { kind: "done", title: "Link copied" } : { kind: "problem", title: "Not copied" })),
  };

  const adjustingMod = adjusting === null ? undefined : shown?.mods.find((m) => m.userId === adjusting);
  return (
    <>
      <ModViewPage state={shown ?? topic} offline={offline} notice={notice} actions={actions} />
      {adjustingMod && (
        <AdjustDialog
          key={adjustingMod.userId}
          mod={adjustingMod}
          titleId={adjustId}
          disabled={offline || !adjustingMod.on || adjustingMod.notAModSince !== null}
          onLevel={(level) =>
            level === "custom"
              ? void setMod(adjustingMod, { level: "custom", ticks: [...ticksOf(adjustingMod)] })
              : void setMod(adjustingMod, { level, ticks: ticksOfLevel(level) })
          }
          onTick={(tick, on) => {
            const mod = current(adjustingMod.userId) ?? adjustingMod;
            void setMod(mod, afterTick(mod, tick, on));
          }}
          onClose={() => setAdjusting(null)}
        />
      )}
      {confirmDialog}
    </>
  );
}

function AdjustDialog({
  mod,
  titleId,
  disabled,
  onLevel,
  onTick,
  onClose,
}: {
  mod: ModEntry;
  titleId: string;
  disabled: boolean;
  onLevel: (level: ModLevel) => void;
  onTick: (tick: ModTick, on: boolean) => void;
  onClose: () => void;
}): ReactElement {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <Dialog ref={dialog} labelledBy={titleId} onClose={onClose} fallbackFocus={() => document.getElementById("modview-title")}>
      <div className="col">
        <AdjustTicks mod={mod} disabled={disabled} titleId={titleId} onLevel={onLevel} onTick={onTick} />
        <div className="row end">
          <button type="button" className="btn primary" ref={autofocus} onClick={() => dialog.current?.close("done")}>
            Done
          </button>
        </div>
      </div>
    </Dialog>
  );
}
