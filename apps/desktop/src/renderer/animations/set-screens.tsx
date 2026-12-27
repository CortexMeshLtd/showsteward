/**
 * The streamer's own alert sets (mock-ups S-A15 and S-A16, docs/v2/mockups/animation.html).
 *
 *   S-A15 New alert set (#animations/new-set): a name, a look (ShowSteward's colours and the built-in
 *         fonts, animation-look.ts), what each animation starts from (a card in that look, or blank),
 *         the stage size and which alerts get one. "Create set" makes them all in the Core
 *         (`animationSets.create`) and opens the set.
 *   S-A16 A set of your own (#animations/set/<id>): the set's animation for each alert, each with
 *         Preview, Edit and a "..." menu (use another of mine, leave the alert empty); an empty alert
 *         has "Make one" and "Use one of mine…". The set's own "..." menu has Rename set and Delete
 *         set, and "Use whole set" gives every alert this set at once (`alerts.useSet`). Edit opens
 *         the editor, whose Done comes back here, to the card just edited (package-state.ts).
 */
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactElement } from "react";
import {
  ALERT_SET_SLOT_LABELS,
  ALERT_TYPE_KEYS,
  alertSetStarterDocument,
  ANIMATION_SET_LIMITS,
  BUILT_IN_FONTS,
  MARQUEE_THEME_COLOURS,
  SET_PALETTES,
  TEMPLATE_STAGES,
  type AlertSetSlot,
  type AlertTypeKey,
  type AnimationEntry,
  type AnimationSet,
  type AnimationSetLook,
  type BuiltInFontId,
  type SetStart,
} from "@showsteward/protocol";
import { Chip, EmptyState, Segmented, useToaster, spell, spelt } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { seconds } from "./animations-format.js";
import { PreviewDrawer, type AnimationsData, type Shown } from "./animations-view.js";
import { useWholeSet } from "./editor/triggers/use-whole-set.js";
import { fetchDocument, LibraryThumb, useDocument } from "./library-stage.js";
import { ChooseMineDialog, MoreMenu, useOwnAnimationActions } from "./own-actions.js";
import { openLibraryOn, takeEditedCard } from "./package-state.js";
import { useSetActions } from "./set-actions.js";
import { alertsUsing, lookStyle, lookWords, membersOf, setRoute } from "./sets-format.js";
import { newAnimationId } from "./templates-format.js";

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** S-A15's palette cards' thumbnail colouring, as the mock-up draws them. */
const PALETTE_THUMB: Readonly<Record<string, string>> = { theme: "th-set-theme", marquee: "th-mq", clean: "th-cl", neon: "th-ne", cosy: "th-co" };

/** S-A15 New alert set. */
export function NewSetView({ library }: { library: AnimationsData }): ReactElement {
  const bridge = useBridge();
  const ids = useId();
  const [name, setName] = useState("My alert set");
  const [palette, setPalette] = useState("marquee");
  const [headingFont, setHeadingFont] = useState<BuiltInFontId>("bungee");
  const [textFont, setTextFont] = useState<BuiltInFontId>("nunito");
  const [start, setStart] = useState<SetStart>("card");
  const [stage, setStage] = useState(0);
  const [alerts, setAlerts] = useState<ReadonlySet<AlertTypeKey>>(() => new Set(ALERT_TYPE_KEYS));
  const [creating, setCreating] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const problemEl = useRef<HTMLParagraphElement>(null);

  const lookFor = (id: string): AnimationSetLook => {
    const colours = SET_PALETTES.find((p) => p.id === id)?.colours ?? null;
    return { colours: colours ? { ...colours } : null, headingFont, textFont };
  };
  const full = library.state.kind === "ready" && (library.state.list.ownSets?.length ?? 0) >= ANIMATION_SET_LIMITS.maxOwnSets;

  const fail = (text: string): void => {
    setProblem(text);
    requestAnimationFrame(() => problemEl.current?.focus());
  };
  const create = async (): Promise<void> => {
    if (creating) return;
    setProblem(null);
    if (!name.trim()) return fail("Give the set a name.");
    if (alerts.size === 0) return fail("Tick at least one alert.");
    setCreating(true);
    try {
      const made = await bridge.request("animationSets.create", {
        name: name.trim().slice(0, ANIMATION_SET_LIMITS.maxNameLength),
        look: lookFor(palette),
        start,
        stage: TEMPLATE_STAGES[stage]!,
        alerts: ALERT_TYPE_KEYS.filter((a) => alerts.has(a)),
      });
      await library.load();
      location.hash = setRoute(made.id);
    } catch (err) {
      fail(messageOf(err));
    } finally {
      setCreating(false);
    }
  };

  const toggle = (alert: AlertTypeKey, on: boolean): void =>
    setAlerts((now) => {
      const next = new Set(now);
      if (on) next.add(alert);
      else next.delete(alert);
      return next;
    });

  return (
    <div className="as">
      <header className="as-bar">
        <div className="crumbs">
          Studio / Look / <a href="#animations">Animations</a> / <b>New alert set</b>
        </div>
      </header>
      <div className="as-body">
        <div className="content set-new">
          <div className="content-head">
            <div>
              <h1>New alert set</h1>
              <p>One animation for each alert, all in one look. You can change every one of them in the editor afterwards.</p>
            </div>
          </div>
          <div className="sec">
            <h4 aria-level={2} id={`${ids}-colours`}>
              {spell("Colours")}
            </h4>
            <div className="grid pals" role="group" aria-labelledby={`${ids}-colours`}>
              {SET_PALETTES.map((p) => (
                <PaletteCard
                  key={p.id}
                  id={p.id}
                  name={p.id === "theme" ? "Match my overlay theme" : p.name}
                  note={p.id === "theme" ? "Changes with your theme." : undefined}
                  look={lookFor(p.id)}
                  on={p.id === palette}
                  onPick={() => setPalette(p.id)}
                />
              ))}
            </div>
          </div>
          <div className="grid g2 set-fonts">
            <div className="field">
              <label htmlFor={`${ids}-heading`}>Name in</label>
              <select id={`${ids}-heading`} className="select" value={headingFont} onChange={(e) => setHeadingFont(e.target.value as BuiltInFontId)}>
                {BUILT_IN_FONTS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.family}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor={`${ids}-text`}>Other lines in</label>
              <select
                id={`${ids}-text`}
                className="select"
                value={textFont}
                aria-describedby={`${ids}-fonts-help`}
                onChange={(e) => setTextFont(e.target.value as BuiltInFontId)}
              >
                {BUILT_IN_FONTS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.family}
                  </option>
                ))}
              </select>
              <span className="help" id={`${ids}-fonts-help`}>
                Built-in fonts look the same on every computer and in OBS.
              </span>
            </div>
          </div>
          <div className="sec set-start">
            <h4 aria-level={2} id={`${ids}-start`}>
              Start each animation from
            </h4>
            <div className="grid g2" role="group" aria-labelledby={`${ids}-start`}>
              <button
                type="button"
                className={start === "card" ? "card pick acard on" : "card pick acard"}
                aria-pressed={start === "card"}
                onClick={() => setStart("card")}
              >
                <b>A card in this look</b>
                <span className="small muted">The alert's lines on a card, with its sound. It pops in, holds and fades.</span>
              </button>
              <button
                type="button"
                className={start === "blank" ? "card pick acard on" : "card pick acard"}
                aria-pressed={start === "blank"}
                onClick={() => setStart("blank")}
              >
                <b>Blank</b>
                <span className="small muted">An empty stage for each alert, to build yourself.</span>
              </button>
            </div>
          </div>
        </div>
        <aside className="pane r set-pane" aria-labelledby={`${ids}-title`}>
          <div className="pane-h">
            <h3 aria-level={2} id={`${ids}-title`} className="truncate">
              {name.trim() || "New alert set"}
            </h3>
          </div>
          <form
            className="pane-b grow"
            onSubmit={(event) => {
              event.preventDefault();
              void create();
            }}
          >
            <div className="field">
              <label htmlFor={`${ids}-name`}>Name</label>
              <input
                id={`${ids}-name`}
                className="input"
                value={name}
                maxLength={ANIMATION_SET_LIMITS.maxNameLength}
                autoComplete="off"
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="field">
              <label id={`${ids}-stage`}>Stage size</label>
              <Segmented label="Stage size" value={stage} onChange={setStage} options={TEMPLATE_STAGES.map((s) => ({ label: `${s.width} × ${s.height}` }))} />
            </div>
            <fieldset className="sec set-alerts">
              <legend>
                <h4 aria-level={3}>You get an animation for</h4>
              </legend>
              <div className="col small">
                {ALERT_TYPE_KEYS.map((alert) => (
                  <label key={alert} className="check">
                    <input type="checkbox" className="box" checked={alerts.has(alert)} onChange={(e) => toggle(alert, e.target.checked)} />{" "}
                    {ALERT_SET_SLOT_LABELS[alert]}
                  </label>
                ))}
              </div>
            </fieldset>
            <span className="spacer" />
            {full && (
              <p className="small muted">You have {ANIMATION_SET_LIMITS.maxOwnSets} sets of your own, the most there can be. Delete one to make another.</p>
            )}
            <p ref={problemEl} className="error tp-problem" role="alert" tabIndex={-1}>
              {problem}
            </p>
            <div className="pane-foot" data-toasts-above="">
              <button
                type="submit"
                className="btn primary lg"
                aria-busy={creating ? "true" : undefined}
                aria-disabled={creating || full ? "true" : undefined}
                disabled={full}
              >
                {creating ? "Creating…" : "Create set"}
              </button>
              <a className="btn ghost" href="#animations">
                Cancel
              </a>
            </div>
          </form>
        </aside>
      </div>
    </div>
  );
}

/** One of S-A15's colour choices: a real card in that look, and its four colours. */
function PaletteCard({
  id,
  name,
  note,
  look,
  on,
  onPick,
}: {
  id: string;
  name: string;
  note?: string | undefined;
  look: AnimationSetLook;
  on: boolean;
  onPick: () => void;
}): ReactElement {
  const [active, setActive] = useState(false);
  const key = JSON.stringify(look);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the key stands for the look
  const doc = useMemo(() => alertSetStarterDocument("follow", "card", { id: "preview", name, look }), [key, name]);
  const colours = look.colours ?? MARQUEE_THEME_COLOURS;
  return (
    <button
      type="button"
      className={on ? "card pick acard on" : "card pick acard"}
      aria-pressed={on}
      aria-label={note ? `${name}. ${note}` : name}
      onClick={onPick}
      onPointerEnter={() => setActive(true)}
      onPointerLeave={() => setActive(false)}
    >
      <LibraryThumb doc={doc} active={active} look={PALETTE_THUMB[id]} label={spelt`${name}: a follow alert in these colours`} />
      <span className="pal" aria-hidden="true">
        {(["accent", "accent-2", "text", "card"] as const).map((role) => (
          <i key={role} style={{ background: colours[role] }} />
        ))}
      </span>
      <b>{name}</b>
      {note && <span className="small muted">{note}</span>}
    </button>
  );
}

/** The slots S-A16 shows: the ten alerts (with the catch-up), then any variation the set has. */
function shownSlots(set: AnimationSet): AlertSetSlot[] {
  const variations = (Object.keys(ALERT_SET_SLOT_LABELS) as AlertSetSlot[]).filter(
    (s) => !(ALERT_TYPE_KEYS as readonly string[]).includes(s) && set.members[s],
  );
  return [...ALERT_TYPE_KEYS, ...variations];
}

type SetDialog = { kind: "choose"; slot: AlertSetSlot };

/** S-A16 Delete set: back to the library, on Themed alert sets, where "Your sets" were. */
const leaveForSets = (): void => {
  openLibraryOn("alert-sets");
  location.hash = "#animations";
};

/** S-A16: an alert set of the streamer's own. */
export function SetView({ id, library, connection }: { id: string; library: AnimationsData; connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const list = library.state.kind === "ready" ? library.state.list : null;
  const set = list?.ownSets?.find((s) => s.id === id) ?? null;
  const ownSets = useMemo(() => list?.ownSets ?? [], [list]);
  const own = useOwnAnimationActions(ownSets, library.load);
  const [applySet, applyDialog] = useWholeSet(library.load);
  const [dialog, setDialog] = useState<SetDialog | null>(null);
  const setActions = useSetActions(list?.animations ?? [], library.load, leaveForSets);
  const [shown, setShown] = useState<Shown | null>(null);
  const [busy, setBusy] = useState(false);
  const content = useRef<HTMLDivElement>(null);

  const members = useMemo(() => (list && set ? membersOf(list, set.id) : []), [list, set]);
  const mine = useMemo(() => (list ? list.animations.filter((e) => !e.builtIn) : []), [list]);

  // Back from the editor: the card just edited in view, and its Edit focused.
  const shows = set !== null;
  useEffect(() => {
    if (!shows) return;
    const back = takeEditedCard();
    const card = back ? content.current?.querySelector<HTMLElement>(`[data-animation="${CSS.escape(back)}"]`) : null;
    if (!card) return;
    card.scrollIntoView({ block: "nearest" });
    card.querySelector<HTMLElement>("a.btn")?.focus({ preventScroll: true });
  }, [shows]);

  if (!list || !set) {
    return (
      <div className="as">
        <header className="as-bar">
          <div className="crumbs">
            Studio / Look / <a href="#animations">Animations</a>
          </div>
        </header>
        <div className="content">
          {list ? (
            <EmptyState
              icon="film"
              title="This set is not here"
              text="It may have been deleted."
              action={
                <a className="btn" href="#animations">
                  Open the library
                </a>
              }
            />
          ) : (
            <p className="muted">
              {library.state.kind === "error"
                ? "The animations could not be loaded."
                : connection === "connected"
                  ? "Loading the set…"
                  : "Waiting for ShowSteward…"}
            </p>
          )}
        </div>
      </div>
    );
  }

  const update = async (members: Partial<Record<AlertSetSlot, string | null>>, done: string): Promise<void> => {
    try {
      await bridge.request("animationSets.update", { id: set.id, members });
      await library.load();
      toaster.show({ kind: "done", title: done });
    } catch (err) {
      toaster.show({ kind: "problem", title: "The set was not changed", text: messageOf(err) });
    }
  };

  /** S-A16 "Make one": a card in the set's look for an alert that has none, in the stage size of the set's others. */
  const makeOne = async (slot: AlertTypeKey): Promise<void> => {
    if (busy) return;
    setBusy(true);
    try {
      const other = members[0];
      const stage = (other ? await fetchDocument(bridge, other) : null)?.stage ?? TEMPLATE_STAGES[0];
      const label = ALERT_SET_SLOT_LABELS[slot];
      const docId = newAnimationId(`${set.name} ${label}`, new Set(list.animations.map((a) => a.id)));
      const document = alertSetStarterDocument(slot, "card", {
        id: docId,
        name: `${set.name} · ${label}`.slice(0, 80),
        look: set.look,
        stage: { width: stage.width, height: stage.height },
      });
      const saved = await bridge.request("animations.save", { document });
      await update({ [slot]: saved.id }, `Made ${saved.name}`);
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not made", text: messageOf(err) });
    } finally {
      setBusy(false);
    }
  };

  const used = alertsUsing(members);
  const style = lookStyle(set.look) as CSSProperties;
  return (
    <div className="as lib-page">
      <header className="as-bar">
        <div className="crumbs">
          Studio / Look / <a href="#animations">Animations</a> / <b>{set.name}</b>
        </div>
        <span className="spacer" />
        <MoreMenu label={`More for ${set.name}`} items={setActions.items(set)} />
        <button type="button" className="btn primary" disabled={members.length === 0} onClick={() => void applySet(set.id, set.name, members)}>
          Use whole set
        </button>
      </header>
      {/* The preview drawer opens beside the cards, not over them (UX-140). */}
      <div className={shown ? "lib-body has-drawer" : "lib-body"}>
        <div className="content set-content" ref={content} tabIndex={-1}>
          <div className="content-head">
            <div className="grow">
              <div className="row lib-set-title">
                <h1>{set.name}</h1>
                <Chip tone="accent">Yours</Chip>
              </div>
              <p>
                {lookWords(set.look)} {used === 0 ? "Not used yet." : `In use for ${used} ${used === 1 ? "alert" : "alerts"}.`}
              </p>
            </div>
          </div>
          <div className="grid lib-grid lib-grid-own set-grid">
            {shownSlots(set).map((slot) => {
              const entry = members.find((e) => e.id === set.members[slot]);
              const label = ALERT_SET_SLOT_LABELS[slot];
              return entry ? (
                <SlotCard
                  key={slot}
                  label={label}
                  entry={entry}
                  style={style}
                  onPreview={() => setShown({ kind: "one", entry })}
                  menu={
                    <MoreMenu
                      label={`More for ${label}`}
                      items={[
                        { label: "Use another of mine…", icon: "film", onSelect: () => setDialog({ kind: "choose", slot }) },
                        { label: "Leave this alert empty", icon: "x", onSelect: () => void update({ [slot]: null }, `${label} left empty`) },
                      ]}
                    />
                  }
                />
              ) : (
                <div key={slot} className="card acard set-empty">
                  <b className="lib-name">{label}</b>
                  <span className="small muted">Nothing here yet</span>
                  <div className="row">
                    <button
                      type="button"
                      className="btn sm"
                      aria-busy={busy ? "true" : undefined}
                      aria-label={`Make one for ${label}`}
                      onClick={() => void makeOne(slot as AlertTypeKey)}
                    >
                      Make one
                    </button>
                    <button
                      type="button"
                      className="btn sm ghost"
                      aria-label={`Use one of mine for ${label}`}
                      onClick={() => setDialog({ kind: "choose", slot })}
                    >
                      Use one of mine…
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        {shown && (
          <PreviewDrawer
            shown={shown}
            list={list}
            copying={false}
            onChoose={(entry) => setShown({ ...shown, entry })}
            onDuplicate={() => undefined}
            onClose={() => setShown(null)}
            fallbackFocus={() => content.current}
            menu={own.menu(shown.entry)}
          />
        )}
      </div>
      {own.dialogs}
      {applyDialog}
      {setActions.dialogs}
      {dialog?.kind === "choose" && (
        <ChooseMineDialog
          title={`An animation for ${ALERT_SET_SLOT_LABELS[dialog.slot]}`}
          mine={mine}
          current={set.members[dialog.slot] ?? null}
          onDone={(chosen) => {
            const slot = dialog.slot;
            setDialog(null);
            if (chosen && chosen !== set.members[slot])
              void update({ [slot]: chosen }, `${ALERT_SET_SLOT_LABELS[slot]} now plays ${mine.find((m) => m.id === chosen)?.name ?? chosen}`);
          }}
        />
      )}
    </div>
  );
}

/** One alert's animation on S-A16. */
function SlotCard({
  label,
  entry,
  style,
  onPreview,
  menu,
}: {
  label: string;
  entry: AnimationEntry;
  style: CSSProperties;
  onPreview: () => void;
  menu: ReactElement;
}): ReactElement {
  const [active, setActive] = useState(false);
  const doc = useDocument(entry);
  return (
    <div className="card acard" style={style} data-animation={entry.id} onPointerEnter={() => setActive(true)} onPointerLeave={() => setActive(false)}>
      <LibraryThumb doc={doc} active={active} look="th-own" length={seconds(entry.durationMs)} label={`${entry.name}, ${seconds(entry.durationMs)}`} />
      <b className="lib-name">{label}</b>
      <span className="small muted truncate" title={entry.name}>
        {entry.name}
      </span>
      <div className="row">
        <button type="button" className="btn sm" aria-label={`Preview ${entry.name}`} onClick={onPreview}>
          Preview
        </button>
        {/* A normal button: the pink is the page's one main action, Use whole set (UX-025). */}
        <a className="btn sm" href={`#animations/${encodeURIComponent(entry.id)}`} aria-label={`Edit ${entry.name}`}>
          Edit
        </a>
        {menu}
      </div>
    </div>
  );
}
