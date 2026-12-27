/**
 * Animation Studio's library (mock-up S-A01): the built-in animations in their four groups and the
 * streamer's own ("Mine"), with search, filters, real thumbnails and a preview drawer that plays
 * each one in the same player OBS uses. All data comes from `animations.list` and `animations.get`;
 * "Duplicate and edit" makes a real copy in Mine (`animations.duplicate`) and opens it in the editor
 * (S-A05, #animations/<id>); "Edit" opens one of the streamer's own.
 *
 * "New animation" and the Mine tab's template card open S-A02 (#animations/new); "Assets" opens
 * S-A03 (#animations/assets).
 *
 * "Import" opens S-A14 (package-import.tsx) and each of the streamer's own animations' "Export"
 * opens S-A13 (package-export.tsx).
 *
 * "Use" on a card and "Use for…" in the drawer open S-A11 (editor/triggers), and "Use whole set" makes
 * every alert play the set's animation for it, after saying what it replaces.
 *
 * The streamer's own animations have a "..." menu, on their cards and in the drawer: Rename and
 * Delete (own-actions.tsx). The Themed alert sets tab has "New alert set" (S-A15), "Copy to Mine"
 * on each built-in set (every animation in it copied as one set of the streamer's own, which then
 * opens, S-A16) and "Your sets" under the built-in ones, which work like them.
 *
 * Mine is grouped (UX-025, mock-up docs/v2/audit/mockups/animation-library-mine.html): the
 * streamer's own animations that are in none of their sets first, in small cards, then one folded
 * row per set of their own (its colours, name, alerts and look, Open set, Use whole set and its
 * "..." menu), which opens in place to the set's animations, each titled by its alert. Pink is
 * kept for the page's one main action, New animation.
 *
 * The preview drawer opens beside the cards, which reflow; in a narrow window it takes the lower
 * half, under them (UX-140). The header stays whole either way.
 *
 * The library opens on the tab it was last on; after "Duplicate and edit", on Mine.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode } from "react";
import { MARQUEE_THEME_COLOURS, type AnimationEntry, type AnimationGroup, type AnimationSet, type AnimationsList } from "@showsteward/protocol";
import { Banner, Button, Chip, Drawer, EmptyState, Icon, nextIndex, Segmented, useToaster } from "@showsteward/ui";
import type { ConnectionState, ShowStewardBridge } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import {
  firstTab,
  isFiltered,
  LIBRARY_TABS,
  matches,
  NO_FILTER,
  seconds,
  SET_ALERTS,
  SET_LOOK,
  setTryOptions,
  tryOptions,
  usedByLine,
  type LibraryFilter,
  type SoundFilter,
} from "./animations-format.js";
import { fetchDocument, LibraryThumb, PreviewPlayer, useDocument, useSeen } from "./library-stage.js";
import { openUse } from "./editor/triggers/index.js";
import { useWholeSet } from "./editor/triggers/use-whole-set.js";
import { MoreMenu, useOwnAnimationActions } from "./own-actions.js";
import { exportRoute } from "./package-format.js";
import { openLibraryOn, rememberLibraryTab, setOpenedPackage, takeLibraryTab } from "./package-state.js";
import { useSetActions } from "./set-actions.js";
import { alertsUsing, lookStyle, lookWords, memberTitle, membersOf, mineGroups, NEW_SET_ROUTE, setRoute, type MineSet } from "./sets-format.js";

type LibraryLoad = { kind: "loading" } | { kind: "error" } | { kind: "ready"; list: AnimationsList };

export interface AnimationsData {
  state: LibraryLoad;
  load: () => Promise<void>;
}

/**
 * The library as last loaded; loads again when the Core comes back, and whenever your own
 * animations or sets change anywhere (this window, another one, an AI assistant, an import).
 */
export function useAnimationsData(bridge: ShowStewardBridge, connection: ConnectionState | null): AnimationsData {
  const [state, setState] = useState<LibraryLoad>({ kind: "loading" });
  const store = useRef({ list: null as AnimationsList | null, loading: null as Promise<void> | null, again: false });
  const load = useCallback((): Promise<void> => {
    const s = store.current;
    if (s.loading) {
      s.again = true;
      return s.loading;
    }
    s.loading = (async () => {
      do {
        s.again = false;
        try {
          s.list = await bridge.request("animations.list", {});
          setState({ kind: "ready", list: s.list });
        } catch {
          setState(s.list ? { kind: "ready", list: s.list } : { kind: "error" });
        }
      } while (s.again);
    })().finally(() => {
      s.loading = null;
    });
    return s.loading;
  }, [bridge]);
  useEffect(() => {
    if (connection === "connected") void load();
  }, [connection, load]);
  useEffect(() => bridge.subscribe("animations.changed", () => void load()), [bridge, load]);
  return { state, load };
}

/** What the drawer shows: one animation, or a themed set (one of its animations at a time). */
export type Shown = { kind: "one"; entry: AnimationEntry } | { kind: "set"; set: string; entry: AnimationEntry };

/** The thumbnail colouring for an animation (S-A01 `.th-mq` for the Marquee set and copies of it). */
const lookOf = (entry: AnimationEntry | undefined): string | undefined =>
  entry?.set === "marquee" || entry?.basedOn?.startsWith("marquee-") ? "th-mq" : undefined;
const groupLabel = (group: AnimationGroup): string => LIBRARY_TABS.find((t) => t.group === group)?.label ?? "";

export interface AnimationsViewProps {
  library: AnimationsData;
  connection: ConnectionState | null;
}

export function AnimationsView({ library, connection }: AnimationsViewProps): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [tab, setTab] = useState<AnimationGroup | null>(takeLibraryTab);
  const [importing, setImporting] = useState(false);
  const [filter, setFilter] = useState<LibraryFilter>(NO_FILTER);
  const [shown, setShown] = useState<Shown | null>(null);
  const [copying, setCopying] = useState(false);
  const tabsBase = useId();
  useEffect(() => {
    if (tab) rememberLibraryTab(tab);
  }, [tab]);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const content = useRef<HTMLDivElement>(null);

  const list = library.state.kind === "ready" ? library.state.list : null;
  const entries = useMemo(() => list?.animations ?? [], [list]);
  const ownSets = useMemo(() => list?.ownSets ?? [], [list]);
  const own = useOwnAnimationActions(ownSets, library.load);
  const setActions = useSetActions(entries, library.load);
  const [applySet, applyDialog] = useWholeSet(library.load);
  const current: AnimationGroup = tab ?? (list ? firstTab(entries) : "celebrations");
  const mineCount = entries.filter((e) => e.group === "mine").length;
  // Mine's set rows: folded until opened; while a search or filter is on, each set with a match shows opened.
  const filtered = isFiltered(filter);
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => {
    if (!filtered) setFolded(new Set());
  }, [filtered]);
  const toggleSet = (id: string): void => {
    const flip = (was: ReadonlySet<string>): ReadonlySet<string> => {
      const next = new Set(was);
      if (!next.delete(id)) next.add(id);
      return next;
    };
    if (filtered) setFolded(flip);
    else setOpened(flip);
  };

  // The drawer follows the list: a fresh entry once it reloads, closed if the animation has gone.
  useEffect(() => {
    if (!shown) return;
    const fresh = entries.find((e) => e.id === shown.entry.id);
    if (!fresh) setShown(null);
    else if (fresh !== shown.entry) setShown({ ...shown, entry: fresh });
  }, [entries, shown]);

  const duplicate = async (entry: AnimationEntry): Promise<void> => {
    if (copying) return;
    setCopying(true);
    try {
      const source = entry.builtIn ? await fetchDocument(bridge, entry) : undefined;
      if (entry.builtIn && !source) throw new Error("This animation cannot be copied in this copy of ShowSteward.");
      const copy = await bridge.request("animations.duplicate", source ? { id: entry.id, source } : { id: entry.id });
      await library.load();
      setShown(null);
      setTab("mine");
      // Done in the editor comes back to Mine, where the copy is.
      openLibraryOn("mine");
      toaster.show({ kind: "done", title: `Copied to Mine as "${copy.name}"` });
      location.hash = `#animations/${encodeURIComponent(copy.id)}`;
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not copied", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setCopying(false);
    }
  };

  /** S-A01 "Copy to Mine": every animation of a built-in set, copied as one set of your own, which then opens (S-A16). */
  const copySet = async (set: string): Promise<void> => {
    if (copying || !list) return;
    setCopying(true);
    try {
      const members = list.animations.filter((e) => e.builtIn && e.set === set);
      const sources = await Promise.all(members.map((m) => fetchDocument(bridge, m)));
      if (members.length === 0 || sources.some((d) => !d)) throw new Error("This set cannot be copied in this copy of ShowSteward.");
      const made = await bridge.request("animationSets.copyBuiltIn", { set, sources });
      await library.load();
      toaster.show({ kind: "done", title: `Copied to Mine as "${made.name}"` });
      location.hash = setRoute(made.id);
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not copied", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setCopying(false);
    }
  };

  /** S-A14: the window process's open dialog and the Core's check, then the Import screen. */
  const importFile = async (): Promise<void> => {
    if (importing) return;
    setImporting(true);
    try {
      const opened = await bridge.packages.open();
      if (!opened) return;
      setOpenedPackage(opened);
      location.hash = "#animations/import";
    } catch (err) {
      toaster.show({ kind: "problem", title: "The file could not be opened", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setImporting(false);
    }
  };

  const onTabKey = (event: KeyboardEvent<HTMLElement>): void => {
    const at = tabRefs.current.findIndex((el) => el === document.activeElement);
    if (at < 0) return;
    const index = nextIndex(
      at,
      event.key,
      LIBRARY_TABS.map(() => true),
    );
    if (index === null) return;
    event.preventDefault();
    tabRefs.current[index]?.focus();
    setTab(LIBRARY_TABS[index]!.group);
  };

  const soundOptions: { label: string; value: SoundFilter }[] = [
    { label: "All", value: "all" },
    { label: "With sound", value: "sound" },
    { label: "Silent", value: "silent" },
  ];
  const toggle = (key: "fullScreen" | "corner" | "under5" | "hasName" | "inUse"): void => setFilter((f) => ({ ...f, [key]: !f[key] }));

  let panel: ReactElement;
  if (!list) {
    panel =
      library.state.kind === "error" ? (
        <Banner tone="bad" title="The animations could not be loaded" text="ShowSteward will try again when it is connected." icon="alert" />
      ) : (
        <p className="muted">{connection === "connected" ? "Loading the animations…" : "Waiting for ShowSteward…"}</p>
      );
  } else if (current === "alert-sets") {
    panel = (
      <SetsPanel
        list={list}
        onPreview={(set, entry) => setShown({ kind: "set", set, entry })}
        reload={library.load}
        copying={copying}
        onCopy={(set) => void copySet(set)}
      />
    );
  } else if (current === "mine" && (mineCount > 0 || ownSets.length > 0)) {
    const groups = mineGroups(list, filter);
    const sets = filtered ? groups.sets.filter((g) => g.shown.length > 0) : groups.sets;
    const card = (entry: AnimationEntry, title?: string): ReactElement => (
      <AnimationCard
        key={entry.id}
        entry={entry}
        {...(title !== undefined ? { title } : {})}
        onPreview={() => setShown({ kind: "one", entry })}
        onDuplicate={() => void duplicate(entry)}
        menu={own.menu(entry)}
      />
    );
    panel =
      filtered && groups.standalone.length === 0 && sets.length === 0 ? (
        <EmptyState
          icon="search"
          title="No animations match"
          text="Try fewer filters, or other words."
          action={<Button label="Clear the filters" onClick={() => setFilter(NO_FILTER)} />}
        />
      ) : (
        <div className="col lib-mine">
          {(groups.standalone.length > 0 || !filtered) && (
            <section className="col lib-mine-part" aria-labelledby={`${tabsBase}-own`}>
              <h2 className="sec-title lib-group-h" id={`${tabsBase}-own`}>
                Your animations <span className="dim num">{groups.standalone.length}</span>
              </h2>
              <div className="grid lib-grid lib-grid-own">
                {groups.standalone.map((entry) => card(entry))}
                {!filtered && (
                  <a className="card acard pick lib-new" href="#animations/new">
                    <Icon name="plus" size="lg" />
                    <b>New animation</b>
                    <span className="small">Start from a template</span>
                  </a>
                )}
              </div>
            </section>
          )}
          {sets.length > 0 && (
            <section className="col lib-mine-part" aria-labelledby={`${tabsBase}-sets`}>
              <div className="row lib-group-row">
                <h2 className="sec-title lib-group-h" id={`${tabsBase}-sets`}>
                  Your alert sets <span className="dim num">{sets.length}</span>
                </h2>
                <span className="spacer" />
                <a className="btn ghost sm" href={NEW_SET_ROUTE}>
                  <Icon name="plus" size="sm" /> New alert set
                </a>
              </div>
              <div className="col lib-own-sets">
                {sets.map((group) => (
                  <OwnSetGroup
                    key={group.set.id}
                    group={group}
                    open={filtered ? !folded.has(group.set.id) : opened.has(group.set.id)}
                    onToggle={() => toggleSet(group.set.id)}
                    onUse={() => void applySet(group.set.id, group.set.name, group.members)}
                    menu={<MoreMenu label={`More for ${group.set.name}`} items={setActions.items(group.set)} />}
                    card={card}
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      );
  } else {
    const inGroup = entries.filter((e) => e.group === current);
    const visible = inGroup.filter((e) => matches(e, filter));
    panel =
      inGroup.length === 0 ? (
        current === "mine" ? (
          <EmptyState
            icon="film"
            title="Nothing of your own yet"
            text={`Use "Duplicate and edit" on any animation to make your own copy, or start a new one from a template.`}
            action={
              <a className="btn" href="#animations/new">
                <Icon name="plus" size="sm" /> New animation
              </a>
            }
          />
        ) : (
          <EmptyState
            icon="film"
            title={`No ${groupLabel(current).toLowerCase()} yet`}
            text={`Ready-made ${groupLabel(current).toLowerCase()} come in a later version.`}
          />
        )
      ) : visible.length === 0 && isFiltered(filter) ? (
        <EmptyState
          icon="search"
          title="No animations match"
          text="Try fewer filters, or other words."
          action={<Button label="Clear the filters" onClick={() => setFilter(NO_FILTER)} />}
        />
      ) : (
        <div className="grid g4 lib-grid">
          {visible.map((entry) => (
            <AnimationCard
              key={entry.id}
              entry={entry}
              onPreview={() => setShown({ kind: "one", entry })}
              onDuplicate={() => void duplicate(entry)}
              menu={own.menu(entry)}
            />
          ))}
          {current === "mine" && (
            <a className="card acard pick lib-new" href="#animations/new">
              <Icon name="plus" size="lg" />
              <b>New animation</b>
              <span className="small">Start from a template</span>
            </a>
          )}
        </div>
      );
  }

  const tabIndex = LIBRARY_TABS.findIndex((t) => t.group === current);
  return (
    <div className="as lib-page">
      <header className="as-bar">
        {/* The page's one title (UX-032, SYS-12): the crumbs say it in sight. */}
        <h1 className="sr-only" tabIndex={-1}>
          Animations
        </h1>
        <div className="crumbs">
          Studio / Look / <b>Animations</b>
        </div>
        <span className="spacer" />
        <div className="search lib-search">
          <Icon name="search" size="sm" />
          <input
            className="input"
            type="search"
            placeholder="Search animations"
            aria-label="Search animations"
            value={filter.search}
            onChange={(e) => setFilter((f) => ({ ...f, search: e.target.value }))}
          />
        </div>
        <button type="button" className="btn" aria-busy={importing ? "true" : undefined} onClick={() => void importFile()}>
          <Icon name="download" size="sm" /> Import
        </button>
        <a className="btn primary" href="#animations/new">
          <Icon name="plus" size="sm" /> New animation
        </a>
      </header>
      <div className="tabs">
        <div className="lib-tablist" role="tablist" aria-label="Animation groups" onKeyDown={onTabKey}>
          {LIBRARY_TABS.map((t, i) => (
            <button
              key={t.group}
              ref={(el) => {
                tabRefs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`${tabsBase}-tab-${i}`}
              aria-controls={`${tabsBase}-panel`}
              aria-selected={i === tabIndex ? "true" : "false"}
              className={i === tabIndex ? "on" : undefined}
              tabIndex={i === tabIndex ? 0 : -1}
              onClick={() => setTab(t.group)}
            >
              {t.label}
              {t.group === "mine" && list && <span className="dim num"> {mineCount}</span>}
            </button>
          ))}
        </div>
        <span className="spacer" />
        <a className="btn ghost sm lib-assets" href="#animations/assets">
          <Icon name="folder" size="sm" /> Assets
        </a>
      </div>
      {/* The preview drawer sits beside the cards, or under them in a narrow window (UX-140), so the header stays whole. */}
      <div className={shown ? "lib-body has-drawer" : "lib-body"}>
        <div
          className="content lib-content"
          ref={content}
          id={`${tabsBase}-panel`}
          role="tabpanel"
          aria-labelledby={`${tabsBase}-tab-${tabIndex}`}
          tabIndex={-1}
        >
          <div className="row wrap lib-filters">
            <Segmented
              label="Sound"
              options={soundOptions.map((o) => ({ label: o.label }))}
              value={soundOptions.findIndex((o) => o.value === filter.sound)}
              onChange={(i) => setFilter((f) => ({ ...f, sound: soundOptions[i]!.value }))}
            />
            <FilterChip label="Full screen" on={filter.fullScreen} onToggle={() => toggle("fullScreen")} />
            <FilterChip label="Corner" on={filter.corner} onToggle={() => toggle("corner")} />
            <FilterChip label="Under 5 s" on={filter.under5} onToggle={() => toggle("under5")} />
            <FilterChip label="Has a name in it" on={filter.hasName} onToggle={() => toggle("hasName")} />
            <FilterChip label="In use" on={filter.inUse} onToggle={() => toggle("inUse")} />
          </div>
          {panel}
        </div>
        {shown && (
          <PreviewDrawer
            shown={shown}
            list={list}
            copying={copying}
            onChoose={(entry) => setShown({ ...shown, entry })}
            onDuplicate={(entry) => void duplicate(entry)}
            onClose={() => setShown(null)}
            fallbackFocus={() => content.current}
            menu={shown.kind === "one" ? own.menu(shown.entry) : null}
          />
        )}
      </div>
      {own.dialogs}
      {setActions.dialogs}
      {applyDialog}
    </div>
  );
}

function FilterChip({ label, on, onToggle }: { label: string; on: boolean; onToggle: () => void }): ReactElement {
  return (
    <button type="button" className={on ? "chip lib-filter accent" : "chip lib-filter"} aria-pressed={on ? "true" : "false"} onClick={onToggle}>
      {on && <Icon name="check" size="sm" />}
      {label}
    </button>
  );
}

/**
 * One animation's card. `title` is what it is called on the card when that is not its name: in a
 * set on Mine, the alert it plays for (UX-025). Its buttons name it in full for a screen reader.
 */
function AnimationCard({
  entry,
  title,
  onPreview,
  onDuplicate,
  menu,
}: {
  entry: AnimationEntry;
  title?: string;
  onPreview: () => void;
  onDuplicate: () => void;
  menu: ReactElement | null;
}): ReactElement {
  const [active, setActive] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  const doc = useDocument(useSeen(card) ? entry : null);
  const used = usedByLine(entry, Date.now());
  // A card in a set (titled by its alert) says its own name under the alert's, as S-A16 does, and its buttons name it.
  const inSet = title !== undefined;
  const named = inSet && title !== entry.name;
  return (
    <div ref={card} className="card acard" data-animation={entry.id} onPointerEnter={() => setActive(true)} onPointerLeave={() => setActive(false)}>
      <LibraryThumb doc={doc} active={active} look={lookOf(entry)} length={seconds(entry.durationMs)} label={`${entry.name}, ${seconds(entry.durationMs)}`} />
      <b className="lib-name" title={entry.name}>
        {title ?? entry.name}
      </b>
      {named && (
        <span className="small muted truncate" title={entry.name}>
          {entry.name}
        </span>
      )}
      <span className={used.inUse ? "small muted" : "small dim"}>{used.text}</span>
      <div className="row">
        <button type="button" className="btn sm" onClick={onPreview} {...(inSet ? { "aria-label": `Preview ${entry.name}` } : {})}>
          Preview
        </button>
        {entry.builtIn ? (
          <>
            <button type="button" className="btn sm primary" onClick={() => openUse(entry.id)}>
              Use
            </button>
            <button type="button" className="btn sm ghost" onClick={onDuplicate}>
              Duplicate and edit
            </button>
          </>
        ) : entry.madeBy ? (
          // S-A01: one shared by someone else ("shared by Rookwood") is ready to use as it is, so Use comes first.
          // On Mine no card is pink: the pink is the page's one main action, New animation (UX-025).
          <>
            <button type="button" className="btn sm" onClick={() => openUse(entry.id)}>
              Use
            </button>
            <a className="btn sm ghost" href={`#animations/${encodeURIComponent(entry.id)}`}>
              Edit
            </a>
          </>
        ) : (
          <>
            <a className="btn sm" href={`#animations/${encodeURIComponent(entry.id)}`} {...(inSet ? { "aria-label": `Edit ${entry.name}` } : {})}>
              Edit
            </a>
            {!inSet && (
              <a className="btn sm ghost" href={exportRoute(entry.id)}>
                Export
              </a>
            )}
          </>
        )}
        {menu}
      </div>
    </div>
  );
}

/** The four colours a set of your own shows on its row: its own, or the Marquee ones while it follows the overlay's theme. */
function SetColours({ set }: { set: AnimationSet }): ReactElement {
  const c = set.look.colours ?? MARQUEE_THEME_COLOURS;
  return (
    <div className="lib-own-pal" aria-hidden="true">
      {[c.accent, c["accent-2"], c.text, c.card].map((colour, i) => (
        <i key={i} style={{ background: colour }} />
      ))}
    </div>
  );
}

/**
 * One set of your own on Mine (UX-025): a row with its colours, name, how many alerts, its look and
 * whether it is in use, Open set, Use whole set and "...", folded until opened; opened, its
 * animations as cards titled by their alert.
 */
function OwnSetGroup({
  group,
  open,
  onToggle,
  onUse,
  menu,
  card,
}: {
  group: MineSet;
  open: boolean;
  onToggle: () => void;
  onUse: () => void;
  menu: ReactElement;
  card: (entry: AnimationEntry, title: string) => ReactElement;
}): ReactElement {
  const { set, members, shown } = group;
  const alerts = members.length;
  const used = alertsUsing(members);
  const regionId = useId();
  return (
    <div className={open ? "card lib-own-set open" : "card lib-own-set"} style={lookStyle(set.look)}>
      <div className="row lib-own-set-row">
        <button type="button" className="lib-own-set-fold" aria-expanded={open ? "true" : "false"} aria-controls={regionId} onClick={onToggle}>
          <Icon name={open ? "down" : "right"} size="sm" />
          <SetColours set={set} />
          <b className="truncate" title={set.name}>
            {set.name}
          </b>
          <span className="small muted truncate">
            {[
              `${alerts} ${alerts === 1 ? "alert" : "alerts"}`,
              lookWords(set.look).replace(/\.$/, ""),
              used > 0 ? `in use for ${used} ${used === 1 ? "alert" : "alerts"}` : "not used yet",
            ].join(" · ")}
          </span>
        </button>
        <a className="btn sm ghost" href={setRoute(set.id)}>
          Open set
        </a>
        <button type="button" className="btn sm" onClick={onUse} disabled={alerts === 0}>
          Use whole set
        </button>
        {menu}
      </div>
      {open && (
        <div className="grid lib-grid lib-grid-own lib-own-set-cards" id={regionId} role="group" aria-label={set.name}>
          {shown.map((m) => card(m, memberTitle(m)))}
          {shown.length === 0 && <p className="small dim">Nothing in this set yet. Open the set to make its animations.</p>}
        </div>
      )}
    </div>
  );
}

/** S-A01's "Themed alert sets" tab: one row per set, its six alerts' thumbnails, and what can be done with it; then "Your sets". */
function SetsPanel({
  list,
  onPreview,
  reload,
  copying,
  onCopy,
}: {
  list: AnimationsList;
  onPreview: (set: string, entry: AnimationEntry) => void;
  reload: () => Promise<void> | void;
  copying: boolean;
  onCopy: (set: string) => void;
}): ReactElement {
  const [applySet, setDialog] = useWholeSet(reload);
  const ownSets = list.ownSets ?? [];
  return (
    <div className="col lib-sets">
      <div className="row lib-sets-head">
        <p className="muted small grow">
          Each set matches an overlay theme and covers follow, subscription, gifted subs, cheer, raid and donation. Using a whole set gives every alert the same
          look in one go.
        </p>
        <a className="btn sm" href={NEW_SET_ROUTE}>
          <Icon name="plus" size="sm" /> New alert set
        </a>
      </div>
      {list.sets.map((set) => {
        const look = SET_LOOK[set.id] ?? { name: set.name, text: "" };
        const members = membersOf(list, set.id);
        const ready = set.available && members.length > 0;
        return (
          <SetRow
            key={set.id}
            name={look.name}
            text={look.text}
            members={members}
            look={{ className: SET_THUMB[set.id] }}
            later={!set.available}
            actions={(allUsed, first) => (
              <>
                {!allUsed && (
                  <button type="button" className="btn sm primary" onClick={() => void applySet(set.id, look.name, members)} disabled={!ready}>
                    Use whole set
                  </button>
                )}
                <button type="button" className="btn sm" onClick={() => first && onPreview(set.id, first)} disabled={!first}>
                  Preview
                </button>
                <button
                  type="button"
                  className="btn sm ghost"
                  title="Copies every animation in the set into Mine, as a set of your own"
                  onClick={() => onCopy(set.id)}
                  disabled={!ready}
                  aria-busy={copying ? "true" : undefined}
                >
                  Copy to Mine
                </button>
              </>
            )}
          />
        );
      })}
      <h4 aria-level={2} className="lib-sets-yours">
        Your sets
      </h4>
      {ownSets.length === 0 ? (
        <p className="small dim lib-sets-none">
          Make a set of your own with <a href={NEW_SET_ROUTE}>New alert set</a>, or copy one above with "Copy to Mine".
        </p>
      ) : (
        ownSets.map((set) => <OwnSetRow key={set.id} set={set} list={list} onPreview={onPreview} applySet={applySet} />)
      )}
      {setDialog}
    </div>
  );
}

/** A set of your own in "Your sets": marked as yours, opened with "Open" (S-A16). */
function OwnSetRow({
  set,
  list,
  onPreview,
  applySet,
}: {
  set: AnimationSet;
  list: AnimationsList;
  onPreview: (set: string, entry: AnimationEntry) => void;
  applySet: (set: string, name: string, members: readonly AnimationEntry[]) => Promise<boolean>;
}): ReactElement {
  const members = membersOf(list, set.id);
  return (
    <SetRow
      name={set.name}
      yours
      text={lookWords(set.look)}
      members={members}
      look={{ className: "th-own", style: lookStyle(set.look) }}
      later={false}
      actions={(allUsed, first) =>
        allUsed ? (
          <>
            <a className="btn sm primary" href={setRoute(set.id)}>
              Open
            </a>
            <button type="button" className="btn sm" onClick={() => first && onPreview(set.id, first)} disabled={!first}>
              Preview
            </button>
          </>
        ) : (
          <>
            <button type="button" className="btn sm primary" onClick={() => void applySet(set.id, set.name, members)} disabled={members.length === 0}>
              Use whole set
            </button>
            <button type="button" className="btn sm" onClick={() => first && onPreview(set.id, first)} disabled={!first}>
              Preview
            </button>
            <a className="btn sm ghost" href={setRoute(set.id)}>
              Open
            </a>
          </>
        )
      }
    />
  );
}

interface SetRowProps {
  name: string;
  text: string;
  yours?: boolean;
  members: readonly AnimationEntry[];
  look: { className: string | undefined; style?: Record<string, string> };
  /** A set that ships no animations yet. */
  later: boolean;
  /** The buttons, given whether every alert already uses the set and the animation Preview starts on. */
  actions: (allUsed: boolean, first: AnimationEntry | undefined) => ReactNode;
}

/** One set's row (S-A01 `.card` with its name, six minis and buttons). */
function SetRow({ name, text, yours, members, look, later, actions }: SetRowProps): ReactElement {
  const used = alertsUsing(members);
  const first = SET_ALERTS.map((a) => members.find((e) => e.forAlert === a.alert)).find(Boolean) ?? members[0];
  const kinds = new Set(members.map((e) => e.forAlert).filter(Boolean)).size;
  const allUsed = used > 0 && used >= kinds;
  return (
    <div className={later ? "card lib-set is-later" : "card lib-set"} style={look.style}>
      <div className="row lib-set-row">
        <div className="lib-set-name">
          {yours ? (
            <div className="row lib-set-title">
              <b>{name}</b>
              <Chip tone="accent">Yours</Chip>
            </div>
          ) : (
            <b>{name}</b>
          )}
          <div className="small muted">{text}</div>
          {used > 0 && (
            <Chip tone="good" icon="check" className="lib-set-use">
              In use for {used} {used === 1 ? "alert" : "alerts"}
            </Chip>
          )}
          {later && <div className="small dim lib-set-later">This set comes in a later version.</div>}
        </div>
        {SET_ALERTS.map((a) => (
          <SetMini key={a.alert} entry={members.find((e) => e.forAlert === a.alert)} label={a.label} look={look.className} />
        ))}
        <div className="col lib-set-actions">{actions(allUsed, first)}</div>
      </div>
    </div>
  );
}

const SET_THUMB: Readonly<Record<string, string>> = { marquee: "th-mq", clean: "th-cl", neon: "th-ne", cosy: "th-co" };

function SetMini({ entry, label, look }: { entry: AnimationEntry | undefined; label: string; look: string | undefined }): ReactElement {
  const doc = useDocument(entry ?? null);
  const [active, setActive] = useState(false);
  return (
    <div className="mini" onPointerEnter={() => setActive(true)} onPointerLeave={() => setActive(false)}>
      {entry ? (
        <LibraryThumb doc={doc} active={active} look={look} label={`${entry.name}, ${seconds(entry.durationMs)}`} />
      ) : (
        <div className={`thumb ${look ?? ""}`} aria-hidden="true" />
      )}
      {label}
    </div>
  );
}

interface PreviewDrawerProps {
  shown: Shown;
  list: AnimationsList | null;
  copying: boolean;
  onChoose: (entry: AnimationEntry) => void;
  onDuplicate: (entry: AnimationEntry) => void;
  onClose: () => void;
  fallbackFocus: () => HTMLElement | null;
  /** The "..." menu of one of your own (Rename, Delete), or null. */
  menu?: ReactElement | null;
}

/** S-A01's preview drawer, for one animation or a set; S-A16 uses it too. */
export function PreviewDrawer({ shown, list, copying, onChoose, onDuplicate, onClose, fallbackFocus, menu = null }: PreviewDrawerProps): ReactElement {
  const entry = shown.entry;
  const doc = useDocument(entry);
  const selectId = useId();
  const samples = doc ? doc.samples : {};
  const [choice, setChoice] = useState(0);
  // A different animation starts on its own sample again.
  const [choiceFor, setChoiceFor] = useState(entry.id);
  if (choiceFor !== entry.id) {
    setChoiceFor(entry.id);
    setChoice(0);
  }

  // For a set: one choice per alert of the set, each with its own animation's sample.
  const members = useMemo(
    () =>
      shown.kind === "set" && list
        ? SET_ALERTS.map((a) => membersOf(list, shown.set).find((e) => e.forAlert === a.alert)).filter((e): e is AnimationEntry => !!e)
        : [],
    [shown, list],
  );
  const [memberSamples, setMemberSamples] = useState<Map<string, Readonly<Record<string, string>>>>(new Map());
  const bridge = useBridge();
  useEffect(() => {
    if (members.length === 0) return;
    let current = true;
    void Promise.all(members.map(async (m) => [m.id, (await fetchDocument(bridge, m))?.samples ?? {}] as const)).then((pairs) => {
      if (current) setMemberSamples(new Map(pairs));
    });
    return () => {
      current = false;
    };
  }, [bridge, members]);

  const options =
    shown.kind === "set"
      ? setTryOptions(members.map((m) => ({ entry: m, samples: memberSamples.get(m.id) ?? {} })))
      : tryOptions(entry.forAlert, samples).map((o, i) => ({ ...o, id: String(i) }));
  const selected =
    shown.kind === "set"
      ? Math.max(
          0,
          options.findIndex((o) => o.id === entry.id),
        )
      : Math.min(choice, options.length - 1);
  // A new object only when the choice changes, so the player starts again only then.
  const chosen = options[selected];
  const variablesKey = chosen ? `${chosen.id}|${JSON.stringify(chosen.variables)}` : "";
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the key stands for the choice's variables
  const variables = useMemo(() => chosen?.variables ?? {}, [variablesKey]);

  const title = shown.kind === "set" ? (SET_LOOK[shown.set]?.name ?? list?.ownSets?.find((s) => s.id === shown.set)?.name ?? entry.name) : entry.name;
  return (
    <Drawer
      id="lib-preview"
      title={title}
      aside={
        <>
          <Chip>{groupLabel(entry.group)}</Chip>
          {menu}
        </>
      }
      onClose={onClose}
      fallbackFocus={fallbackFocus}
    >
      <PreviewPlayer
        doc={doc}
        variables={variables}
        durationMs={entry.durationMs}
        label={`Preview of ${entry.name} over a sample game`}
        stageClass={entry.set === "marquee" ? "t-marquee" : undefined}
      />
      <div className="field">
        <label htmlFor={selectId}>Try it with</label>
        <select
          id={selectId}
          className="select"
          value={selected}
          onChange={(e) => {
            const index = Number(e.target.value);
            if (shown.kind === "set") {
              const next = members.find((m) => m.id === options[index]?.id);
              if (next) onChoose(next);
            } else setChoice(index);
          }}
        >
          {options.map((o, i) => (
            <option key={o.id} value={i}>
              {o.label}
            </option>
          ))}
        </select>
      </div>
      <div className="grid g2 lib-tiles">
        <div className="tile">
          <span>Length</span>
          <b>{seconds(entry.durationMs)}</b>
        </div>
        <div className="tile">
          <span>Sound</span>
          <b>{entry.sound ?? "None"}</b>
        </div>
      </div>
      <p className="small muted">
        Shown over a sample game so you can see how it sits on stream. This is the same player OBS uses, so what you see here is what viewers get.
      </p>
      <span className="spacer" />
      <div className="row">
        <button type="button" className="btn primary grow" onClick={() => openUse(entry.id)}>
          Use for…
        </button>
        {entry.builtIn ? (
          <button type="button" className="btn grow" onClick={() => onDuplicate(entry)} aria-busy={copying ? "true" : undefined}>
            Duplicate and edit
          </button>
        ) : (
          <a className="btn grow" href={`#animations/${encodeURIComponent(entry.id)}`}>
            <Icon name="edit" size="sm" /> Edit
          </a>
        )}
      </div>
    </Drawer>
  );
}
