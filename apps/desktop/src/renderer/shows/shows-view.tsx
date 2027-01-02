/**
 * Running order in the Studio (mock-ups S-37, S-38): your shows, the parts of one, going live and
 * ending with it, and its hotkeys. One part is show-part.tsx; #running-order/check is the check's own
 * page (S-39).
 *
 * Every change saves by itself through the show's keeper (shows-keeper.ts). The keepers live here, so
 * what is being written stays while you go between a show and its parts, and is sent before this page
 * is left.
 */
import { useEffect, useLayoutEffect, useReducer, useRef, useState, type ReactElement } from "react";
import { parseDashboardLayouts, SHOW_LIMITS, SHOW_TEMPLATES, type RulesCatalogue, type ShowEntry, type ShowPart, type ShowsState } from "@showsteward/protocol";
import { Button, Crumbs, EmptyState, Icon, PageHeader, SettingRow, SkipPast, Switch, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { MenuButton, type MenuItem } from "../commands/commands-ui.js";
import type { CommandsData } from "../commands/commands-view.js";
import { addPanel, panelOf, shownLayout, withShown } from "../dashboard/layout-model.js";
import { HotkeySettings, useHotkeys } from "../hotkeys/hotkey-parts.js";
import { PreshowScreen } from "../preshow/preshow-card.js";
import { checkSummary } from "../preshow/preshow-format.js";
import { rulesCatalogue, useRuleNames, type RuleNames } from "../rules/rule-names.js";
import { useLeaveGuard } from "../shell/leave-guard.js";
import { createPlaces, placeBack } from "../shell/put-back.js";
import { isTextBox, useKeepersLeft } from "../shell/typing.js";
import { studioCrumbs } from "../studio/studio-routes.js";
import { NameBox, SaveLine, UNDO_MS } from "./show-fields.js";
import { PartScreen } from "./show-part.js";
import { useRows } from "./show-rows.js";
import { addPart, copyPart, movePart, newPart, setShow } from "./show-things.js";
import { CHECK_ROUTE, partChips, partLength, partRoute, readShowsRoute, showLine, showRoute, SHOWS_ROUTE } from "./shows-format.js";
import { createShowKeeper, createShowPlaces, type ShowKeeper } from "./shows-keeper.js";
import { useAskShows } from "./use-shows.js";

const go = (route: string): void => void (window.location.hash = route);
/** The side column's first heading, where "Skip past the parts" lands. */
const SIDE_FIRST = "sw-check";

export function ShowsScreen({ hash, connection, commands }: { hash: string; connection: ConnectionState | null; commands: CommandsData }): ReactElement | null {
  const bridge = useBridge();
  const toaster = useToaster();
  const online = connection === "connected";
  const state = useTopic("shows.state");
  const [catalogue, setCatalogue] = useState<RulesCatalogue | null>(null);
  useEffect(() => {
    if (online) void rulesCatalogue(bridge).then(setCatalogue, () => undefined);
  }, [bridge, online]);
  const names = useRuleNames(catalogue, commands.catalogue(), undefined, online);

  // ---------- a keeper for each show ----------
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const keepers = useRef(new Map<string, ShowKeeper>());
  const keeperOf = (entry: ShowEntry): ShowKeeper => {
    const { id } = entry.show;
    let keeper = keepers.current.get(id);
    if (!keeper) {
      keeper = createShowKeeper(entry, {
        send: (rev, show) => bridge.request("shows.save", { rev, show }),
        changed: redraw,
        typing: () => isTextBox(document.activeElement),
        places: partPlaces,
      });
      keepers.current.set(id, keeper);
    }
    return keeper;
  };
  useLayoutEffect(() => {
    if (!state) return;
    for (const entry of state.shows) keepers.current.get(entry.show.id)?.follow(entry);
    for (const [id, keeper] of keepers.current)
      if (!state.shows.some((e) => e.show.id === id)) {
        keepers.current.delete(id);
        keeper.stop();
      }
  }, [state]);
  useEffect(() => {
    for (const keeper of keepers.current.values()) keeper.connected(online);
  }, [online, state]);
  useKeepersLeft(keepers);
  useEffect(() => {
    const all = keepers.current;
    // The page goes: what was typed a moment ago is sent, not dropped.
    return () => {
      for (const keeper of all.values()) {
        keeper.stop();
        if (keeper.dirty()) void keeper.settle();
      }
    };
  }, []);

  /** Number boxes that hold something that isn't a number, and what each says. */
  const unreadable = useRef(new Map<string, string>());
  const setUnreadable = useRef((box: string, text: string | null): void => {
    if (text === null) unreadable.current.delete(box);
    else unreadable.current.set(box, text);
  }).current;
  useLeaveGuard({
    name: () => [...keepers.current.values()].find((k) => k.dirty())?.now().name ?? "your running order",
    dirty: () => unreadable.current.size > 0 || [...keepers.current.values()].some((k) => k.dirty()),
    save: async () => {
      for (const keeper of keepers.current.values()) {
        const saved = await keeper.settle();
        if (saved !== true) return saved;
      }
      return [...unreadable.current.values()][0] ?? true;
    },
    discard: () => keepers.current.forEach((keeper) => keeper.discard()),
    quiet: true,
    within: (route) => route === SHOWS_ROUTE || route.startsWith(`${SHOWS_ROUTE}/`),
  });

  if (hash === CHECK_ROUTE) return <PreshowScreen connection={connection} />;

  const wanted = readShowsRoute(hash);
  if (!state)
    return (
      <section aria-labelledby="shows-title">
        {wanted.part && <Crumbs trail={studioCrumbs("running-order", { label: "One part" })} />}
        <Head />
        <p className="muted">{online ? "Loading…" : "Your running order shows here once ShowSteward's background service is running."}</p>
      </section>
    );
  const entry = state.shows.find((e) => e.show.id === wanted.show) ?? state.shows.find((e) => e.show.id === state.picked) ?? state.shows[0] ?? null;
  const keeper = entry && keeperOf(entry);
  const asked = entry?.show.id === wanted.show ? keeper?.now().parts.find((p) => p.id === wanted.part) : undefined;
  if (entry && keeper && asked)
    return (
      <PartScreen
        key={asked.id}
        keeper={keeper}
        part={asked}
        missing={entry.missingScenes.filter((m) => m.part === asked.id).map((m) => m.scene)}
        online={online}
        names={names}
        installed={catalogue}
        animations={commands.catalogue()}
        setUnreadable={setUnreadable}
      />
    );
  return (
    <section className="sw-page sw-order" aria-labelledby="shows-title">
      <Head />
      {entry && keeper ? (
        <ShowPage
          state={state}
          entry={entry}
          keeper={keeper}
          keeperOf={keeperOf}
          online={online}
          names={names}
          onRemoved={(title, undo) => toaster.show({ kind: "done", title, lifetimeMs: UNDO_MS, action: { label: "Undo", run: undo } })}
        />
      ) : (
        <>
          <FirstShow online={online} />
          <CheckCard />
        </>
      )}
    </section>
  );
}

/** S-37's head: the crumbs, as on its own parts and the check (UX-067); the check is a card in the side column now. */
function Head(): ReactElement {
  return (
    <PageHeader
      crumbs={studioCrumbs("running-order")}
      title="Running order"
      headingId="shows-title"
      lead="Plan your stream as parts. Next on the dashboard moves from one to the next and does everything in it."
    />
  );
}

const templateText = (parts: readonly string[]): string => parts.join(", ") || "Add your own parts";

/** The first time: nothing made yet. */
function FirstShow({ online }: { online: boolean }): ReactElement {
  const ask = useAskShows();
  const [busy, setBusy] = useState(false);
  return (
    <div className="card col sw-first">
      <h2>Make your first running order</h2>
      <p className="muted small">Start from one of these and change what you like. ShowSteward looks for scenes in your OBS with matching names.</p>
      <div className="grid g2">
        {SHOW_TEMPLATES.map((template) => (
          <button
            key={template.id}
            type="button"
            className="card pick"
            disabled={!online || busy}
            onClick={() => {
              setBusy(true);
              void ask("shows.create", { template: template.id }, "Nothing was made")
                .then((result) => result?.id && go(showRoute(result.id)))
                .finally(() => setBusy(false));
            }}
          >
            <b>{template.name}</b>
            <span className="small muted">{templateText(template.parts)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** For Undo of a whole show. Outside the page, as the toast with Undo stays when the page is left. */
const places = createPlaces();
/** The same for the shows' parts, and what those do. */
const partPlaces = createShowPlaces();

function ShowPage({
  state,
  entry,
  keeper,
  keeperOf,
  online,
  names,
  onRemoved,
}: {
  state: ShowsState;
  entry: ShowEntry;
  keeper: ShowKeeper;
  keeperOf: (entry: ShowEntry) => ShowKeeper;
  online: boolean;
  names: RuleNames;
  onRemoved: (title: string, undo: () => void) => void;
}): ReactElement {
  const bridge = useBridge();
  const ask = useAskShows();
  const hotkeys = useHotkeys();
  const show = keeper.now();
  const running = state.running?.show === show.id ? state.running : null;
  const at = running ? show.parts.findIndex((p) => p.id === running.part) : -1;
  const full = state.shows.length >= SHOW_LIMITS.shows;
  const hotkey = (action: string) => hotkeys?.rows.find((r) => (r.action as string) === action);
  const hotkeyLines = [
    { row: hotkey("shows.next"), name: "Next part", text: "Works while you're in your game or in OBS" },
    { row: hotkey("shows.back"), name: "Back to the part before" },
    { row: hotkey("shows.start-end"), name: "Start or end the show" },
  ].filter((line) => line.row !== undefined);

  const create = (params: Parameters<typeof bridge.request<"shows.create">>[1]): void =>
    void ask("shows.create", params, "The show wasn't made").then((result) => result?.id && go(showRoute(result.id)));
  const duplicate = async (from: ShowEntry): Promise<void> => {
    // The copy is the Core's: what was just typed goes to it first. One that can't be saved is said on the page already.
    const k = keeperOf(from);
    if (k.dirty()) await k.settle();
    create({ copyOf: from.show.id });
  };
  const remove = async (): Promise<void> => {
    const before = keeper.saved();
    const order = places.order(state.shows.map((e) => e.show.id));
    if (!(await ask("shows.remove", { id: show.id }, "The show wasn't deleted"))) return;
    go(SHOWS_ROUTE);
    onRemoved(`${before.name} deleted`, () => {
      void (async () => {
        // The shows there are now, not when it was deleted: others may have gone or come back since.
        const { shows } = await bridge.request("shows.get", {}).catch(() => state);
        const at = placeBack(
          shows.map((e) => e.show.id),
          before.id,
          order,
        );
        if (await ask("shows.restore", { show: before, at }, "The show didn't come back")) go(showRoute(before.id));
      })();
    });
  };
  const newShows = (): MenuItem[] => [
    ...[...SHOW_TEMPLATES]
      .reverse()
      .map((t): MenuItem => ({ label: t.name, icon: t.id === "empty" ? "plus" : "list", onSelect: () => create({ template: t.id }) })),
    {
      label: "A copy of one",
      icon: "copy",
      divider: true,
      submenu: () => state.shows.map((e) => ({ label: e.show.name, onSelect: () => void duplicate(e) })),
    },
  ];

  return (
    <>
      <nav className="sw-shows" aria-label="Your shows">
        {state.shows.map((e) => {
          const s = e.show.id === show.id ? show : (keeperOf(e).now() ?? e.show);
          const on = s.id === show.id;
          return (
            <a key={s.id} className={on ? "shw on" : "shw"} href={showRoute(s.id)} aria-current={on ? "page" : undefined}>
              <b className="shw-name">{s.name}</b>
              {on ? <Icon name="check" size="sm" /> : <i />}
              <span>{showLine(s)}</span>
            </a>
          );
        })}
        <MenuButton
          label="New show"
          heading="New show"
          align="left"
          trigger={
            <button type="button" className="shw new" disabled={!online || full} title={full ? `You can have ${SHOW_LIMITS.shows} shows` : undefined}>
              <b>
                <Icon name="plus" size="sm" /> New show
              </b>
              <i />
              <span>Empty, or a copy of one</span>
            </button>
          }
          items={newShows}
        />
      </nav>
      <div className="sw-cols">
        <div className="col sw-main">
          <NotOnDashboard online={online} />
          {running && (
            <div className="card col sw-running">
              <div className="row">
                <span className="dot live" aria-hidden="true" />
                <span className="grow">
                  <b>This show is running,</b> in part {at + 1}, {show.parts[at]?.name}.
                </span>
                <Button label="Show the dashboard" variant="ghost" size="sm" onClick={() => void bridge.windows.open("dashboard")} />
              </div>
              <p className="small muted">Changes count from the next part you move to. The part you are in can be changed, but not deleted.</p>
            </div>
          )}
          <div className="sect sw-show">
            <div className="row wrap">
              <NameBox
                key={show.id}
                label="Name of this show"
                className="sw-name"
                value={show.name}
                onChange={(name) => keeper.change(setShow({ name }), { key: "name", typing: true })}
              />
              <span className="spacer" />
              <Button label="Duplicate" icon="copy" variant="ghost" size="sm" disabled={!online || full} onClick={() => void duplicate(entry)} />
              <Button
                label="Delete"
                icon="trash"
                variant="ghost"
                size="sm"
                disabled={!online || running !== null}
                title={running ? "End the show first" : undefined}
                onClick={() => void remove()}
              />
            </div>
            <PartList
              keeper={keeper}
              parts={show.parts}
              show={show.id}
              missing={entry.missingScenes}
              runningPart={running?.part ?? null}
              names={names}
              onRemoved={onRemoved}
            />
            <SaveLine keeper={keeper} online={online} />
          </div>
        </div>
        {/* UX-067: how the show starts, ends and moves on, beside the parts and in view while they scroll. */}
        <div className="col sw-side">
          <CheckCard />
          <section className="card sw-card" aria-labelledby="sw-live">
            <h2 id="sw-live" className="panel-title">
              Going live
            </h2>
            <div className="setting-list">
              <SettingRow
                toggles
                title="Start show also goes live in OBS"
                text="After switching to the first part's scene. It asks you first, every time."
                control={(names) => <Switch {...names} on={show.goLive} onChange={(goLive) => keeper.change(setShow({ goLive }), { key: "goLive" })} />}
              />
              <SettingRow
                toggles
                title="Ending the show also ends the stream"
                text="It asks you first, every time."
                control={(names) => (
                  <Switch {...names} on={show.endStream} onChange={(endStream) => keeper.change(setShow({ endStream }), { key: "endStream" })} />
                )}
              />
            </div>
          </section>
          {hotkeyLines.length > 0 && (
            <section className="card sw-card" aria-labelledby="sw-hotkeys">
              <h2 id="sw-hotkeys" className="panel-title">
                Hotkeys
              </h2>
              <div className="setting-list">
                <HotkeySettings offline={!online} lines={hotkeyLines} />
              </div>
              <p className="small dim">The same three are deck buttons, and actions for commands and rules.</p>
            </section>
          )}
        </div>
      </div>
    </>
  );
}

/** The Pre-show check (S-39) as a card in the side column: what it looks at, and the way to change that. */
function CheckCard(): ReactElement {
  const preshow = useTopic("preshow.state");
  return (
    <section className="card col sw-card sw-check" aria-labelledby={SIDE_FIRST}>
      {/* "Skip past the parts" lands here. */}
      <h2 id={SIDE_FIRST} className="panel-title" tabIndex={-1}>
        Pre-show check
      </h2>
      <p className="small muted">{preshow ? checkSummary(preshow.settings) : "One press on the dashboard says you are ready, or what isn't."}</p>
      <a className="btn sm" href={CHECK_ROUTE}>
        <Icon name="check" size="sm" /> Change the check
      </a>
    </section>
  );
}

// ---------------------------------------------------------------- the parts of a show

function PartList({
  keeper,
  parts,
  show,
  missing,
  runningPart,
  names,
  onRemoved,
}: {
  keeper: ShowKeeper;
  parts: readonly ShowPart[];
  show: string;
  missing: ShowEntry["missingScenes"];
  runningPart: string | null;
  names: RuleNames;
  onRemoved: (title: string, undo: () => void) => void;
}): ReactElement {
  const ids = parts.map((p) => p.id);
  const rows = useRows(ids, (id, after) => keeper.change(movePart(id, after), { key: `place:${id}` }));
  const full = parts.length >= SHOW_LIMITS.parts;
  const fullWhy = `A show can have ${SHOW_LIMITS.parts} parts`;
  const kept = (id: string): ShowPart | undefined => keeper.saved().parts.find((p) => p.id === id);

  const remove = (part: ShowPart, at: number): void => {
    const next = parts[at + 1] ?? parts[at - 1];
    if (next) rows.focusRow(next.id, '[data-keep="more"]');
    const undo = keeper.removePart(part.id);
    if (undo) onRemoved(`${part.name} deleted`, undo);
  };
  const duplicate = (part: ShowPart): void => {
    const from = kept(part.id);
    if (!from) return;
    const copy = copyPart(from, parts);
    keeper.change(addPart(copy, part.id));
    rows.focusRow(copy.id, '[data-keep="more"]');
  };
  const add = (): void => {
    const part = newPart(parts);
    keeper.change(addPart(part, ids.at(-1) ?? null));
    go(partRoute(show, part.id));
  };
  const menu = (part: ShowPart, at: number): MenuItem[] => [
    {
      label: "Move up",
      icon: "up",
      later: at === 0 ? "It is the first" : undefined,
      onSelect: () => {
        rows.moveTo(part.id, at - 1);
        rows.focusRow(part.id, '[data-keep="more"]');
      },
    },
    {
      label: "Move down",
      icon: "down",
      later: at === parts.length - 1 ? "It is the last" : undefined,
      onSelect: () => {
        rows.moveTo(part.id, at + 1);
        rows.focusRow(part.id, '[data-keep="more"]');
      },
    },
    { label: "Duplicate", icon: "copy", later: full ? fullWhy : undefined, onSelect: () => duplicate(part) },
    {
      label: "Delete",
      icon: "trash",
      danger: part.id !== runningPart,
      divider: true,
      later: part.id === runningPart ? "You are in it now" : undefined,
      onSelect: () => remove(part, at),
    },
  ];

  return (
    <>
      {parts.length > 3 && <SkipPast to={SIDE_FIRST} label="Skip past the parts" />}
      {parts.length === 0 ? (
        <div className="panel">
          <EmptyState icon="list" title="No parts yet" text="Add the first, such as Starting soon." />
        </div>
      ) : (
        <ol className="panel sw-parts" aria-label="Parts, in order" ref={rows.list}>
          {parts.map((part, at) => {
            const gone = missing.filter((m) => m.part === part.id).map((m) => m.scene);
            const length = partLength(part, at === parts.length - 1);
            return (
              <li key={part.id} className="prt" data-now={part.id === runningPart ? "true" : undefined} {...rows.row(part.id, at)}>
                <button {...rows.grip(part.id, at, part.name)}>
                  <Icon name="grip" size="sm" />
                </button>
                <span className="n num" aria-hidden="true">
                  {at + 1}
                </span>
                <div className="sw-part">
                  <b>{part.name}</b>
                  <div className="chips">
                    {partChips(part, names.labels, gone).map((chip) => (
                      <span key={chip.key} className={chip.warn ? "chip warn" : "chip"} title={chip.text}>
                        <Icon name={chip.icon} size="sm" /> <span className="truncate">{chip.text}</span>
                      </span>
                    ))}
                    {part.things.length === 0 && <span className="small dim">Does nothing yet</span>}
                  </div>
                </div>
                <div className="len">
                  {length.text}
                  <small>{length.then}</small>
                </div>
                <div className="row sw-do">
                  <a
                    className="btn sm"
                    href={partRoute(show, part.id)}
                    aria-label={gone.length > 0 ? `Choose a scene for ${part.name}` : `Open ${part.name}`}
                    data-keep="open"
                  >
                    {gone.length > 0 ? "Choose a scene" : "Open"}
                  </a>
                  <MenuButton
                    label={`More for ${part.name}`}
                    floating
                    trigger={
                      <button
                        type="button"
                        className="btn ghost icon sm"
                        aria-label={`More for ${part.name}`}
                        title="Move, duplicate or delete"
                        data-keep="more"
                      >
                        <Icon name="more" size="sm" />
                      </button>
                    }
                    items={() => menu(part, at)}
                  />
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <span className="sr-only" role="status">
        {rows.said}
      </span>
      <div className="row wrap">
        <Button label="Add a part" icon="plus" disabled={full} title={full ? fullWhy : undefined} onClick={add} />
        <span className="small dim">{parts.length > 1 ? "Drag to change the order. " : ""}Changes save by themselves.</span>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- its panel on the dashboard

const LAYOUT_AREA = "dashboard-layout";

/** The panel isn't on the dashboard's layout in use: one button puts it there. */
function NotOnDashboard({ online }: { online: boolean }): ReactElement | null {
  const bridge = useBridge();
  const toaster = useToaster();
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    let live = true;
    const read = (value: unknown): void => {
      try {
        if (live) setMissing(panelOf(shownLayout(parseDashboardLayouts(value)), "running-order") === null);
      } catch {
        // Not a layout this copy understands: nothing is said about it.
      }
    };
    const stop = bridge.subscribe("settings.changed", ({ area, value }) => {
      if (area === LAYOUT_AREA) read(value);
    });
    if (online)
      void bridge.request("settings.get", { area: LAYOUT_AREA }).then(
        ({ value }) => read(value),
        () => undefined,
      );
    return () => {
      live = false;
      stop();
    };
  }, [bridge, online]);
  if (!missing) return null;
  const put = async (): Promise<void> => {
    try {
      const layouts = parseDashboardLayouts((await bridge.request("settings.get", { area: LAYOUT_AREA })).value);
      await bridge.request("settings.set", { area: LAYOUT_AREA, value: withShown(layouts, addPanel(shownLayout(layouts), "running-order")) });
      setMissing(false);
      toaster.show({
        kind: "done",
        title: "The running order is on your dashboard",
        action: { label: "Show the dashboard", run: () => void bridge.windows.open("dashboard") },
      });
    } catch (err) {
      toaster.show({ kind: "problem", title: "It wasn't put on your dashboard", text: failureText(err, "change") });
    }
  };
  return (
    <div className="card sw-missing">
      <Icon name="info" size="sm" />
      <span className="grow">
        <b>The running order isn't on your dashboard.</b> Start show, Next and Back are on its panel.
      </span>
      <Button label="Put it on the dashboard" size="sm" disabled={!online} onClick={() => void put()} />
    </div>
  );
}
