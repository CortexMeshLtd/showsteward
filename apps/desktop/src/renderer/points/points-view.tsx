/**
 * S-50 Viewer points (Studio, Viewers and games; decision record 60): the page's switch, the currency bar (add, rename,
 * delete a second one), the Firebot banner, how viewers earn, the chat commands and what they say, and the
 * balances: found by name, in an order, each changed in place or from its menu, with Reset everyone and its
 * undo. Every setting saves as it changes; the balances follow `points.state`'s version in every window.
 * Each Twitch channel has its own balances (lesson 41); with nobody signed in, a note says whose they are.
 */
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type ReactElement } from "react";
import {
  POINTS_COMMANDS,
  POINTS_LIMITS,
  POINTS_LINE_LABELS,
  POINTS_LINE_WORDS,
  POINTS_LINES,
  POINTS_ORDERS,
  POINTS_READY_LINES,
  type PointsChangeHow,
  type PointsCommand,
  type PointsCommandWho,
  type PointsCurrency,
  type PointsEarn,
  type PointsLines,
  type PointsList,
  type PointsNobody,
  type PointsOrder,
  type PointsRow,
  type PointsState,
} from "@showsteward/protocol";
import { autofocus, Dialog, Icon, MenuButton, PageHeader, Segmented, Switch, useConfirm, useToaster, type IconName } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { ShowMore, usePaged, useStickyBar } from "../regulars/long-list.js";
import { RegularDrawer } from "../regulars/person-card.js";
import { useSavedText } from "../shell/saved-text.js";
import { channelNote } from "../quotes/quotes-format.js";
import { LineBox } from "./line-box.js";
import { NumberBox } from "./number-box.js";
import {
  changeProblem,
  count,
  currencyNameProblem,
  importedBody,
  importedTitle,
  lastHereCell,
  nobodyLine,
  oneUnit,
  ORDER_LABELS,
  readLogins,
  readWhole,
  resetLine,
  showingLine,
  SUBSCRIBERS_SUB,
  thisStreamCell,
  totalsLine,
} from "./points-format.js";
import { keptUnsaved, whyNot } from "../shell/why-not.js";

const NO_ANSWER = "ShowSteward's background service did not answer. Try again.";

type SaveCurrency = (id: string, change: (c: PointsCurrency) => PointsCurrency) => Promise<string | null>;

export function PointsScreen({ connection }: { connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [confirm, confirmDialog] = useConfirm();
  const state = useTopic("points.state");
  const offline = connection !== "connected";
  const [chosen, setChosen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [nobodyOpen, setNobodyOpen] = useState(false);
  const [linesOpen, setLinesOpen] = useState(false);

  // Each currency as last saved: two quick changes build on each other, not on what was drawn (lesson 48).
  const saved = useRef(new Map<string, PointsCurrency>());
  useEffect(() => {
    if (!state) return;
    saved.current = new Map(state.currencies.map((c) => [c.id, c]));
  }, [state]);

  const saveCurrency: SaveCurrency = async (id, change) => {
    const base = saved.current.get(id) ?? state?.currencies.find((c) => c.id === id);
    if (!base) return NO_ANSWER;
    const next = change(base);
    saved.current.set(id, next);
    try {
      const answer = await bridge.request("points.saveCurrency", { currency: next });
      const back = answer.state.currencies.find((c) => c.id === id);
      if (back) saved.current.set(id, back);
      return answer.ok ? null : answer.reason;
    } catch (err) {
      if (!keptUnsaved(err)) saved.current.set(id, base);
      return whyNot(err, NO_ANSWER);
    }
  };
  const save = async (params: { on?: boolean; nobodyEarns?: PointsNobody; lines?: PointsLines }, failed: string): Promise<boolean> => {
    try {
      const answer = await bridge.request("points.save", params);
      if (!answer.ok) toaster.show({ kind: "problem", title: failed, text: answer.reason });
      return answer.ok;
    } catch (err) {
      toaster.show({ kind: "problem", title: failed, text: whyNot(err, NO_ANSWER) });
      return false;
    }
  };

  // The page's own switch is in the header with its state in words (SHW-11); switched off, the page is one card with it.
  const head = (switchable: PointsState | null) => (
    <PageHeader
      title="Viewer points"
      headingId="points-title"
      lead="Viewers earn them by watching, chatting and supporting you, and spend them on games and commands. Just for fun: they can't be bought, and they're kept apart from Twitch's channel points."
      actions={switchable && <Switch words label="Viewer points" on disabled={offline} onChange={(on) => void save({ on }, "Not switched off")} />}
    />
  );

  if (!state)
    return (
      <section className="pt-page" aria-labelledby="points-title">
        {head(null)}
        <p className="muted">{offline ? "Viewer points show here once ShowSteward's background service is running." : "Loading…"}</p>
      </section>
    );

  if (!state.on) {
    const first = state.currencies[0]?.name ?? "Coins";
    return (
      <section className="pt-page" aria-labelledby="points-title">
        {head(null)}
        <div className="card pt-off">
          <div className="row">
            <Icon name="coin" size="lg" className="dim" />
            <div className="grow">
              <b>Viewer points are off</b>
              <div className="small muted">Nobody earns, games and prices don't run, and the commands say nothing. Everyone's {first} are kept.</div>
            </div>
            <Switch label="Viewer points" on={false} disabled={offline} onChange={(on) => void save({ on }, "Not switched on")} />
          </div>
        </div>
      </section>
    );
  }

  const currency = state.currencies.find((c) => c.id === chosen) ?? state.currencies[0]!;
  const isFirst = currency.id === state.currencies[0]!.id;
  const whose = channelNote(state.balancesOf, "balances");
  const others = state.currencies.filter((c) => c.id !== currency.id).map((c) => c.name);

  const addCurrency = async (name: string): Promise<void> => {
    try {
      const answer = await bridge.request("points.addCurrency", { name });
      if (!answer.ok) {
        toaster.show({ kind: "problem", title: "Not added", text: answer.reason });
        return;
      }
      const made = answer.state.currencies.find((c) => c.name.toLowerCase() === name.trim().toLowerCase());
      if (made) setChosen(made.id);
      toaster.show({ kind: "done", title: `${made?.name ?? name.trim()} added. It earns nothing until you set it` });
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not added", text: whyNot(err, NO_ANSWER) });
    }
  };

  const removeCurrency = async (): Promise<void> => {
    const ok = await confirm({
      title: `Delete ${currency.name}?`,
      body: `Everyone's ${currency.name} go, with its earning and commands. This can't be undone.`,
      confirmLabel: `Delete ${currency.name}`,
      asWritten: true,
      cancelLabel: "Keep it",
      tone: "danger",
    });
    if (!ok) return;
    try {
      const answer = await bridge.request("points.removeCurrency", { currency: currency.id });
      if (answer.ok) {
        setChosen(null);
        toaster.show({ kind: "done", title: `${currency.name} deleted` });
      } else toaster.show({ kind: "problem", title: "Not deleted", text: answer.reason });
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not deleted", text: whyNot(err, NO_ANSWER) });
    }
  };

  return (
    <section className="pt-page" aria-labelledby="points-title">
      {head(state)}
      <div className="row pt-bar">
        <span className="label">Currency</span>
        <Segmented
          label="Currency"
          options={state.currencies.map((c) => ({ label: <>{c.name}</> }))}
          value={state.currencies.indexOf(currency)}
          onChange={(i) => setChosen(state.currencies[i]?.id ?? null)}
        />
        {state.currencies.length < POINTS_LIMITS.currencies && (
          <button type="button" className="btn ghost sm" disabled={offline} onClick={() => setAdding(true)}>
            <Icon name="plus" size="sm" /> Add a currency
          </button>
        )}
        <span className="spacer" />
        <NameBox key={currency.id} currency={currency} others={others} disabled={offline} saveCurrency={saveCurrency} />
        <MenuButton
          label={`More about ${currency.name}`}
          align="right"
          trigger={
            <button type="button" className="btn ghost icon sm" aria-label={`More about ${currency.name}`} title="More">
              <Icon name="more" size="sm" />
            </button>
          }
          items={() => [
            isFirst
              ? { label: `Delete ${currency.name}`, icon: "trash", danger: true, later: "The first currency can't be deleted." }
              : { label: `Delete ${currency.name}`, icon: "trash", danger: true, onSelect: () => void removeCurrency() },
          ]}
        />
      </div>

      <div className="pt-cols">
        <div className="grid g2 pt-grid">
          <div>
            {whose && (
              <div className="banner info pt-whose">
                <Icon name="tv" />
                <div className="grow">
                  <b>{whose.title}</b>
                  <span>{whose.text}</span>
                </div>
                <a className="btn sm" href="#twitch">
                  Sign in
                </a>
              </div>
            )}
            {state.imported && (
              <div className="banner info pt-banner">
                <Icon name="package" />
                <div className="grow">
                  <b>{importedTitle(state.imported.at)}</b>
                  <span>{importedBody(state.imported.viewers, state.imported.currency, state.imported.watch)}</span>
                </div>
                <a className="btn sm ghost" href="#import-export/last">
                  What came across
                </a>
              </div>
            )}
            <EarnCard key={currency.id} currency={currency} state={state} disabled={offline} saveCurrency={saveCurrency} onNobody={() => setNobodyOpen(true)} />
          </div>
          <div className="col pt-right">
            <CommandsCard key={currency.id} currency={currency} disabled={offline} saveCurrency={saveCurrency} onLines={() => setLinesOpen(true)} />
            <div className="card pt-spend">
              <div className="row top">
                <Icon name="dice" />
                <div className="grow small">
                  <b>Spending them</b>
                  <div className="muted">On games (slots, a heist and a duel) and on any command you give a price.</div>
                </div>
                <a className="btn sm" href="#games">
                  Games
                </a>
              </div>
            </div>
          </div>
        </div>

        <div className="pt-list">
          <Balances state={state} currency={currency} offline={offline} confirm={confirm} />
        </div>
      </div>

      {adding && (
        <AddCurrencyDialog
          first={state.currencies[0]!.name}
          names={state.currencies.map((c) => c.name)}
          onDone={(name) => {
            setAdding(false);
            if (name !== null) void addCurrency(name);
          }}
        />
      )}
      {nobodyOpen && (
        <NobodyDialog
          nobody={state.nobodyEarns}
          onDone={(nobody) => {
            setNobodyOpen(false);
            if (nobody) void save({ nobodyEarns: nobody }, "Not saved");
          }}
        />
      )}
      {linesOpen && (
        <LinesDialog
          lines={state.lines}
          onDone={(lines) => {
            setLinesOpen(false);
            if (lines) void save({ lines }, "Not saved");
          }}
        />
      )}
      {confirmDialog}
    </section>
  );
}

// ---------------------------------------------------------------- the currency's name

function NameBox({
  currency,
  others,
  disabled,
  saveCurrency,
}: {
  currency: PointsCurrency;
  others: string[];
  disabled: boolean;
  saveCurrency: SaveCurrency;
}): ReactElement {
  const box = useSavedText(
    currency.name,
    (text) => {
      const problem = currencyNameProblem(text, others);
      if (problem) return Promise.resolve(problem);
      return saveCurrency(currency.id, (c) => ({ ...c, name: text.trim() }));
    },
    "the currency's name",
  );
  return (
    <span className="row pt-called">
      <span className="small muted">Called</span>
      <input
        className="input pt-name"
        aria-label="What the currency is called"
        maxLength={30}
        disabled={disabled}
        aria-invalid={box.error ? "true" : undefined}
        title={box.error ?? undefined}
        {...box.bind}
      />
      {box.error && (
        <span className="small pt-error" role="alert">
          {box.error}
        </span>
      )}
    </span>
  );
}

// ---------------------------------------------------------------- how viewers earn

function EarnRow({ icon, title, sub, children }: { icon: IconName; title: string; sub?: string; children: ReactElement | ReactElement[] }): ReactElement {
  return (
    <div className="earn">
      <Icon name={icon} />
      <div>
        <b>{title}</b>
        {sub && <span className="s">{sub}</span>}
      </div>
      {children}
    </div>
  );
}

function EarnCard({
  currency,
  state,
  disabled,
  saveCurrency,
  onNobody,
}: {
  currency: PointsCurrency;
  state: PointsState;
  disabled: boolean;
  saveCurrency: SaveCurrency;
  onNobody: () => void;
}): ReactElement {
  const e = currency.earn;
  const name = currency.name;
  const { earn: max, minutes, subTimes } = POINTS_LIMITS;
  const set = (change: (earn: PointsEarn) => PointsEarn) => (_n: number) => saveCurrency(currency.id, (c) => ({ ...c, earn: change({ ...c.earn }) }));
  const amount = (value: number, label: string, put: (earn: PointsEarn, n: number) => PointsEarn, wide = true): ReactElement => (
    <NumberBox value={value} label={label} min={0} max={max} wide={wide} disabled={disabled} save={(n) => set((x) => put(x, n))(n)} />
  );
  const every = (value: number, label: string, put: (earn: PointsEarn, n: number) => PointsEarn): ReactElement => (
    <NumberBox value={value} label={label} min={minutes.min} max={minutes.max} disabled={disabled} save={(n) => set((x) => put(x, n))(n)} />
  );
  return (
    <div className="card pt-earn">
      <div className="row pt-card-head">
        <h2 className="grow sec-title">How viewers earn</h2>
        <span className="chip">
          <Icon name="tv" size="sm" /> Only while you're live
        </span>
      </div>
      <EarnRow icon="eye" title="Watching" sub="Everyone Twitch lists as in your chat">
        <span className="amt">
          {amount(e.amount, `${name} for watching`, (x, n) => ({ ...x, amount: n }))} every{" "}
          {every(e.everyMinutes, "Minutes between watching", (x, n) => ({ ...x, everyMinutes: n }))} min
        </span>
      </EarnRow>
      <EarnRow icon="chat" title="Chatting" sub="On top of watching, at most once in a while">
        <span className="amt">
          {amount(e.chat.amount, `${name} for chatting`, (x, n) => ({ ...x, chat: { ...x.chat, amount: n } }))} once in{" "}
          {every(e.chat.everyMinutes, "Minutes between chatting", (x, n) => ({ ...x, chat: { ...x.chat, everyMinutes: n } }))} min
        </span>
      </EarnRow>
      <EarnRow icon="star" title="Subscribers earn faster" sub={SUBSCRIBERS_SUB}>
        <span className="amt">
          <NumberBox
            value={e.subTimes}
            label="Times as many"
            min={subTimes.min}
            max={subTimes.max}
            disabled={disabled}
            save={(n) => set((x) => ({ ...x, subTimes: n }))(n)}
          />{" "}
          times as many
        </span>
      </EarnRow>
      <h3 className="pt-support">For supporting you</h3>
      <EarnRow icon="heart" title="A follow">
        <span className="amt">
          {amount(e.follow, `${name} for a follow`, (x, n) => ({ ...x, follow: n }))} {name}
        </span>
      </EarnRow>
      <EarnRow icon="star" title="A sub or resub">
        <span className="amt">
          {amount(e.sub, `${name} for a sub`, (x, n) => ({ ...x, sub: n }))} {name}
        </span>
      </EarnRow>
      <EarnRow icon="gift" title="Gift subs" sub="To the gifter">
        <span className="amt">{amount(e.giftPerSub, `${name} for each gift sub`, (x, n) => ({ ...x, giftPerSub: n }))} for each sub</span>
      </EarnRow>
      <EarnRow icon="zap" title="Cheering">
        <span className="amt">{amount(e.cheerPer100, `${name} for cheering`, (x, n) => ({ ...x, cheerPer100: n }))} for every 100 bits</span>
      </EarnRow>
      <EarnRow icon="send" title="A raid" sub="To the channel who raids">
        <span className="amt">
          {amount(e.raid, `${name} for a raid`, (x, n) => ({ ...x, raid: n }))} {name}
        </span>
      </EarnRow>
      <EarnRow
        icon="dollar"
        title="A donation"
        // Decision record 51: no money is converted, so one in another currency earns nothing.
        sub={`Ko-fi, Tiltify, DonorDrive, Twitch charity, StreamElements, Streamlabs, Fourthwall, Buy Me a Coffee. In ${state.money} only: ShowSteward converts no money, so a donation in another currency earns nothing`}
      >
        <span className="amt">
          {amount(e.donationPerUnit, `${name} for a donation`, (x, n) => ({ ...x, donationPerUnit: n }))} for every {oneUnit(state.money)}
        </span>
      </EarnRow>
      <EarnRow icon="users" title="Nobody earns" sub={nobodyLine(state.nobodyEarns)}>
        <button type="button" className="btn ghost sm" disabled={disabled} aria-label="Change who earns nothing" onClick={onNobody}>
          Change
        </button>
      </EarnRow>
    </div>
  );
}

// ---------------------------------------------------------------- chat commands

const COMMAND_DOES: Readonly<Record<PointsCommand, (name: string) => string>> = {
  points: (name) => `Says how many ${name} they have, and their place`,
  give: () => "Gives some of theirs to someone else",
  add: (name) => `Adds ${name} to someone`,
  remove: (name) => `Takes ${name} from someone`,
  set: (name) => `Sets someone's ${name} to an amount`,
};
const COMMAND_EXAMPLE: Readonly<Record<PointsCommand, string | null>> = { points: null, give: "50", add: "100", remove: "100", set: "500" };
const COMMAND_NAMED: Readonly<Record<PointsCommand, string>> = { points: "points", give: "give", add: "add", remove: "remove", set: "set" };

function CommandsCard({
  currency,
  disabled,
  saveCurrency,
  onLines,
}: {
  currency: PointsCurrency;
  disabled: boolean;
  saveCurrency: SaveCurrency;
  onLines: () => void;
}): ReactElement {
  const toaster = useToaster();
  const put = (c: PointsCommand, patch: Partial<PointsCurrency["commands"][PointsCommand]>): void =>
    void saveCurrency(currency.id, (x) => ({ ...x, commands: { ...x.commands, [c]: { ...x.commands[c], ...patch } } })).then(
      (problem) => problem && toaster.show({ kind: "problem", title: "Not saved", text: problem }),
    );
  return (
    <div className="card pt-commands">
      <div className="row pt-card-head">
        <h2 className="grow sec-title">Chat commands</h2>
        <button type="button" className="btn ghost sm" disabled={disabled} onClick={onLines}>
          Change what they say
        </button>
      </div>
      <div className="pcmd pcmd-hd" aria-hidden="true">
        <span>Viewers type</span>
        <span>What it does</span>
        <span>Who can use it</span>
        <span>On</span>
      </div>
      {POINTS_COMMANDS.map((c) => {
        const command = currency.commands[c];
        return (
          <div className="pcmd" key={c}>
            <WordBox command={c} word={command.word} currency={currency} disabled={disabled} saveCurrency={saveCurrency} />
            <span className="small">
              {COMMAND_DOES[c](currency.name)}
              {COMMAND_EXAMPLE[c] && <span className="s mono">{`!${command.word} @name ${COMMAND_EXAMPLE[c]}`}</span>}
            </span>
            {c === "points" || c === "give" ? (
              <select
                className="select"
                aria-label={`Who can use !${command.word}`}
                value={command.who}
                disabled={disabled}
                onChange={(e) => put(c, { who: e.currentTarget.value as PointsCommandWho })}
              >
                <option value="everyone">Everyone</option>
                <option value="followers">Followers</option>
              </select>
            ) : (
              <span className="small">
                <span className="badge mod">mods</span> and you
              </span>
            )}
            <Switch label={`!${command.word}`} on={command.on} disabled={disabled} onChange={(on) => put(c, { on })} />
          </div>
        );
      })}
    </div>
  );
}

function WordBox({
  command,
  word,
  currency,
  disabled,
  saveCurrency,
}: {
  command: PointsCommand;
  word: string;
  currency: PointsCurrency;
  disabled: boolean;
  saveCurrency: SaveCurrency;
}): ReactElement {
  const box = useSavedText(
    `!${word}`,
    (text) => {
      const plain = text.trim().replace(/^!/, "").toLowerCase();
      if (!/^[a-z0-9_]{1,50}$/.test(plain)) return Promise.resolve("Use letters, digits or _, with no spaces.");
      const taken = POINTS_COMMANDS.find((c) => c !== command && currency.commands[c].word === plain);
      if (taken) return Promise.resolve(`!${plain} is already this currency's ${COMMAND_NAMED[taken]} command.`);
      return saveCurrency(currency.id, (x) => ({ ...x, commands: { ...x.commands, [command]: { ...x.commands[command], word: plain } } }));
    },
    `the ${COMMAND_NAMED[command]} command's name`,
  );
  return (
    <span className="col pt-word">
      <input
        className="input mono"
        aria-label={`Name of the ${COMMAND_NAMED[command]} command`}
        maxLength={POINTS_LIMITS.word + 1}
        spellCheck={false}
        autoComplete="off"
        disabled={disabled}
        aria-invalid={box.error ? "true" : undefined}
        title={box.error ?? undefined}
        {...box.bind}
      />
      {box.error && (
        <span className="small pt-error" role="alert">
          {box.error}
        </span>
      )}
    </span>
  );
}

// ---------------------------------------------------------------- balances

function Balances({
  state,
  currency,
  offline,
  confirm,
}: {
  state: PointsState;
  currency: PointsCurrency;
  offline: boolean;
  confirm: ReturnType<typeof useConfirm>[0];
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [find, setFind] = useState("");
  const [order, setOrder] = useState<PointsOrder>("most");
  const [list, setList] = useState<PointsList | null>(null);
  const [changing, setChanging] = useState<{ row: PointsRow; how: PointsChangeHow } | null>(null);
  const [card, setCard] = useState<PointsRow | null>(null);
  const totals = state.totals[currency.id] ?? { viewers: 0, points: 0 };
  const name = currency.name;
  // UX-068: the search stays at the top and the column names under it while the list scrolls; 50 rows at a time.
  const bar = useStickyBar();
  const paged = usePaged(`${currency.id}|${find}|${order}`);

  // The newest question wins: an answer to an older one is dropped.
  const asked = useRef(0);
  useEffect(() => {
    if (offline) return;
    const n = ++asked.current;
    bridge.request("points.list", { currency: currency.id, find, order }).then(
      (answer) => n === asked.current && setList(answer),
      () => undefined, // what is shown stays
    );
  }, [bridge, offline, currency.id, find, order, state.version]);

  const reset = async (): Promise<void> => {
    const ok = await confirm({
      title: `Reset everyone's ${name}?`,
      body: `All ${count(totals.viewers)} ${totals.viewers === 1 ? "viewer goes" : "viewers go"} back to 0 ${name}. Earning, games and prices carry on as they are. ShowSteward keeps a copy first, stored locally on this computer where we have no access to it, so you can undo it until the next reset.`,
      confirmLabel: "Reset everyone",
      cancelLabel: "Keep them",
      tone: "danger",
    });
    if (!ok) return;
    try {
      const answer = await bridge.request("points.reset", { currency: currency.id });
      if (answer.ok) toaster.show({ kind: "done", title: `Everyone's ${name} are back to 0. Undo is in Balances until the next reset.` });
      else toaster.show({ kind: "problem", title: "Not reset", text: answer.reason });
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not reset", text: whyNot(err, NO_ANSWER) });
    }
  };
  // Busy while it runs: a second press adds nothing (PTS5-2).
  const [undoing, setUndoing] = useState(false);
  const undo = async (): Promise<void> => {
    if (undoing) return;
    setUndoing(true);
    try {
      const answer = await bridge.request("points.undoReset", {});
      if (answer.ok) toaster.show({ kind: "done", title: `Everyone's ${name} are back as they were` });
      else toaster.show({ kind: "problem", title: "Not undone", text: answer.reason });
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not undone", text: whyNot(err, NO_ANSWER) });
    } finally {
      setUndoing(false);
    }
  };

  const now = Date.now();
  const rows = list?.rows ?? [];
  const nobody = totals.viewers === 0 && (list === null || list.of === 0);
  const lastReset = state.lastReset?.currency === currency.id ? state.lastReset : null;
  const searching = find.trim() !== "";

  return (
    <>
      <div className="row pt-balances-head">
        <h2 className="sec-title">Balances</h2>
        <span className="small muted">{totalsLine(totals.viewers, totals.points, name)}</span>
        {lastReset && (
          <span className="small muted pt-undo">
            {resetLine(lastReset.at)}{" "}
            <button
              type="button"
              className="btn ghost sm pt-undo-btn"
              disabled={offline}
              aria-busy={undoing ? "true" : undefined}
              aria-disabled={undoing ? "true" : undefined}
              onClick={() => void undo()}
            >
              {undoing ? "Undoing…" : "Undo"}
            </button>
          </span>
        )}
        <span className="spacer" />
        <button type="button" className="btn sm danger" disabled={offline || totals.viewers === 0} onClick={() => void reset()}>
          <Icon name="refresh" size="sm" /> Reset everyone
        </button>
      </div>
      {nobody && !searching ? (
        <div className="card pt-empty">
          <div className="row">
            <Icon name="coin" size="lg" />
            <div className="grow">
              <b>Nobody has any {name} yet</b>
              <div className="small muted">
                {currency.earn.amount > 0
                  ? `Viewers start earning the next time you go live: ${count(currency.earn.amount)} every ${currency.earn.everyMinutes === 1 ? "minute" : `${count(currency.earn.everyMinutes)} minutes`} for watching, to start with.`
                  : `Viewers start earning once you set how they earn ${name}, above.`}
              </div>
            </div>
          </div>
          <div className="row pt-empty-go">
            <a className="btn sm ghost" href="#import-export">
              Bring them from Firebot
            </a>
          </div>
        </div>
      ) : (
        <>
          <div className="row pt-tools long-bar" ref={bar}>
            <div className="search pt-search">
              <Icon name="search" size="sm" />
              <input
                className="input"
                type="search"
                placeholder="Find a viewer"
                aria-label="Find a viewer"
                maxLength={POINTS_LIMITS.find}
                value={find}
                onChange={(e) => setFind(e.currentTarget.value)}
              />
            </div>
            <select className="select pt-order" aria-label="Order" value={order} onChange={(e) => setOrder(e.currentTarget.value as PointsOrder)}>
              {POINTS_ORDERS.map((o) => (
                <option key={o} value={o}>
                  {ORDER_LABELS[o]}
                </option>
              ))}
            </select>
          </div>
          {list && rows.length === 0 ? (
            <p className="muted pt-none">{searching ? `Nobody matches "${find.trim()}".` : `Nobody has any ${name} yet.`}</p>
          ) : (
            <div className="panel pt-table-wrap long-wrap">
              <table className="table pt-table long-head">
                <thead>
                  <tr>
                    <th className="pt-place">Place</th>
                    <th>Viewer</th>
                    <th className="pt-right">{name}</th>
                    <th className="pt-right">This stream</th>
                    <th>Last here</th>
                    <th className="pt-act">
                      <span className="sr-only">Change</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, paged.shown).map((row) =>
                    changing?.row.userId === row.userId ? (
                      <tr key={row.userId}>
                        <td className="num">{count(row.place)}</td>
                        <td>
                          <b>{row.name}</b>
                        </td>
                        <td colSpan={4} className="pt-changing">
                          <ChangeInPlace
                            row={row}
                            how={changing.how}
                            currency={currency}
                            onDone={() => {
                              setChanging(null);
                              requestAnimationFrame(() => document.getElementById(`pt-change-${row.userId}`)?.focus());
                            }}
                          />
                        </td>
                      </tr>
                    ) : (
                      <tr key={row.userId}>
                        <td className="num">{count(row.place)}</td>
                        <td>
                          <b>{row.name}</b>
                        </td>
                        <td className="num pt-right">{count(row.balance)}</td>
                        <td className={row.thisStream === null ? "num dim pt-right" : "num muted pt-right"}>{thisStreamCell(row.thisStream)}</td>
                        <td className="pt-date">{lastHereCell(row.lastHere, now)}</td>
                        <td>
                          <div className="row end pt-row-act">
                            <button
                              type="button"
                              id={`pt-change-${row.userId}`}
                              className="btn ghost sm"
                              aria-label={`Change ${row.name}'s ${name}`}
                              disabled={offline}
                              onClick={() => setChanging({ row, how: "add" })}
                            >
                              Change
                            </button>
                            <MenuButton
                              label={`More about ${row.name}`}
                              align="right"
                              floating
                              trigger={
                                <button type="button" className="btn ghost icon sm" aria-label={`More about ${row.name}`} title="More">
                                  <Icon name="more" size="sm" />
                                </button>
                              }
                              items={() => [
                                { label: "Open their card", icon: "user", onSelect: () => setCard(row) },
                                { label: `Add ${name}`, icon: "plus", onSelect: () => setChanging({ row, how: "add" }) },
                                { label: `Remove ${name}`, icon: "minus", onSelect: () => setChanging({ row, how: "remove" }) },
                                { label: `Set their ${name}`, icon: "edit", onSelect: () => setChanging({ row, how: "set" }) },
                              ]}
                            />
                          </div>
                        </td>
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
            </div>
          )}
          {list && rows.length > 0 && <ShowMore shown={paged.shown} here={rows.length} of={list.of} more={paged.more} counted={false} />}
          {list && rows.length > 0 && (
            <p className="small dim pt-showing">
              {showingLine(Math.min(paged.shown, rows.length), list.found, list.of, searching)} Balances follow a viewer's Twitch account, so a new name keeps
              their {name}.
            </p>
          )}
        </>
      )}
      {card && (
        <RegularDrawer
          key={card.userId}
          who={{ id: card.userId, login: card.login, name: card.name }}
          onClose={() => setCard(null)}
          fallbackFocus={() => document.getElementById("points-title")}
        />
      )}
    </>
  );
}

const HOW_LABELS: Readonly<Record<PointsChangeHow, string>> = { add: "Add", remove: "Remove", set: "Set to" };
const HOWS: readonly PointsChangeHow[] = ["add", "remove", "set"];

/** S-50 Change, in the row: Add, Remove or Set to, an amount, Cancel and Save. Enter saves, Esc cancels. */
function ChangeInPlace({
  row,
  how: start,
  currency,
  onDone,
}: {
  row: PointsRow;
  how: PointsChangeHow;
  currency: PointsCurrency;
  onDone: () => void;
}): ReactElement {
  const bridge = useBridge();
  const [how, setHow] = useState<PointsChangeHow>(start);
  const [text, setText] = useState(start === "set" ? count(row.balance) : "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Opened in place (from a button or a menu, which gives focus back before what was chosen is done): the amount has the keyboard.
  const amountBox = useRef<HTMLInputElement>(null);
  useEffect(() => amountBox.current?.focus(), []);
  const id = useId();

  const saveIt = async (): Promise<void> => {
    const problem = changeProblem(text, how, row.balance, currency.name);
    if (problem) return setError(problem);
    setBusy(true);
    try {
      const answer = await bridge.request("points.change", {
        currency: currency.id,
        who: { id: row.userId, login: row.login, name: row.name },
        how,
        amount: readWhole(text)!,
      });
      if (answer.ok) return onDone();
      setError(answer.reason);
    } catch (err) {
      setError(whyNot(err, NO_ANSWER));
    }
    setBusy(false);
  };
  const keys = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onDone();
    } else if (event.key === "Enter" && !(event.target instanceof HTMLButtonElement)) {
      event.preventDefault();
      void saveIt();
    }
  };
  return (
    <div className="row wrap pt-change" onKeyDown={keys} role="group" aria-label={`Change ${row.name}'s ${currency.name}`}>
      <span className="small muted">Has {count(row.balance)}.</span>
      <Segmented
        label="How"
        options={HOWS.map((h) => ({ label: HOW_LABELS[h] }))}
        value={HOWS.indexOf(how)}
        onChange={(i) => {
          setHow(HOWS[i]!);
          setError(null);
        }}
      />
      <input
        ref={amountBox}
        className="input num pt-amount"
        inputMode="numeric"
        aria-label={currency.name}
        aria-invalid={error ? "true" : undefined}
        aria-describedby={error ? `${id}-why` : undefined}
        value={text}
        onChange={(e) => {
          setText(e.currentTarget.value);
          setError(null);
        }}
      />
      <span className="small muted">{currency.name}</span>
      {error && (
        <span id={`${id}-why`} className="small pt-error" role="alert">
          {error}
        </span>
      )}
      <span className="spacer" />
      <button type="button" className="btn sm ghost" onClick={onDone}>
        Cancel
      </button>
      <button type="button" className="btn sm primary" disabled={busy} onClick={() => void saveIt()}>
        Save
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- dialogs

function AddCurrencyDialog({ first, names, onDone }: { first: string; names: string[]; onDone: (name: string | null) => void }): ReactElement {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const result = useRef<string | null>(null);
  const [name, setName] = useState("");
  const [tried, setTried] = useState(false);
  const problem = currencyNameProblem(name, names);
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    setTried(true);
    if (problem) return;
    result.current = name.trim();
    dialog.current?.close("confirm");
  };
  return (
    <Dialog ref={dialog} labelledBy={`${id}-title`} describedBy={`${id}-body`} onClose={() => onDone(result.current)}>
      <form className="col own-dialog pt-dialog" onSubmit={submit}>
        <h2 id={`${id}-title`}>Add a currency</h2>
        <p id={`${id}-body`}>A second kind of points, earned alongside {first}. Games and prices say which one they use.</p>
        <div className="field">
          <label htmlFor={`${id}-name`}>Called</label>
          <input
            id={`${id}-name`}
            ref={autofocus}
            className="input"
            maxLength={30}
            autoComplete="off"
            value={name}
            aria-invalid={tried && problem ? "true" : undefined}
            aria-describedby={tried && problem ? `${id}-why` : undefined}
            onChange={(e) => setName(e.currentTarget.value)}
          />
          {tried && problem && (
            <span id={`${id}-why`} className="error">
              {problem}
            </span>
          )}
        </div>
        <div className="row end">
          <button type="button" className="btn ghost" onClick={() => dialog.current?.close("cancel")}>
            Cancel
          </button>
          <button type="submit" className="btn primary">
            Add
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function NobodyDialog({ nobody, onDone }: { nobody: PointsNobody; onDone: (nobody: PointsNobody | null) => void }): ReactElement {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const result = useRef<PointsNobody | null>(null);
  const [you, setYou] = useState(nobody.you);
  const [text, setText] = useState(nobody.logins.join("\n"));
  const read = readLogins(text);
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (!read.ok) return;
    result.current = { you, logins: read.logins };
    dialog.current?.close("confirm");
  };
  return (
    <Dialog ref={dialog} labelledBy={`${id}-title`} describedBy={`${id}-body`} onClose={() => onDone(result.current)}>
      <form className="col own-dialog pt-dialog" onSubmit={submit}>
        <h2 id={`${id}-title`}>Who earns nothing</h2>
        <p id={`${id}-body`}>Bots and your own account sit in chat all stream. Leave them out, and their points stay as they are.</p>
        <label className="check">
          <input ref={autofocus} type="checkbox" className="box" checked={you} onChange={(e) => setYou(e.currentTarget.checked)} />
          <span>You</span>
        </label>
        <div className="field">
          <label htmlFor={`${id}-names`}>And these accounts</label>
          <textarea
            id={`${id}-names`}
            className="input"
            rows={4}
            spellCheck={false}
            value={text}
            aria-invalid={read.ok ? undefined : "true"}
            aria-describedby={`${id}-why`}
            onChange={(e) => setText(e.currentTarget.value)}
          />
          <span id={`${id}-why`} className={read.ok ? "help" : "error"}>
            {read.ok ? "Their Twitch names, one on each line." : read.why}
          </span>
        </div>
        <div className="row end">
          <button type="button" className="btn ghost" onClick={() => dialog.current?.close("cancel")}>
            Cancel
          </button>
          <button type="submit" className="btn primary" disabled={!read.ok}>
            Save
          </button>
        </div>
      </form>
    </Dialog>
  );
}

const POINTS_WORD_HELP: Readonly<Record<string, string>> = {
  user: "Who typed it",
  target: "Who they named",
  points: "The amount",
  balance: "What they have now",
};

function LinesDialog({ lines, onDone }: { lines: PointsLines; onDone: (lines: PointsLines | null) => void }): ReactElement {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const result = useRef<PointsLines | null>(null);
  const [texts, setTexts] = useState<Record<string, string>>(() => Object.fromEntries(POINTS_LINES.map((l) => [l, lines[l] ?? POINTS_READY_LINES[l]])));
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    // Only the lines changed are kept: the rest stay ready-made.
    result.current = Object.fromEntries(POINTS_LINES.filter((l) => texts[l] !== POINTS_READY_LINES[l]).map((l) => [l, texts[l]!]));
    dialog.current?.close("confirm");
  };
  return (
    <Dialog className="dialog wide" ref={dialog} labelledBy={`${id}-title`} describedBy={`${id}-body`} onClose={() => onDone(result.current)}>
      <form className="col own-dialog" onSubmit={submit}>
        <h2 id={`${id}-title`} tabIndex={-1} ref={autofocus}>
          What the commands say
        </h2>
        <p id={`${id}-body`}>Each currency's commands say these, with its own name. Left empty, a line says nothing.</p>
        <div className="pt-lines">
          {POINTS_LINES.map((l) => (
            <LineBox
              key={l}
              label={POINTS_LINE_LABELS[l]}
              value={texts[l]!}
              ready={POINTS_READY_LINES[l]}
              words={POINTS_LINE_WORDS[l]}
              help={POINTS_WORD_HELP}
              onChange={(text) => setTexts((t) => ({ ...t, [l]: text }))}
            />
          ))}
        </div>
        <div className="row end">
          <button type="button" className="btn ghost" onClick={() => dialog.current?.close("cancel")}>
            Cancel
          </button>
          <button type="submit" className="btn primary">
            Save
          </button>
        </div>
      </form>
    </Dialog>
  );
}
