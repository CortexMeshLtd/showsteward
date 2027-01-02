/**
 * Giveaways in the Studio (mock-up S-62; decision 68): #giveaways lists your giveaways, #giveaways/history is History
 * and #giveaways/settings what every giveaway shares. #giveaways/new and #giveaways/<id> open a giveaway's settings
 * (S-63, giveaway-editor.tsx). Running one happens on the dashboard's Giveaway panel (D-55); Run here only opens it.
 *
 * Everything here is stored locally on the streamer's computer, and we have no access to it.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactElement } from "react";
import {
  GIVEAWAY_KNOWN_BOTS,
  GIVEAWAY_LIMITS,
  type GiveawayEntrants,
  type GiveawayHistory,
  type GiveawaySettings,
  type GiveawaySetup,
  type GiveawaysState,
} from "@showsteward/protocol";
import { Button, Crumbs, Dialog, EmptyState, Icon, PageColumns, PageHeader, SettingRow, Switch, useConfirm, useToaster, spell } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { studioCrumbs } from "../studio/studio-routes.js";
import { GiveawayEditor, useGiveawayKeepers } from "./giveaway-editor.js";
import { CantOpen, useGiveawaysCall, useNow } from "./giveaway-parts.js";
import {
  dayWords,
  enteredWords,
  giveawayLine62,
  giveawayRoute,
  historyMatches,
  historyPrize,
  lastRunWords,
  openBannerText,
  openBannerTitle,
  openNow,
  readGiveawaysRoute,
  runBlockedWhy,
  runByParts,
  tabRoute,
  VIA_WORDS,
  winnersCell,
  type GiveawaysTab,
} from "./giveaways-format.js";
import { whyNot } from "../shell/why-not.js";

const OFFLINE = "ShowSteward's background service isn't running";
const NO_ANSWER = "ShowSteward's background service did not answer. Try again in a moment.";

/** The dashboard's route for D-57's Pick someone in chat now (the dashboard's Giveaway panel opens its pick form there). */
export const DASHBOARD_PICK_ROUTE = "#giveaway/pick";

const go = (route: string): void => void (window.location.hash = route);

export function GiveawaysScreen({ hash, connection }: { hash: string; connection: ConnectionState | null }): ReactElement {
  const state = useTopic("giveaways.state");
  const online = connection === "connected";
  const route = readGiveawaysRoute(hash);
  const keepers = useGiveawayKeepers(state, connection, route.giveaway);
  const keeper = route.giveaway !== null && state ? keepers.keeperOf(route.giveaway) : null;
  // Keyed by the giveaway, not the route: a New giveaway's first save moves it to its own address and keeps the page.
  if (keeper && state) return <GiveawayEditor key={keeper.now().id} keeper={keeper} state={state} online={online} connection={connection} />;
  if (route.giveaway !== null && route.giveaway !== "new" && state) return <GiveawaysList state={state} online={online} tab="yours" gone />;
  return (
    <>
      {route.giveaway !== null && <Crumbs trail={studioCrumbs("giveaways", { label: "One giveaway" })} />}
      <GiveawaysList state={state} online={online} tab={route.tab} />
    </>
  );
}

// ---------------------------------------------------------------- #giveaways (S-62)

function GiveawaysList({
  state,
  online,
  tab,
  gone = false,
}: {
  state: GiveawaysState | null;
  online: boolean;
  tab: GiveawaysTab;
  gone?: boolean;
}): ReactElement {
  const bridge = useBridge();
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const full = (state?.saved.length ?? 0) >= GIVEAWAY_LIMITS.saved;
  const head = (
    <PageHeader
      title="Giveaways"
      headingId="giveaways-title"
      lead="Give something away in chat. Everyone who can enter has the same chance: entering is free, or costs one flat Coins price you choose."
      actions={
        <>
          <Button
            label="Pick someone in chat now"
            icon="users"
            title="On your dashboard's Giveaway panel: one person from everyone Twitch lists in your chat"
            onClick={() => void bridge.windows.open("dashboard", DASHBOARD_PICK_ROUTE)}
          />
          <Button
            label="New giveaway"
            icon="plus"
            variant="primary"
            disabled={!online || full}
            title={full ? `You can have ${GIVEAWAY_LIMITS.saved} giveaways. Delete one first.` : !online ? OFFLINE : undefined}
            onClick={() => go(giveawayRoute("new"))}
          />
        </>
      }
    />
  );
  if (!state)
    return (
      <section className="gvs-page" aria-labelledby="giveaways-title">
        {head}
        <p className="muted">{online ? "Loading…" : "Your giveaways show here once ShowSteward's background service is running."}</p>
      </section>
    );

  const order: readonly GiveawaysTab[] = ["yours", "history", "settings"];
  const tabKeys = (event: KeyboardEvent<HTMLElement>): void => {
    const at = order.indexOf(tab);
    const to =
      event.key === "ArrowLeft"
        ? order[(at + order.length - 1) % order.length]
        : event.key === "ArrowRight"
          ? order[(at + 1) % order.length]
          : event.key === "Home"
            ? order[0]
            : event.key === "End"
              ? order[order.length - 1]
              : null;
    if (!to) return;
    event.preventDefault();
    tabs.current[order.indexOf(to)]?.focus();
    go(tabRoute(to));
  };
  const label = (t: GiveawaysTab): ReactElement | string =>
    t === "yours" ? (
      <>
        Your giveaways <span className="dim num">{state.saved.length}</span>
      </>
    ) : t === "history" ? (
      <>
        History <span className="dim num">{state.historyCount}</span>
      </>
    ) : (
      "Settings"
    );

  return (
    <section className="gvs-page" aria-labelledby="giveaways-title">
      {head}
      <div className="tabs gvs-tabs">
        <div role="tablist" aria-label="Giveaways" onKeyDown={tabKeys}>
          {order.map((t, i) => (
            <button
              key={t}
              ref={(el) => {
                tabs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`gvs-tab-${t}`}
              aria-controls="gvs-panel"
              aria-selected={tab === t ? "true" : "false"}
              tabIndex={tab === t ? 0 : -1}
              className={tab === t ? "on" : undefined}
              onClick={() => go(tabRoute(t))}
            >
              {label(t)}
            </button>
          ))}
        </div>
      </div>
      {gone && <p className="small muted">That giveaway has been deleted. Here are the others.</p>}
      <div id="gvs-panel" role="tabpanel" aria-labelledby={`gvs-tab-${tab}`}>
        {tab === "yours" && <YoursTab state={state} online={online} />}
        {tab === "history" && <HistoryTab state={state} online={online} />}
        {tab === "settings" && <SettingsTab state={state} online={online} />}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- Your giveaways

function YoursTab({ state, online }: { state: GiveawaysState; online: boolean }): ReactElement {
  const bridge = useBridge();
  const points = useTopic("points.state");
  const regulars = useTopic("regulars.state");
  const running = openNow(state);
  const now = useNow(running?.phase === "open" && running.endsAt !== null);
  const currency = (id: string): string =>
    state.facts.currencies.find((c) => c.id === id)?.name ?? points?.currencies.find((c) => c.id === id)?.name ?? "Coins";
  const roleName = (id: string): string | null => regulars?.roles.find((r) => r.id === id)?.name ?? null;
  // The one open shows first (S-62 "How it behaves"); the rest in the Core's order: last run first, never-run last.
  const list = running?.giveaway
    ? [...state.saved.filter((g) => g.id === running.giveaway), ...state.saved.filter((g) => g.id !== running.giveaway)]
    : state.saved;

  return (
    <>
      {running && (
        <div className="banner info gvs-banner" role="status">
          <Icon name="gift" />
          <div className="grow">
            <b>{openBannerTitle(running)}</b>
            <span>{openBannerText(running, now)}</span>
          </div>
          <Button label="Open the dashboard" size="sm" onClick={() => void bridge.windows.open("dashboard")} />
        </div>
      )}
      {list.length === 0 ? (
        <div className="card">
          <EmptyState
            icon="gift"
            title="No giveaways yet"
            text="Make one with its prize, how to enter and who can enter. It is kept here, so you can run it again."
            action={<Button label="New giveaway" icon="plus" variant="primary" size="sm" disabled={!online} onClick={() => go(giveawayRoute("new"))} />}
          />
        </div>
      ) : (
        <ul className="card gvs-list" aria-label="Your giveaways">
          {list.map((g) => (
            <GiveawayRow
              key={g.id}
              g={g}
              state={state}
              online={online}
              line={giveawayLine62(g, currency, roleName)}
              isOpen={running?.giveaway === g.id}
              now={now}
            />
          ))}
        </ul>
      )}
      <p className="small dim gvs-foot">
        {spell("Run opens entries at once and sends the opening line in chat. One giveaway runs at a time, so Run is greyed while another is open. Up to")}{" "}
        {GIVEAWAY_LIMITS.saved} giveaways.
      </p>
    </>
  );
}

function GiveawayRow({
  g,
  state,
  online,
  line,
  isOpen,
  now,
}: {
  g: GiveawaySetup;
  state: GiveawaysState;
  online: boolean;
  line: string;
  isOpen: boolean;
  now: number;
}): ReactElement {
  const bridge = useBridge();
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const why = online ? runBlockedWhy(state, g) : OFFLINE;
  const title = g.prize || g.name;
  const run = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await bridge.request("giveaways.run", { id: g.id });
      if (result.ok) void bridge.windows.open("dashboard");
      else setRefused(result.reason);
    } catch (err) {
      setRefused(failureText(err, "change"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className={isOpen ? "gvs-row open" : "gvs-row"} data-testid={`giveaway-${g.id}`}>
      <Icon name="gift" className="gvs-row-icon" />
      <div className="grow gvs-row-words">
        <b className="truncate" title={g.name === title ? undefined : g.name}>
          {title}
        </b>
        <span className="s">{line}</span>
      </div>
      <span className="gvs-row-when">
        {isOpen ? (
          <span className="chip accent">
            <span className="dot live" aria-hidden="true" /> Open now
          </span>
        ) : (
          lastRunWords(g.lastRun, now)
        )}
      </span>
      <div className="row end gvs-row-acts">
        {isOpen ? (
          <Button label="Dashboard" size="sm" aria-label={`${title} on the dashboard`} onClick={() => void bridge.windows.open("dashboard")} />
        ) : (
          <Button label="Run" size="sm" aria-label={`Run ${title}`} busy={busy} disabled={why !== null} title={why ?? undefined} onClick={() => void run()} />
        )}
        <a className="btn ghost sm" href={giveawayRoute(g.id)} aria-label={`Edit ${title}`}>
          Edit
        </a>
      </div>
      {refused !== null && <CantOpen name={g.name} reason={refused} onClose={() => setRefused(null)} />}
    </li>
  );
}

// ---------------------------------------------------------------- History

function HistoryTab({ state, online }: { state: GiveawaysState; online: boolean }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const call = useGiveawaysCall();
  const [confirm, confirmDialog] = useConfirm();
  const [all, setAll] = useState<GiveawayHistory | null>(null);
  const [find, setFind] = useState("");
  const [saving, setSaving] = useState(false);
  const [who, setWho] = useState<string | null>(null);
  const now = useNow(false);
  // History's newest from the state, then every row kept (up to 200), read again when History changes.
  const newest = `${state.historyCount}:${state.history[0]?.run ?? ""}:${state.history[0]?.outcome ?? ""}:${state.history[0]?.winners.length ?? 0}`;
  useEffect(() => {
    if (!online) return;
    let live = true;
    bridge.request("giveaways.history", {}).then(
      (rows) => live && setAll(rows),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [bridge, online, newest]);
  const rows = (all ?? state.history).filter((r) => historyMatches(r, find));

  const exportCsv = async (): Promise<void> => {
    setSaving(true);
    try {
      const saved = await bridge.appPages.saveGiveaways();
      if (saved?.ok) toaster.show({ kind: "done", title: `Saved ${saved.name} in ${saved.folder}`, text: saved.message });
      else if (saved) toaster.show({ kind: "problem", title: "The file wasn't saved", text: saved.reason });
    } catch (err) {
      toaster.show({ kind: "problem", title: "The file wasn't saved", text: whyNot(err, NO_ANSWER) });
    } finally {
      setSaving(false);
    }
  };
  const clear = async (): Promise<void> => {
    const ok = await confirm({
      title: "Clear the giveaway history?",
      body: `Every giveaway in History (${state.historyCount}), who entered each and who won goes from this computer. Your saved giveaways stay. This can't be undone.`,
      confirmLabel: "Clear history",
      cancelLabel: "Keep it",
      tone: "danger",
    });
    if (!ok) return;
    const result = await call(() => bridge.request("giveaways.clearHistory", {}), "History wasn't cleared");
    if (result?.ok) {
      setAll([]);
      toaster.show({ kind: "done", title: result.message });
    }
  };

  return (
    <>
      <div className="row wrap gvs-hist-head">
        <div className="search gvs-search">
          <Icon name="search" size="sm" />
          <input
            className="input"
            type="search"
            placeholder="Find a prize or a winner"
            aria-label="Find a prize or a winner"
            value={find}
            onChange={(e) => setFind(e.currentTarget.value)}
          />
        </div>
        <span className="spacer" />
        <Button
          label="Export entrants and winners"
          icon="download"
          size="sm"
          busy={saving}
          disabled={!online || state.historyCount === 0}
          title={!online ? OFFLINE : state.historyCount === 0 ? "Nothing in History yet" : undefined}
          onClick={() => void exportCsv()}
        />
      </div>
      {state.historyCount === 0 ? (
        <div className="card">
          <EmptyState icon="history" title="Nothing in History yet" text="Each giveaway you run is kept here, with how many entered and who won." />
        </div>
      ) : (
        <div className="panel gvs-hist-wrap">
          <table className="table gvs-hist">
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Prize</th>
                <th scope="col">Entered</th>
                <th scope="col">Winners</th>
                <th scope="col">Run by</th>
                <th scope="col">
                  <span className="sr-only">Who entered</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const won = winnersCell(row);
                const by = runByParts(row.by);
                return (
                  <tr key={row.run}>
                    <td>{dayWords(row.at, now, true)}</td>
                    <td>
                      <b>{historyPrize(row)}</b>
                      {row.pretend && <span className="small dim"> · pretend</span>}
                    </td>
                    <td className="num" title={row.kind === "pick" ? "Everyone Twitch listed in chat" : undefined}>
                      {enteredWords(row)}
                    </td>
                    <td className="gvs-wn">
                      {row.outcome === "open" ? (
                        <span className="chip accent">Open now</span>
                      ) : (
                        <>
                          {won.names}
                          {won.note && <span className={won.names ? "small dim" : "dim"}>{won.names ? ` · ${won.note}` : won.note}</span>}
                        </>
                      )}
                    </td>
                    <td>
                      {by.name}
                      {by.note && <span className="small dim"> {by.note}</span>}
                    </td>
                    <td>
                      {row.outcome === "open" || row.outcome === "cancelled" ? null : row.entrantsKept ? (
                        <Button
                          label="Who entered"
                          variant="ghost"
                          size="sm"
                          aria-label={`Who entered: ${historyPrize(row)}, ${dayWords(row.at, now)}`}
                          onClick={() => setWho(row.run)}
                        />
                      ) : (
                        <span className="small dim" title={`The list of who entered is kept for your last ${GIVEAWAY_LIMITS.entrantsKept} giveaways`}>
                          List not kept
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="dim">
                    Nothing in History matches “{find}”.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      <p className="small dim gvs-foot">
        Stored locally on your computer, and we have no access to it. The list of who entered is kept for your last {GIVEAWAY_LIMITS.entrantsKept} giveaways;
        older ones keep the prize, the date, how many entered and the winners. Export saves one CSV file with every giveaway kept, who entered each and who won.
        Never in a support bundle or a set-up file.
      </p>
      <div className="row gvs-clear">
        <Button
          label="Clear history…"
          variant="danger"
          size="sm"
          disabled={!online || state.historyCount === 0}
          title={!online ? OFFLINE : undefined}
          onClick={() => void clear()}
        />
      </div>
      {who !== null && <WhoEntered run={who} onClose={() => setWho(null)} />}
      {confirmDialog}
    </>
  );
}

/** "Who entered" for one giveaway in History: how each person entered, the winners marked. */
function WhoEntered({ run, onClose }: { run: string; onClose: () => void }): ReactElement {
  const bridge = useBridge();
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [list, setList] = useState<GiveawayEntrants | null>(null);
  const [failed, setFailed] = useState(false);
  const [find, setFind] = useState("");
  useEffect(() => {
    let live = true;
    bridge.request("giveaways.entrants", { run }).then(
      (answer) => live && setList(answer),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [bridge, run]);
  const q = find.trim().toLowerCase();
  const people = (list?.entrants ?? []).filter((e) => !q || e.user.name.toLowerCase().includes(q) || e.user.login.toLowerCase().includes(q));
  const winners = people.filter((e) => e.won);
  const rest = people.filter((e) => !e.won);
  return (
    <Dialog ref={dialog} size="wide" labelledBy={`${id}-title`} onClose={onClose}>
      <div className="col own-dialog gvs-who">
        <h2 id={`${id}-title`}>Who entered{list ? `: ${list.prize || "Picked from chat"}` : ""}</h2>
        {failed ? (
          <p className="error">The list couldn't be read. {NO_ANSWER}</p>
        ) : !list ? (
          <p className="muted">Loading…</p>
        ) : list.entrants === null ? (
          <p className="muted">The list of who entered is kept for your last {GIVEAWAY_LIMITS.entrantsKept} giveaways only.</p>
        ) : (
          <>
            <div className="row wrap">
              <span className="small muted grow">
                {list.entrants.length.toLocaleString("en-GB")} {list.entrants.length === 1 ? "person" : "people"}. Stored locally on your computer, and we have
                no access to it.
              </span>
              <div className="search gvs-search">
                <Icon name="search" size="sm" />
                <input
                  className="input"
                  type="search"
                  placeholder="Find a name"
                  aria-label="Find a name"
                  value={find}
                  onChange={(e) => setFind(e.currentTarget.value)}
                />
              </div>
            </div>
            <ul className="gvs-who-list" aria-label="Who entered">
              {[...winners, ...rest].slice(0, 500).map((e) => (
                <li key={e.user.id} className={e.won ? "won" : undefined}>
                  {e.won && <Icon name="star" size="sm" />}
                  <b className="truncate">{e.user.name || e.user.login}</b>
                  <span className="small muted">{VIA_WORDS[e.via]}</span>
                  {e.won && <span className="chip good">Won</span>}
                </li>
              ))}
            </ul>
            {people.length > 500 && <p className="small dim">The first 500 are shown. Find a name to see the others, or export the list.</p>}
          </>
        )}
        <div className="row end">
          <Button label="Close" variant="primary" onClick={() => dialog.current?.close()} />
        </div>
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Settings

function SettingsTab({ state, online }: { state: GiveawaysState; online: boolean }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const call = useGiveawaysCall();
  const [adding, setAdding] = useState("");
  const [addProblem, setAddProblem] = useState<string | null>(null);
  const [trying, setTrying] = useState(false);
  // The settings as last saved: two quick changes build on each other, not on what was drawn (lesson 48).
  const saved = useRef<GiveawaySettings>(state.settings);
  useEffect(() => {
    saved.current = state.settings;
  }, [state.settings]);
  const s = state.settings;
  const save = async (change: (s: GiveawaySettings) => GiveawaySettings): Promise<boolean> => {
    const base = saved.current;
    const next = change(base);
    saved.current = next;
    const result = await call(() => bridge.request("giveaways.saveSettings", { settings: next }), "Not saved");
    saved.current = result?.state.settings ?? base;
    return result?.ok ?? false;
  };
  const add = async (): Promise<void> => {
    const login = adding.trim().replace(/^@/, "").toLowerCase();
    if (!/^[a-z0-9_]{1,25}$/.test(login)) return setAddProblem("Write a Twitch name: letters, digits or _.");
    if (saved.current.neverEnter.includes(login) || (GIVEAWAY_KNOWN_BOTS as readonly string[]).includes(login))
      return setAddProblem(`${login} never enters already.`);
    if (saved.current.neverEnter.length >= GIVEAWAY_LIMITS.neverEnter) return setAddProblem(`You can add up to ${GIVEAWAY_LIMITS.neverEnter} names.`);
    setAddProblem(null);
    if (await save((x) => ({ ...x, neverEnter: [...x.neverEnter, login] }))) setAdding("");
  };
  // Try it runs the giveaway you ran last (or the first one), with pretend entrants, on the dashboard.
  const first = state.saved[0] ?? null;
  const tryWhy = !online
    ? OFFLINE
    : !first
      ? "Make a giveaway first."
      : openNow(state)
        ? `${openNow(state)!.name} is open. Try it once it has ended.`
        : state.raffleRunning
          ? "A Coins raffle is running."
          : null;
  const tryIt = async (): Promise<void> => {
    if (!first || trying) return;
    setTrying(true);
    const result = await call(() => bridge.request("giveaways.try", { id: first.id }), "It didn't start");
    setTrying(false);
    if (result?.ok) {
      toaster.show({ kind: "done", title: "Pretend giveaway running on your dashboard. Nothing goes to chat." });
      void bridge.windows.open("dashboard");
    }
  };

  return (
    <PageColumns>
      <section className="sec" aria-labelledby="gvs-mods">
        <h2 id="gvs-mods">Mods in chat</h2>
        <div className="card setting-list">
          <SettingRow
            toggles
            title="Mods can run giveaways from chat"
            text={
              <>
                <code>!giveaway open</code>, <code>!giveaway close</code> and <code>!giveaway draw</code>. Your Twitch mods and you. Each use is a line in
                Activity with their name.
              </>
            }
            control={(names) => (
              <Switch {...names} on={s.modCommands} disabled={!online} onChange={(modCommands) => void save((x) => ({ ...x, modCommands }))} />
            )}
          />
          <p className="small muted gvs-sub">
            <code>!giveaway open</code> runs the giveaway you ran last; <code>!giveaway open sticker</code> runs the one whose name starts with "sticker".{" "}
            <code>!giveaway draw</code> draws the next winner; the claim timer and Accept stay on the dashboard and the mod view.
          </p>
        </div>
      </section>
      <section className="sec" aria-labelledby="gvs-never">
        <h2 id="gvs-never">Who never enters</h2>
        <div className="card gvs-never-card">
          <div className="gvs-chips" aria-label="Always left out">
            <span className="chip">You</span>
            {state.facts.bot && <span className="chip">{state.facts.bot}, your bot account</span>}
            <span className="chip">Nightbot</span>
            <span className="chip">StreamElements</span>
            <span className="chip" title={GIVEAWAY_KNOWN_BOTS.join(", ")}>
              Known viewer-list bots
            </span>
            {s.neverEnter.map((login) => (
              <span key={login} className="chip gvs-own-chip">
                {login}
                <button
                  type="button"
                  className="gvs-chip-x"
                  aria-label={`Let ${login} enter again`}
                  disabled={!online}
                  onClick={() => void save((x) => ({ ...x, neverEnter: x.neverEnter.filter((l) => l !== login) }))}
                >
                  <Icon name="x" size="sm" />
                </button>
              </span>
            ))}
          </div>
          <p className="small muted gvs-never-p">Always left out, in every giveaway and in Pick someone in chat now.</p>
          <form
            className="row wrap gvs-add"
            onSubmit={(e) => {
              e.preventDefault();
              void add();
            }}
          >
            <input
              className="input"
              placeholder="Add a Twitch name"
              aria-label="Add a Twitch name that never enters"
              autoComplete="off"
              spellCheck={false}
              maxLength={26}
              value={adding}
              aria-invalid={addProblem ? "true" : undefined}
              onChange={(e) => {
                setAdding(e.currentTarget.value);
                setAddProblem(null);
              }}
            />
            <Button label="Add" size="sm" type="submit" disabled={!online || adding.trim() === ""} />
            {addProblem && (
              <span className="small error" role="alert">
                {addProblem}
              </span>
            )}
          </form>
        </div>
      </section>
      <section className="sec" aria-labelledby="gvs-shared">
        <h2 id="gvs-shared">Shared chat</h2>
        <div className="card setting-list">
          <SettingRow
            toggles
            title="Let viewers from the other channels enter"
            text="While you share chat with other channels. Off: only your own channel's viewers can enter."
            control={(names) => <Switch {...names} on={s.sharedChat} disabled={!online} onChange={(sharedChat) => void save((x) => ({ ...x, sharedChat }))} />}
          />
        </div>
      </section>
      <section className="sec" aria-labelledby="gvs-try">
        <h2 id="gvs-try">Try it</h2>
        <div className="card setting-list">
          <SettingRow
            title="A giveaway with pretend entrants"
            text={
              <>{`Runs ${first ? first.name : "one"} on your dashboard and overlay with made-up names. Nothing is said in chat, no Coins move and Twitch is not asked.`}</>
            }
            control={<Button label="Try it" size="sm" busy={trying} disabled={tryWhy !== null} title={tryWhy ?? undefined} onClick={() => void tryIt()} />}
          />
        </div>
      </section>
    </PageColumns>
  );
}
