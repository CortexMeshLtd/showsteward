/**
 * S-22 the deck layout editor (Studio, Connections › Decks › Layout; roadmap 11.5): what each button
 * on the web deck does. Three columns, as the mock-up draws them:
 *
 *   Actions   the one action list (and the streamer's own commands, effects and rules), searchable.
 *             Drag one onto a place, or select a place and click one.
 *   Preview   the deck as a phone or tablet shows it, page by page, lit from the live state feed
 *             (`deck.live`), with "Buttons across" and the page tabs (add, rename, move, remove).
 *   Inspector the selected button: what it does and its options (a scene, a counter, an ad's length,
 *             a saved poll or prediction), its label, icon and colour, Ask before running and Show
 *             its state, and "Mods can press this" (S-22-mods, decision record 64; marked on the layout with the
 *             mod view's shield); or, with no button selected, the page's own settings.
 *
 * Phones and tablets keep their own layouts. Each change is saved straight away (`deck.set`) once
 * the layout is complete, and paired devices update at once; a button still missing something says
 * what, and nothing is saved until it is done. Leaving then asks (shell/leave-guard.tsx).
 */
import { useEffect, useId, useMemo, useRef, useState, type DragEvent, type ReactElement } from "react";
import {
  DECK_COLOURS,
  DECK_COLUMNS,
  DECK_ICONS,
  DECK_LIMITS,
  POLL_LIMITS,
  PREDICTION_LIMITS,
  deckButtonLook,
  deckButtonProblem,
  newDeckPage,
  remoteAction,
  secondsWords,
  type DeckButton,
  type DeckColour,
  type DeckForm,
  type DeckIcon,
  type DeckLayout,
  type DeckPage,
  type DeckPageKind,
  type DeckSettings,
  type RemoteActionInput,
  type RemoteChoices,
  type RemoteState,
} from "@showsteward/protocol";
import { Chip, EditorFooter, Icon, PageHeader, Segmented, SettingRow, Switch, useConfirm, useToaster, spell, type IconName } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { lessMotion } from "../less-motion.js";
import { failureText } from "../commands/commands-format.js";
import { POLL_TIMES, PREDICTION_TIMES } from "../rules/poll-words.js";
import { useLeaveGuard } from "../shell/leave-guard.js";
import { studioCrumbs } from "../studio/studio-routes.js";
import { rovingKeys, rovingTab } from "../shell/roving-keys.js";
import {
  actionGroups,
  buttonFromEntry,
  doesText,
  filterGroups,
  modsReason,
  movePage,
  moveButton,
  newPageId,
  pointAtSound,
  putButton,
  slotCount,
  targetName,
  type ActionEntry,
  type RuleSteps,
} from "./decks-format.js";
import { giveawayButtonLook, viewersWord } from "../deck/deck-format.js";
import { createLayoutSaves, type LayoutSaves, type Saving } from "./layout-saves.js";

const DRAG_TYPE = "application/x-showsteward-deck";
const SAVE_MS = 400;
const LIVE_MS = 2000;
const AD_LENGTHS = [30, 60, 90, 120, 180];
const KIND_WORDS: Readonly<Record<DeckPageKind, string>> = {
  buttons: "A page of buttons",
  scenes: "Your OBS scenes and the mic",
  music: "Music: what is playing, the volumes and playlists",
};
const COLOUR_WORDS: Readonly<Record<DeckColour, string>> = { plain: "Plain", pink: "Pink", cyan: "Cyan", amber: "Amber", green: "Green" };

/** The tile's "Next ad in": minutes and seconds to the next ad Twitch has scheduled. */
const nextAdText = (live: RemoteState | null): string => {
  const at = live?.stream.nextAdAt;
  if (!at) return "None due";
  const left = Math.max(0, Math.round((at - Date.now()) / 1000));
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
};

export function DeckEditor({ connection }: { connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [confirm, confirmDialog] = useConfirm();
  const saved = useTopic("deck.state");
  const [draft, setDraft] = useState<DeckSettings | null>(null);
  const [form, setForm] = useState<DeckForm>("phone");
  const [pageIndex, setPageIndex] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [choices, setChoices] = useState<RemoteChoices | null>(null);
  // S-22-mods: every rule and command with what it runs, by id; null until read (a tick is then not offered).
  const [rules, setRules] = useState<ReadonlyMap<string, RuleSteps> | null>(null);
  const [live, setLive] = useState<RemoteState | null>(null);
  const [savings, setSavings] = useState<Readonly<Record<DeckForm, Saving>>>({ phone: { kind: "saved" }, tablet: { kind: "saved" } });
  const [search, setSearch] = useState("");
  const savesRef = useRef<LayoutSaves | null>(null);
  savesRef.current ??= createLayoutSaves(
    SAVE_MS,
    (which, layout_) => bridge.request("deck.set", { form: which, layout: layout_ }),
    (which, saving_) => setSavings((s) => ({ ...s, [which]: saving_ })),
  );
  const saves = savesRef.current;
  const offline = connection !== "connected";

  // The saved layouts, with the changes of this page still to save on top.
  useEffect(() => {
    if (saved) setDraft({ ...saved, phone: saves.unsaved("phone") ?? saved.phone, tablet: saves.unsaved("tablet") ?? saved.tablet });
  }, [saved, saves]);

  useEffect(() => {
    let live_ = true;
    const load = (): void => {
      void bridge.request("remote.choices", {}).then(
        (c) => live_ && setChoices(c),
        () => undefined,
      );
      void bridge.request("rules.list", {}).then(
        (r) => live_ && setRules(new Map(r.rules.map((v) => [v.rule.id, { name: v.rule.name, actions: v.rule.actions }] as const))),
        () => undefined, // what was read stays; never read, nothing can be ticked
      );
    };
    load();
    window.addEventListener("focus", load);
    const poll = (): void =>
      void bridge.request("deck.live", {}).then(
        (s) => live_ && setLive(s),
        () => undefined,
      );
    poll();
    const every = window.setInterval(poll, LIVE_MS);
    return () => {
      live_ = false;
      window.removeEventListener("focus", load);
      window.clearInterval(every);
    };
  }, [bridge]);

  useEffect(() => () => saves.flush(), [saves]);

  useLeaveGuard({
    name: () => `the ${saves.unsaved("phone") ? "phone" : "tablet"} layout`,
    dirty: () => saves.unsaved("phone") !== undefined || saves.unsaved("tablet") !== undefined,
    quiet: true,
    save: () => saves.save(),
    discard: () => {
      saves.forget("phone");
      saves.forget("tablet");
    },
  });

  // The form on show, or the other one when only that has something wrong.
  const other: DeckForm = form === "phone" ? "tablet" : "phone";
  const otherProblem = savings[form].kind !== "problem" ? savings[other] : null;
  const saving: Saving =
    otherProblem?.kind === "problem" ? { kind: "problem", text: `${other === "phone" ? "Phone" : "Tablet"} layout: ${otherProblem.text}` } : savings[form];
  const layout = draft?.[form] ?? null;
  const page = layout ? (layout.pages[Math.min(pageIndex, layout.pages.length - 1)] ?? null) : null;
  const button = page && selected !== null ? (page.buttons[selected] ?? null) : null;

  /** Changes this form's layout and saves it shortly, once it is complete. */
  const change = (next: DeckLayout): void => {
    setDraft((d) => d && { ...d, [form]: next });
    saves.change(form, next);
  };

  const changePage = (next: DeckPage): void => {
    if (!layout || !page) return;
    change({ ...layout, pages: layout.pages.map((p) => (p.id === page.id ? next : p)) });
  };

  const place = (slot: number, entry: ActionEntry): void => {
    if (!page) return;
    changePage(putButton(page, slot, buttonFromEntry(entry)));
    setSelected(slot);
  };

  /** Clicking an action: onto the selected place, or the first empty one. */
  const pick = (entry: ActionEntry): void => {
    if (!page || !layout || page.kind !== "buttons") return;
    let slot = selected;
    if (slot === null) {
      const total = slotCount(page, layout.columns);
      slot = Array.from({ length: total }, (_, i) => i).find((i) => !page.buttons[i]) ?? null;
    }
    if (slot === null) return;
    place(slot, entry);
  };

  const groups = useMemo(() => actionGroups(choices), [choices]);
  const shown = filterGroups(groups, search);
  const entries = useMemo(() => new Map(groups.flatMap((g) => g.entries.map((e) => [e.key, e] as const))), [groups]);

  const reset = async (): Promise<void> => {
    const ok = await confirm({
      title: `Put the ${form} layout back to the starting set?`,
      body: `Every page and button on the ${form} deck goes back to how ShowSteward started. Paired ${form}s update straight away.`,
      confirmLabel: "Reset",
      tone: "danger",
    });
    if (!ok) return;
    try {
      const next = await bridge.request("deck.reset", { form });
      saves.forget(form);
      setDraft((d) => d && { ...d, [form]: next[form] });
      setPageIndex(0);
      setSelected(null);
      toaster.show({ kind: "done", title: "Layout put back to the starting set" });
    } catch (err) {
      toaster.show({ kind: "problem", title: "Could not reset the layout", text: failureText(err, "change") });
    }
  };

  return (
    <div className="dke-page">
      <PageHeader
        title="Deck layout"
        headingId="deck-layout-title"
        crumbs={studioCrumbs("decks", { label: "Layout" })}
        lead="For the web deck. Stream Deck, Loupedeck and Companion buttons are arranged in their own apps, using the same list of actions."
        actions={
          <Segmented
            label="Layout for"
            value={form === "phone" ? 0 : 1}
            onChange={(i) => {
              setForm(i === 0 ? "phone" : "tablet");
              setPageIndex(0);
              setSelected(null);
            }}
            options={[
              {
                label: (
                  <>
                    <Icon name="phone" size="sm" /> Phone
                  </>
                ),
              },
              {
                label: (
                  <>
                    <Icon name="monitor" size="sm" /> Tablet
                  </>
                ),
              },
            ]}
          />
        }
      />

      {!layout || !page ? (
        <p className="muted">{offline ? "Waiting for ShowSteward's background service…" : "Loading…"}</p>
      ) : (
        <div className="deck-edit">
          <ActionsPanel groups={shown} search={search} onSearch={setSearch} onPick={pick} disabled={page.kind !== "buttons"} />
          <Preview
            form={form}
            layout={layout}
            page={page}
            pageIndex={Math.min(pageIndex, layout.pages.length - 1)}
            selected={selected}
            live={live}
            entries={entries}
            forMods={(b) => b.forMods === true && modsReason(b, rules, choices) === null}
            onPage={(i) => {
              setPageIndex(i);
              setSelected(null);
            }}
            onSelect={setSelected}
            onAddPage={(kind) => {
              if (layout.pages.length >= DECK_LIMITS.pages) return;
              const next = { ...layout, pages: [...layout.pages, newDeckPage(kind, newPageId(layout))] };
              change(next);
              setPageIndex(next.pages.length - 1);
              setSelected(null);
            }}
            onPlace={place}
            onMove={(from, to) => {
              changePage(moveButton(page, from, to));
              setSelected(to);
            }}
            onColumns={(columns) => change({ ...layout, columns })}
          />
          {selected !== null && page.kind === "buttons" ? (
            <ButtonInspector
              button={button}
              choices={choices}
              rules={rules}
              press={live?.panic.press ?? "hold"}
              onChange={(next) => changePage(putButton(page, selected, next))}
              onClear={() => {
                changePage(putButton(page, selected, null));
                setSelected(null);
              }}
              onDone={() => setSelected(null)}
            />
          ) : (
            <PageInspector
              layout={layout}
              page={page}
              index={Math.min(pageIndex, layout.pages.length - 1)}
              onChange={changePage}
              onMove={(by) => {
                const i = Math.min(pageIndex, layout.pages.length - 1);
                change(movePage(layout, i, by));
                setPageIndex(Math.max(0, Math.min(layout.pages.length - 1, i + by)));
              }}
              onRemove={() =>
                void (async () => {
                  const ok = await confirm({
                    title: `Remove the "${page.name}" page?`,
                    body: `Its buttons go too. Paired ${form}s update straight away.`,
                    confirmLabel: "Remove page",
                    tone: "danger",
                  });
                  if (!ok) return;
                  change({ ...layout, pages: layout.pages.filter((p) => p.id !== page.id) });
                  setPageIndex(0);
                })()
              }
            />
          )}
        </div>
      )}

      <EditorFooter
        tone={saving.kind === "saved" ? "saved" : saving.kind === "saving" ? "quiet" : "warn"}
        status={
          <span data-saving={saving.kind}>
            {saving.kind === "saved" ? "Saved. Paired devices update straight away." : saving.kind === "saving" ? "Saving…" : saving.text}
          </span>
        }
        start={
          <button type="button" className="btn ghost sm" disabled={offline || !draft} onClick={() => void reset()}>
            Reset
          </button>
        }
      />
      {confirmDialog}
    </div>
  );
}

// ---------------------------------------------------------------- Actions

function ActionsPanel({
  groups,
  search,
  onSearch,
  onPick,
  disabled,
}: {
  groups: ReturnType<typeof actionGroups>;
  search: string;
  onSearch: (s: string) => void;
  onPick: (entry: ActionEntry) => void;
  disabled: boolean;
}): ReactElement {
  const ids = useId();
  return (
    <section className="panel dke-actions" aria-labelledby={`${ids}-h`}>
      <div className="panel-head">
        <h2 className="panel-title" id={`${ids}-h`}>
          Actions
        </h2>
      </div>
      <div className="dke-search">
        <div className="search">
          <Icon name="search" size="sm" />
          <input className="input" placeholder="Find an action" aria-label="Find an action" value={search} onChange={(e) => onSearch(e.currentTarget.value)} />
        </div>
      </div>
      <div className="list dke-action-list">
        {disabled && <p className="small muted dke-note">This page shows its own controls. Choose a page of buttons to add actions.</p>}
        {groups.map((g) => (
          <div key={g.label} className="dke-group">
            <h3 className="item dke-group-h">{g.label}</h3>
            {g.entries.map((e) => (
              <button
                key={e.key}
                type="button"
                className="item hover dke-action"
                draggable={!disabled}
                disabled={disabled}
                data-action={e.key}
                aria-label={`Put "${e.label}" on a button`}
                onDragStart={(ev) => {
                  ev.dataTransfer.setData(DRAG_TYPE, JSON.stringify({ entry: e.key }));
                  ev.dataTransfer.effectAllowed = "copy";
                }}
                onClick={() => onPick(e)}
              >
                <Icon name="grip" size="sm" className="dim" />
                <Icon name={e.icon} />
                <span className={e.mono ? "grow mono" : "grow"}>{e.label}</span>
              </button>
            ))}
          </div>
        ))}
        {groups.length === 0 && <p className="small muted dke-note">No action matches that.</p>}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- Preview

interface PreviewProps {
  form: DeckForm;
  layout: DeckLayout;
  page: DeckPage;
  pageIndex: number;
  selected: number | null;
  live: RemoteState | null;
  entries: ReadonlyMap<string, ActionEntry>;
  /** S-22-mods: the button is ticked "Mods can press this" and may be. */
  forMods: (button: DeckButton) => boolean;
  onPage: (i: number) => void;
  onSelect: (slot: number | null) => void;
  onAddPage: (kind: DeckPageKind) => void;
  onPlace: (slot: number, entry: ActionEntry) => void;
  onMove: (from: number, to: number) => void;
  onColumns: (columns: number) => void;
}

function Preview(props: PreviewProps): ReactElement {
  const { form, layout, page, pageIndex, selected, live, entries } = props;
  const [adding, setAdding] = useState(false);
  const columns = DECK_COLUMNS[form];
  const total = page.kind === "buttons" ? slotCount(page, layout.columns) : 0;

  const drop = (slot: number) => (ev: DragEvent<HTMLElement>) => {
    ev.preventDefault();
    try {
      const data = JSON.parse(ev.dataTransfer.getData(DRAG_TYPE)) as { entry?: string; from?: number };
      if (data.entry !== undefined) {
        const entry = entries.get(data.entry);
        if (entry) props.onPlace(slot, entry);
      } else if (typeof data.from === "number") props.onMove(data.from, slot);
    } catch {
      // Not ours.
    }
  };
  const over = (ev: DragEvent<HTMLElement>): void => {
    if (ev.dataTransfer.types.includes(DRAG_TYPE)) ev.preventDefault();
  };

  return (
    <section className="col dke-preview" aria-label="Preview">
      <TabStrip
        pageIndex={pageIndex}
        after={
          <>
            <button
              type="button"
              className="dke-add-tab"
              title="Add a page"
              aria-label="Add a page"
              aria-expanded={adding}
              disabled={layout.pages.length >= DECK_LIMITS.pages}
              onClick={() => setAdding((a) => !a)}
            >
              <Icon name="plus" size="sm" />
            </button>
            <span className="spacer" />
            <span className="small dim dke-swipe">Swipe between pages on the device</span>
          </>
        }
      >
        {layout.pages.map((p, i) => (
          <button
            key={p.id}
            type="button"
            role="tab"
            aria-selected={i === pageIndex}
            tabIndex={rovingTab(i, pageIndex)}
            className={i === pageIndex ? "on" : undefined}
            onClick={() => props.onPage(i)}
          >
            {p.name}
          </button>
        ))}
      </TabStrip>
      {adding && (
        <div className="row wrap dke-add-page" role="group" aria-label="What the new page shows">
          {(Object.keys(KIND_WORDS) as DeckPageKind[]).map((kind) => (
            <button
              key={kind}
              type="button"
              className="btn sm"
              onClick={() => {
                setAdding(false);
                props.onAddPage(kind);
              }}
            >
              {KIND_WORDS[kind]}
            </button>
          ))}
        </div>
      )}

      <div className={form === "phone" ? "dke-phone" : "dke-phone tablet"} data-form={form}>
        <div className="row dke-top">
          {live?.stream.live ? (
            <Chip tone="accent" dot>
              LIVE
            </Chip>
          ) : (
            <Chip>{live?.stream.live === false ? "Offline" : "Twitch not connected"}</Chip>
          )}
          <span className="spacer" />
          {live?.stream.viewers != null && (
            <span className="small muted">
              {live.stream.viewers.toLocaleString("en-GB")} {viewersWord(live.stream.viewers)}
            </span>
          )}
          {form === "tablet" && live?.music.title && <span className="small muted truncate"> · {live.music.title}</span>}
        </div>
        {page.kind === "music" ? (
          <MusicPreview live={live} />
        ) : page.kind === "scenes" ? (
          <ScenesPreview live={live} columns={layout.columns} />
        ) : (
          <>
            {page.tiles && (
              <div className="dk-tiles">
                <div className="tile">
                  <span>Next ad in</span>
                  <b className="num">{nextAdText(live)}</b>
                </div>
                <div className="tile">
                  <span>Now playing</span>
                  <b className="truncate">{live?.music.title ?? "Nothing"}</b>
                </div>
              </div>
            )}
            {page.scenes && <ScenesPreview live={live} columns={layout.columns} />}
            <div
              className="deck-grid"
              style={{ gridTemplateColumns: `repeat(${layout.columns}, minmax(0, 1fr))` }}
              role="grid"
              aria-label={`${page.name} page`}
            >
              {Array.from({ length: total }, (_, slot) => {
                const b = page.buttons[slot] ?? null;
                const look = b ? (giveawayButtonLook(b, live?.giveaway ?? null, live?.at ?? 0) ?? deckButtonLook(b, live)) : null;
                const problem = b ? deckButtonProblem(b) : null;
                const wide = b ? remoteAction(b.action)?.kind === "slider" : false;
                const classes = [
                  "key-btn",
                  `c-${b?.colour ?? "plain"}`,
                  b ? "" : "empty",
                  wide ? "wide" : "",
                  look?.lit ? "on" : "",
                  problem ? "warn" : "",
                  selected === slot ? "sel" : "",
                ]
                  .filter(Boolean)
                  .join(" ");
                return (
                  <button
                    key={slot}
                    type="button"
                    className={classes}
                    data-slot={slot}
                    aria-pressed={selected === slot}
                    aria-label={b ? `${b.label}${problem ? `: ${problem}` : ""}${props.forMods(b) ? " (mods can press this)" : ""}` : `Empty place ${slot + 1}`}
                    draggable={Boolean(b)}
                    onDragStart={(ev) => {
                      ev.dataTransfer.setData(DRAG_TYPE, JSON.stringify({ from: slot }));
                      ev.dataTransfer.effectAllowed = "move";
                    }}
                    onDragOver={over}
                    onDrop={drop(slot)}
                    onClick={() => props.onSelect(selected === slot ? null : slot)}
                  >
                    {b && props.forMods(b) && (
                      <span className="dke-mod-mark" title="Mods can press this">
                        <Icon name="shield" size="sm" />
                      </span>
                    )}
                    <Icon name={b ? (b.icon as IconName) : "plus"} />
                    <span className="key-label">{b ? b.label : "Empty"}</span>
                    {look?.note && <small>{look.note}</small>}
                  </button>
                );
              })}
            </div>
            {page.sliders && (
              <div className="col dke-sliders">
                <SliderPreview icon="volume" label="Stream" value={live?.music.streamVolume ?? 0} />
                <SliderPreview icon="headphones" label="Listen" value={live?.music.listenVolume ?? 0} />
              </div>
            )}
          </>
        )}
      </div>
      <div className="row dke-columns">
        <span className="small muted">Buttons across</span>
        <Segmented
          label="Buttons across"
          value={columns.indexOf(layout.columns)}
          onChange={(i) => props.onColumns(columns[i]!)}
          options={columns.map((c) => ({ label: String(c) }))}
        />
        {form === "tablet" && <span className="small dim">Tablets keep their own layout.</span>}
      </div>
    </section>
  );
}

/**
 * The page tabs (UX-151): one row that scrolls sideways when the pages don't fit, with an arrow at each end that
 * shows only while there is more that way. The chosen page's tab is kept in view.
 */
function TabStrip({ pageIndex, after, children }: { pageIndex: number; after: ReactElement; children: ReactElement[] }): ReactElement {
  const strip = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ before: false, after: false });
  useEffect(() => {
    const el = strip.current;
    if (!el) return;
    const measure = (): void => setMore({ before: el.scrollLeft > 1, after: el.scrollLeft + el.clientWidth < el.scrollWidth - 1 });
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(el);
    el.addEventListener("scroll", measure, { passive: true });
    return () => {
      seen.disconnect();
      el.removeEventListener("scroll", measure);
    };
  }, [children.length]);
  useEffect(() => {
    strip.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [pageIndex]);
  const by = (dx: number) => () => strip.current?.scrollBy({ left: dx, behavior: lessMotion() ? "auto" : "smooth" });
  return (
    <div className="tabs dke-tabbar">
      {more.before && (
        <button type="button" className="dke-tab-arrow" aria-label="Earlier pages" title="Earlier pages" onClick={by(-160)}>
          <Icon name="left" size="sm" />
        </button>
      )}
      <div className="dke-tabs" role="tablist" aria-label="Pages" onKeyDown={rovingKeys} ref={strip}>
        {children}
      </div>
      {more.after && (
        <button type="button" className="dke-tab-arrow" aria-label="Later pages" title="Later pages" onClick={by(160)}>
          <Icon name="right" size="sm" />
        </button>
      )}
      {after}
    </div>
  );
}

function SliderPreview({ icon, label, value }: { icon: IconName; label: string; value: number }): ReactElement {
  return (
    <div className="tslider" style={{ ["--v" as string]: `${value}%` }}>
      <Icon name={icon} />
      <span>{label}</span>
      <span className="spacer" />
      <span className="num">{Math.round(value)}%</span>
    </div>
  );
}

function ScenesPreview({ live, columns }: { live: RemoteState | null; columns: number }): ReactElement {
  if (!live?.obs) return <p className="small muted dke-note">Your OBS scenes show here, following OBS, when it is connected.</p>;
  return (
    <div className="deck-grid" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
      {live.obs.scenes.map((s) => (
        <div key={s} className={live.obs!.scene === s ? "key-btn on" : "key-btn"}>
          <Icon name="tv" />
          <span className="key-label">{s}</span>
          {live.obs!.scene === s && <small>Live now</small>}
        </div>
      ))}
      <div className="key-btn">
        <Icon name="micoff" />
        <span className="key-label">Mute mic</span>
      </div>
    </div>
  );
}

function MusicPreview({ live }: { live: RemoteState | null }): ReactElement {
  return (
    <div className="col dke-music">
      <div className="row">
        <div className="art dke-art">
          <Icon name="music" size="lg" />
        </div>
        <div className="grow">
          <b className="truncate">{live?.music.title ?? "Nothing playing"}</b>
          <div className="small muted truncate">{live?.music.artist ?? ""}</div>
        </div>
      </div>
      <div className="row dke-transport" aria-hidden="true">
        <Icon name="prev" size="lg" />
        <Icon name={live?.music.playing ? "pause" : "play"} size="lg" />
        <Icon name="next" size="lg" />
      </div>
      <SliderPreview icon="volume" label="Stream" value={live?.music.streamVolume ?? 0} />
      <SliderPreview icon="headphones" label="Listen" value={live?.music.listenVolume ?? 0} />
      {live?.mixer?.on === true && live.mixer.channels.map((s) => <SliderPreview key={s.id} icon={s.icon as IconName} label={s.name} value={s.volume} />)}
      <p className="small dim">
        {live?.mixer?.on === true && "The mixer's sounds are here too, for the stream or your headphones. "}Also the playlists, and Hold to lower music. The
        page follows the music player; it has no buttons to arrange.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------- Inspector

const iconChoices = (button: DeckButton): DeckIcon[] => {
  const own = remoteAction(button.action)?.icon;
  const first = (DECK_ICONS as readonly string[]).includes(own ?? "") ? [own as DeckIcon] : [];
  return [
    ...new Set([
      ...first,
      "command",
      "sparkle",
      "zap",
      "star",
      "heart",
      "smile",
      "megaphone",
      "music",
      "shield",
      "bell",
      "gift",
      "flag",
      // Last when it is none of those, so choosing one never moves the others about.
      button.icon,
    ] as DeckIcon[]),
  ];
};

function ButtonInspector({
  button,
  choices,
  rules,
  press,
  onChange,
  onClear,
  onDone,
}: {
  button: DeckButton | null;
  choices: RemoteChoices | null;
  rules: ReadonlyMap<string, RuleSteps> | null;
  /** How the panic button is set off (S-33). */
  press: RemoteState["panic"]["press"];
  onChange: (b: DeckButton) => void;
  onClear: () => void;
  onDone: () => void;
}): ReactElement {
  const ids = useId();
  if (!button)
    return (
      <section className="panel dke-inspector" aria-labelledby={`${ids}-h`}>
        <div className="panel-head">
          <h2 className="panel-title" id={`${ids}-h`}>
            Empty place
          </h2>
          <span className="spacer" />
          <button type="button" className="btn ghost sm" onClick={onDone}>
            Page settings
          </button>
        </div>
        <div className="panel-body col">
          <p className="muted">Choose an action on the left to put it here, or drag one onto any place.</p>
        </div>
      </section>
    );
  const info = remoteAction(button.action)!;
  const problem = deckButtonProblem(button);
  const set = (patch: Partial<DeckButton>): void => onChange({ ...button, ...patch });
  const icons = iconChoices(button);
  const setInput = (patch: Partial<RemoteActionInput>): void => {
    const input: RemoteActionInput = { ...button.input, ...patch };
    for (const k of Object.keys(input) as (keyof RemoteActionInput)[]) if (input[k] === undefined) delete input[k];
    onChange({ ...button, input });
  };
  const hasState =
    info.kind === "toggle" ||
    info.kind === "hold" ||
    button.action === "obs.scene" ||
    button.action.startsWith("counters.") ||
    button.action === "panic.press" ||
    button.action === "polls.end" ||
    button.action === "predictions.lock" ||
    button.action === "read-aloud.skip" ||
    (info.group === "mixer" && info.kind === "press");
  return (
    <section className="panel dke-inspector" aria-labelledby={`${ids}-h`}>
      <div className="panel-head">
        <h2 className="panel-title" id={`${ids}-h`}>
          Selected button
        </h2>
        <span className="spacer" />
        <button type="button" className="btn ghost icon sm" title="Clear this button" aria-label="Clear this button" onClick={onClear}>
          <Icon name="trash" size="sm" />
        </button>
      </div>
      <div className="panel-body col">
        <div className="field">
          <label>Does</label>
          <div className="dke-does" data-does>
            {doesText(button, choices)}
          </div>
        </div>
        <TargetFields button={button} choices={choices} setInput={setInput} onChange={onChange} />
        {problem && (
          <p className="small dke-warn" role="alert">
            {problem}
          </p>
        )}
        <div className="field">
          <label htmlFor={`${ids}-label`}>Label</label>
          <input
            id={`${ids}-label`}
            className="input"
            value={button.label}
            maxLength={DECK_LIMITS.label}
            onChange={(e) => set({ label: e.currentTarget.value || " " })}
          />
        </div>
        <div className="field">
          <span className="label" id={`${ids}-icon`}>
            Icon
          </span>
          <div className="row wrap dke-icons" role="radiogroup" aria-labelledby={`${ids}-icon`} onKeyDown={rovingKeys}>
            {icons.map((icon, i) => (
              <button
                key={icon}
                type="button"
                role="radio"
                aria-checked={button.icon === icon}
                tabIndex={rovingTab(i, icons.indexOf(button.icon))}
                aria-label={icon}
                className={button.icon === icon ? "btn icon sm on" : "btn icon sm"}
                onClick={() => set({ icon })}
              >
                <Icon name={icon as IconName} size="sm" />
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <span className="label" id={`${ids}-colour`}>
            {spell("Colour")}
          </span>
          <div className="row dke-colours" role="radiogroup" aria-labelledby={`${ids}-colour`} onKeyDown={rovingKeys}>
            {DECK_COLOURS.map((c, i) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={button.colour === c}
                tabIndex={rovingTab(i, DECK_COLOURS.indexOf(button.colour))}
                aria-label={COLOUR_WORDS[c]}
                className={`sw c-${c}${button.colour === c ? " on" : ""}`}
                onClick={() => set({ colour: c })}
              />
            ))}
          </div>
        </div>
        {info.holdFirst ? (
          <SettingRow
            title={<span data-press={press}>{press === "hold" ? "Hold it for 1 second" : "One tap sets it off"}</span>}
            text={
              <>
                {press === "hold" ? "So a slip can't set it off. " : ""}Change it on the <a href="#panic-button">Panic button</a> page.
              </>
            }
          />
        ) : (
          <SettingRow
            toggles
            title="Ask before running"
            text={info.askFirst ? "Always asks: it costs something." : "A second tap to confirm. Good for ads and raids."}
            control={(names) => (
              <Switch {...names} on={button.askFirst || info.askFirst === true} disabled={info.askFirst === true} onChange={(askFirst) => set({ askFirst })} />
            )}
          />
        )}
        {hasState && (
          <SettingRow
            toggles
            title="Show its state"
            text={
              button.action.startsWith("counters.")
                ? "Shows the count under its label."
                : info.group === "mixer" && info.kind === "press"
                  ? "Shows how loud it is under its label."
                  : "Lights up, and says so, while it is on."
            }
            control={(names) => <Switch {...names} on={button.showState} onChange={(showState) => set({ showState })} />}
          />
        )}
        <ModsTick button={button} reason={modsReason(button, rules, choices)} onChange={onChange} />
      </div>
    </section>
  );
}

/**
 * S-22-mods: "Mods can press this", off for every button at first. A button that is never for mods can't be ticked and
 * says why; one ticked before its rule gained such a step shows unticked, as the Core leaves it off the mod's page.
 */
function ModsTick({ button, reason, onChange }: { button: DeckButton; reason: string | null; onChange: (b: DeckButton) => void }): ReactElement {
  const ticked = reason === null && button.forMods === true;
  return (
    <SettingRow
      toggles={reason === null}
      className={reason === null ? "dke-mods" : "dke-mods dke-mods-never"}
      title="Mods can press this"
      text={reason !== null ? <>{reason}</> : "It shows on the mod view. Each press is a line in Activity with the mod's name."}
      control={(names) => (
        <input
          {...names}
          type="checkbox"
          className="box"
          checked={ticked}
          disabled={reason !== null}
          onChange={(e) => {
            const { forMods: _was, ...rest } = button;
            onChange(e.currentTarget.checked ? { ...rest, forMods: true } : rest);
          }}
        />
      )}
    />
  );
}

/** What an action needs chosen: a scene, a mic, a counter, a playlist, a filter, an ad's length, a saved poll or prediction. */
function TargetFields({
  button,
  choices,
  setInput,
  onChange,
}: {
  button: DeckButton;
  choices: RemoteChoices | null;
  setInput: (patch: Partial<RemoteActionInput>) => void;
  onChange: (b: DeckButton) => void;
}): ReactElement | null {
  const ids = useId();
  const info = remoteAction(button.action)!;
  const select = (label: string, value: string, options: { value: string; label: string }[], put: (v: string) => void, none?: string): ReactElement => {
    const all =
      value && !options.some((o) => o.value === value) ? [...options, { value, label: `${targetName(button, choices) ?? value} (not found now)` }] : options;
    return (
      <div className="field">
        <label htmlFor={`${ids}-t`}>{label}</label>
        <select id={`${ids}-t`} className="select" value={value} onChange={(e) => put(e.currentTarget.value)}>
          <option value="">{none ?? "Choose one"}</option>
          {all.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </div>
    );
  };
  const target = button.input.target ?? "";
  const putTarget = (v: string): void => setInput({ target: v || undefined });
  switch (info.target) {
    case "scene":
      return select(
        "Scene",
        target,
        (choices?.scenes ?? []).map((s) => ({ value: s, label: s })),
        putTarget,
      );
    case "input":
      return select(
        "Microphone",
        target,
        (choices?.inputs ?? []).map((s) => ({ value: s, label: s })),
        putTarget,
        "OBS's first microphone",
      );
    case "counter":
      return (
        <>
          {select(
            "Counter",
            target,
            (choices?.counters ?? []).map((c) => ({ value: c.id, label: c.name })),
            putTarget,
          )}
          {button.action === "counters.set" && (
            <NumberField label="Set it to" value={button.input.value ?? 0} min={info.value!.min} max={info.value!.max} put={(value) => setInput({ value })} />
          )}
        </>
      );
    case "playlist":
      return select(
        "Playlist",
        target,
        (choices?.playlists ?? []).map((p) => ({ value: p.id, label: p.name })),
        putTarget,
      );
    case "wheel":
      return select(
        "Wheel",
        target,
        (choices?.wheels ?? []).map((w) => ({ value: w.id, label: w.name })),
        putTarget,
      );
    case "giveaway":
      return select(
        "Giveaway",
        target,
        (choices?.giveaways ?? []).map((g) => ({ value: g.id, label: g.name })),
        putTarget,
      );
    // Decision 77: one of the games, or Default.
    case "game-layout":
      return select(
        "Game",
        target,
        (choices?.gameLayouts ?? []).map((g) => ({ value: g.id, label: g.name })),
        putTarget,
        choices?.gameLayouts.length === 0 ? "Add a game on Game layouts first" : undefined,
      );
    // Decision 81: one of the mixer's sounds. The button takes its name.
    case "mixer-channel":
      return select(
        "Sound",
        target,
        (choices?.mixerChannels ?? []).map((s) => ({ value: s.id, label: s.name })),
        (v) => onChange(pointAtSound(button, v || undefined, choices)),
      );
    case "command":
      return select(
        "Command",
        target,
        (choices?.commands ?? []).map((c) => ({ value: c.id, label: `!${c.name}` })),
        putTarget,
      );
    case "rule":
      return select(
        "Rule",
        target,
        (choices?.rules ?? []).map((r) => ({ value: r.id, label: r.name })),
        putTarget,
      );
    case "animation":
      return select(
        "Effect",
        target,
        (choices?.animations ?? []).map((a) => ({ value: a.id, label: a.name })),
        putTarget,
      );
    case "widget":
      return (
        <>
          {select(
            "Widget",
            target,
            (choices?.widgets ?? []).map((w) => ({ value: w.id, label: w.name })),
            // Another widget may not be in the layout this one was kept to.
            (v) => setInput({ target: v || undefined, layout: undefined }),
          )}
          <OverlayFields button={button} choices={choices} setInput={setInput} />
        </>
      );
    case "filter":
      return (
        <>
          <TextField label="OBS source" value={button.input.source ?? ""} max={200} put={(source) => setInput({ source: source || undefined })} />
          <TextField label="Filter" value={target} max={200} put={putTarget} />
        </>
      );
    case "poll": {
      const poll = button.input.poll ?? { question: "", choices: ["", ""], seconds: 60, pointsPerVote: null };
      return (
        <div className="col dke-saved">
          <TextField label="Question" value={poll.question} max={POLL_LIMITS.question} put={(question) => setInput({ poll: { ...poll, question } })} />
          {[0, 1, 2, 3, 4].slice(0, Math.min(POLL_LIMITS.maxChoices, Math.max(2, poll.choices.length + (poll.choices.every(Boolean) ? 1 : 0)))).map((i) => (
            <TextField
              key={i}
              label={`Choice ${i + 1}`}
              value={poll.choices[i] ?? ""}
              max={POLL_LIMITS.choice}
              put={(text) => {
                const list = [...poll.choices];
                while (list.length <= i) list.push("");
                list[i] = text;
                setInput({ poll: { ...poll, choices: list } });
              }}
            />
          ))}
          <TimeField label="Voting open for" value={poll.seconds} times={POLL_TIMES} put={(seconds) => setInput({ poll: { ...poll, seconds } })} />
          <p className="small dim">One tap starts it on Twitch. End the poll with another button, or on the dashboard.</p>
        </div>
      );
    }
    case "prediction": {
      const p = button.input.prediction ?? { question: "", outcomes: ["", ""], seconds: 120 };
      return (
        <div className="col dke-saved">
          <TextField label="Question" value={p.question} max={PREDICTION_LIMITS.question} put={(question) => setInput({ prediction: { ...p, question } })} />
          {[0, 1].map((i) => (
            <TextField
              key={i}
              label={`Outcome ${i + 1}`}
              value={p.outcomes[i] ?? ""}
              max={PREDICTION_LIMITS.outcome}
              put={(text) => {
                const list = [...p.outcomes];
                while (list.length <= i) list.push("");
                list[i] = text;
                setInput({ prediction: { ...p, outcomes: list } });
              }}
            />
          ))}
          <TimeField
            label="Viewers can predict for"
            value={p.seconds}
            times={PREDICTION_TIMES}
            put={(seconds) => setInput({ prediction: { ...p, seconds } })}
          />
          <p className="small dim">Picking the winner stays on the dashboard, where you can see the outcomes: it pays out points and can't be undone.</p>
        </div>
      );
    }
    default:
      if (button.action === "overlay.whole") return <OverlayFields button={button} choices={choices} setInput={setInput} />;
      if (button.action === "twitch.ad")
        return select(
          "Ad length",
          String(button.input.value ?? 90),
          AD_LENGTHS.map((s) => ({ value: String(s), label: `${s} seconds` })),
          (v) => setInput({ value: v ? Number(v) : 90 }),
          "90 seconds",
        );
      if (button.action === "giveaways.raffle")
        return (
          <OptionalNumberField
            label={info.value!.label}
            value={button.input.value}
            min={info.value!.min}
            max={info.value!.max}
            blank={info.value!.blank ?? ""}
            put={(value) => setInput({ value })}
          />
        );
      if (button.action === "chat.slow")
        return <NumberField label="Seconds between messages" value={button.input.value ?? 10} min={3} max={120} put={(value) => setInput({ value })} />;
      return null;
  }
}

/** How long an overlay button's change lasts before it is put back; none means it stays. */
const BACK_AFTER = [5, 10, 15, 30, 60, 120, 300, 600];

/**
 * Decision record 48: which layout a widget button changes, what each press does (show, hide or
 * switch), and whether it puts things back after a while. The same for the whole overlay's button.
 */
function OverlayFields({
  button,
  choices,
  setInput,
}: {
  button: DeckButton;
  choices: RemoteChoices | null;
  setInput: (patch: Partial<RemoteActionInput>) => void;
}): ReactElement {
  const ids = useId();
  const widget = button.action === "overlay.widget";
  const has = choices?.widgets.find((w) => w.id === button.input.target)?.layouts ?? [];
  const layouts = (choices?.layouts ?? []).filter((l) => has.includes(l.id));
  const layout = button.input.layout ?? "";
  const does = button.input.show === undefined ? "" : String(button.input.show);
  const back = button.input.value;
  const times = back === undefined || BACK_AFTER.includes(back) ? BACK_AFTER : [...BACK_AFTER, back].sort((a, b) => a - b);
  return (
    <>
      {widget && (
        <div className="field">
          <label htmlFor={`${ids}-layout`}>In</label>
          <select id={`${ids}-layout`} className="select" value={layout} onChange={(e) => setInput({ layout: e.currentTarget.value || undefined })}>
            <option value="">Every layout that has it</option>
            {layouts.map((l) => (
              <option key={l.id} value={l.id}>
                Only {l.name}
              </option>
            ))}
            {layout && !layouts.some((l) => l.id === layout) && <option value={layout}>A layout that has been deleted</option>}
          </select>
        </div>
      )}
      <div className="field">
        <label htmlFor={`${ids}-does`}>Each press</label>
        <select
          id={`${ids}-does`}
          className="select"
          value={does}
          onChange={(e) => setInput({ show: e.currentTarget.value === "" ? undefined : e.currentTarget.value === "true" })}
        >
          <option value="">{widget ? "Switches it: shows it, then hides it" : "Switches it: hides it, then shows it"}</option>
          {widget ? (
            <>
              <option value="true">Shows it</option>
              <option value="false">Hides it</option>
            </>
          ) : (
            <>
              <option value="false">Hides it</option>
              <option value="true">Shows it</option>
            </>
          )}
        </select>
      </div>
      <div className="field">
        <label htmlFor={`${ids}-back`}>Then</label>
        <select
          id={`${ids}-back`}
          className="select"
          value={back === undefined ? "" : String(back)}
          onChange={(e) => setInput({ value: e.currentTarget.value ? Number(e.currentTarget.value) : undefined })}
        >
          <option value="">It stays as it is left</option>
          {times.map((s) => (
            <option key={s} value={s}>
              Puts it back after {secondsWords(s)}
            </option>
          ))}
        </select>
      </div>
    </>
  );
}

function TextField({ label, value, max, put }: { label: string; value: string; max: number; put: (v: string) => void }): ReactElement {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} className="input" value={value} maxLength={max} onChange={(e) => put(e.currentTarget.value)} />
    </div>
  );
}

function NumberField({ label, value, min, max, put }: { label: string; value: number; min: number; max: number; put: (v: number) => void }): ReactElement {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        className="input num"
        type="number"
        value={value}
        min={min}
        max={max}
        onChange={(e) => {
          const n = Number(e.currentTarget.value);
          if (Number.isFinite(n)) put(Math.round(n));
        }}
      />
    </div>
  );
}

/** A number that may be left empty (the raffle's pot: empty is the raffle's own). */
function OptionalNumberField({
  label,
  value,
  min,
  max,
  blank,
  put,
}: {
  label: string;
  value: number | undefined;
  min: number;
  max: number;
  blank: string;
  put: (v: number | undefined) => void;
}): ReactElement {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>
        {label} <span className="dim">(optional)</span>
      </label>
      <input
        id={id}
        className="input num"
        type="number"
        value={value ?? ""}
        min={min}
        max={max}
        aria-describedby={`${id}-help`}
        onChange={(e) => {
          const raw = e.currentTarget.value.trim();
          if (raw === "") return put(undefined);
          const n = Number(raw);
          if (Number.isFinite(n)) put(Math.min(max, Math.max(min, Math.round(n))));
        }}
      />
      <span id={`${id}-help`} className="small muted">
        {value === undefined ? blank : "Left empty, it is the raffle's own pot."}
      </span>
    </div>
  );
}

function TimeField({ label, value, times, put }: { label: string; value: number; times: readonly number[]; put: (v: number) => void }): ReactElement {
  const id = useId();
  const all = times.includes(value) ? times : [...times, value].sort((a, b) => a - b);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} className="select" value={String(value)} onChange={(e) => put(Number(e.currentTarget.value))}>
        {all.map((s) => (
          <option key={s} value={s}>
            {secondsWords(s)}
          </option>
        ))}
      </select>
    </div>
  );
}

function PageInspector({
  layout,
  page,
  index,
  onChange,
  onMove,
  onRemove,
}: {
  layout: DeckLayout;
  page: DeckPage;
  index: number;
  onChange: (p: DeckPage) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}): ReactElement {
  const ids = useId();
  const toggle = (key: "tiles" | "scenes" | "sliders", title: string, text: string): ReactElement => (
    <SettingRow
      toggles
      title={title}
      text={text}
      control={(names) => <Switch {...names} on={page[key]} onChange={(on) => onChange({ ...page, [key]: on })} />}
    />
  );
  return (
    <section className="panel dke-inspector" aria-labelledby={`${ids}-h`}>
      <div className="panel-head">
        <h2 className="panel-title" id={`${ids}-h`}>
          This page
        </h2>
      </div>
      <div className="panel-body col">
        <div className="field">
          <label htmlFor={`${ids}-name`}>Name</label>
          <input
            id={`${ids}-name`}
            className="input"
            value={page.name}
            maxLength={DECK_LIMITS.pageName}
            onChange={(e) => onChange({ ...page, name: e.currentTarget.value || " " })}
          />
        </div>
        <p className="small muted">{KIND_WORDS[page.kind]}.</p>
        {page.kind === "buttons" ? (
          <>
            <p className="small muted">Click a place in the preview to choose what it does.</p>
            {toggle("tiles", "Next ad and what is playing", "Two tiles above the buttons.")}
            {toggle("scenes", "OBS scenes", "Your scenes and the mic above the buttons, following OBS.")}
            {toggle("sliders", "Volume sliders", "Stream and Listen, under the buttons.")}
          </>
        ) : (
          <p className="small muted">
            {page.kind === "music" ? "It follows the music player: nothing to arrange." : "It follows OBS: new scenes appear by themselves."}
          </p>
        )}
        <div className="row wrap">
          <button type="button" className="btn sm ghost" disabled={index === 0} onClick={() => onMove(-1)}>
            <Icon name="left" size="sm" /> Move left
          </button>
          <button type="button" className="btn sm ghost" disabled={index === layout.pages.length - 1} onClick={() => onMove(1)}>
            Move right <Icon name="right" size="sm" />
          </button>
          <span className="spacer" />
          <button type="button" className="btn sm danger" disabled={layout.pages.length <= 1} onClick={onRemove}>
            Remove page
          </button>
        </div>
      </div>
    </section>
  );
}
