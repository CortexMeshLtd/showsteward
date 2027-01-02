/**
 * S-46 Viewers (Studio, Viewers and games; decision records 58 and 63; was Regulars): everyone Twitch has listed in the
 * streamer's chat while live, chatting or only watching, with the streamer's note and roles, first seen, last here,
 * streams, watch time and messages. Above the list: when to be told a regular is back and who counts as one, then
 * Your roles (made, renamed, recoloured and deleted here). The list is found by name or note, filtered (All, With
 * a note, Regulars only, Never chatted, From mods, Won a giveaway (decision 68), and a role) and put in one of six orders. A note a mod wrote from
 * the mod view (decision record 64) shows under the streamer's, with the mod's name and "(mod view)" (mod-notes.tsx). The search bar and the column
 * names stay in view while the list scrolls, and the rows come 50 at a time (UX-068). A row opens their card with
 * the note ready to type (UX-131); its menu opens the card, goes to the note, changes their roles, or deletes
 * everything about them after a question. Under 1,000 px of page (the mock-up draws the wide list in a 1,360 px
 * window) the note goes under the name, a second role becomes "+1" and the order a button (app.css, a container
 * query). Everything saves as it changes, and only
 * what the Core answered is shown (lesson 1); the list follows `regulars.state` in every window. During a
 * rehearsal (D-47) the settings and deleting still work, as they are the streamer's own; notes and roles wait
 * until it ends, and the page says so.
 */
import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import {
  REGULAR_AWAY_WEEKS,
  REGULAR_STREAMS,
  REGULARS_LIMITS,
  REGULARS_ORDERS,
  type OwnRole,
  type OwnRoleShown,
  type RegularPerson,
  type RegularsList,
  type RegularsOrder,
  type RegularsSettings,
  type RegularsShow,
  type RegularWho,
} from "@showsteward/protocol";
import { autofocus, Button, Dialog, Icon, MenuButton, PageHeader, Segmented, SettingRow, Switch, useConfirm, useToaster, spell, spelt } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { useSavedText } from "../shell/saved-text.js";
import { ShowMore, usePaged, useStickyBar } from "./long-list.js";
import { ModNoteLines } from "./mod-notes.js";
import { RegularDrawer } from "./person-card.js";
import { awayLabel, deleteRoleWords, firstSeenCell, lastHereCell, moreLine, ORDER_LABELS, watchCell } from "./regulars-format.js";
import { NO_ANSWER, RoleDialog, RoleDot, RoleTicks, useGiveRole } from "./roles.js";
import { keptUnsaved, whyNot } from "../shell/why-not.js";

// S-46-mods (decision record 64): "From mods", people with a note from a mod. Decision 68 (D-09-won): "Won a giveaway", last.
const SHOWS: readonly RegularsShow[] = ["all", "note", "regulars", "never", "mods", "won"];
const SHOW_WORDS: Readonly<Record<RegularsShow, string>> = {
  all: "All",
  note: "With a note",
  regulars: "Regulars only",
  never: "Never chatted",
  mods: "From mods",
  won: "Won a giveaway",
};

const titleFocus = (): HTMLElement | null => document.getElementById("regulars-title");

export function RegularsScreen({ connection }: { connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [confirm, confirmDialog] = useConfirm();
  const state = useTopic("regulars.state");
  const offline = connection !== "connected";
  const [find, setFind] = useState("");
  const [show, setShow] = useState<RegularsShow>("all");
  const [role, setRole] = useState<string | null>(null);
  const [order, setOrder] = useState<RegularsOrder>("last");
  const [list, setList] = useState<RegularsList | null>(null);
  const [card, setCard] = useState<{ who: RegularWho; note: boolean } | null>(null);
  // The New role box: null shut, { editing: null } to make one, a role to rename or recolour it.
  // `giveTo`: made from somebody's Change their roles, so they get it.
  const [roleBox, setRoleBox] = useState<{ editing: OwnRole | null; giveTo?: RegularPerson } | null>(null);
  // S-46 "Change their roles": whose.
  const [rolesFor, setRolesFor] = useState<RegularPerson | null>(null);
  const version = state?.version ?? -1;
  const roles = state?.roles ?? [];
  const bar = useStickyBar();
  const paged = usePaged(`${find}|${show}|${role}|${order}`);

  // A role filter whose role has gone shows everyone again.
  const roleGone = role !== null && state !== null && !state.roles.some((r) => r.id === role);
  useEffect(() => {
    if (roleGone) setRole(null);
  }, [roleGone]);

  // The newest question wins: an answer to an older one is dropped.
  const asked = useRef(0);
  useEffect(() => {
    if (offline) return;
    const n = ++asked.current;
    bridge.request("regulars.list", { find, show, role: roleGone ? null : role, order }).then(
      (answer) => n === asked.current && setList(answer),
      () => undefined, // what is shown stays
    );
  }, [bridge, offline, find, show, role, roleGone, order, version]);

  // The settings as last saved: two quick changes build on each other, not on what was drawn (lesson 48).
  const settings = useRef<RegularsSettings | null>(null);
  useEffect(() => {
    if (state) settings.current = state.settings;
  }, [state]);
  const saveSettings = async (patch: Partial<RegularsSettings>): Promise<string | null> => {
    const base = settings.current ?? state?.settings ?? null;
    if (!base) return NO_ANSWER;
    const next = { ...base, ...patch };
    settings.current = next;
    try {
      const answer = await bridge.request("regulars.saveSettings", { settings: next });
      settings.current = answer.state.settings;
      return answer.ok ? null : answer.reason;
    } catch (err) {
      if (!keptUnsaved(err)) settings.current = base;
      return whyNot(err, NO_ANSWER);
    }
  };
  const change = (patch: Partial<RegularsSettings>): void =>
    void saveSettings(patch).then((problem) => problem && toaster.show({ kind: "problem", title: "Not saved", text: problem }));

  const remove = async (p: RegularPerson): Promise<void> => {
    const ok = await confirm({
      title: `Delete what you have on ${p.name}?`,
      body: "Your note, their roles, the dates, the streams, their watch time and their message count go. They start again if they chat again.",
      confirmLabel: "Delete",
      cancelLabel: "Keep it",
      tone: "danger",
    });
    if (!ok) return;
    try {
      const answer = await bridge.request("regulars.forget", { id: p.id });
      if (answer.ok) toaster.show({ kind: "done", title: `Deleted what you had on ${p.name}` });
      else toaster.show({ kind: "problem", title: "Not deleted", text: answer.reason });
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not deleted", text: whyNot(err, NO_ANSWER) });
    }
  };

  const deleteRole = async (r: OwnRoleShown): Promise<void> => {
    let use;
    try {
      use = await bridge.request("regulars.roleUse", { id: r.id });
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not deleted", text: whyNot(err, NO_ANSWER) });
      return;
    }
    const ok = await confirm({
      title: `Delete the role ${r.name}?`,
      body: deleteRoleWords(use),
      confirmLabel: "Delete",
      cancelLabel: "Keep it",
      tone: "danger",
      fallbackFocus: titleFocus,
    });
    if (!ok) return;
    try {
      const answer = await bridge.request("regulars.deleteRole", { id: r.id });
      if (answer.ok) toaster.show({ kind: "done", title: `${r.name} deleted` });
      else toaster.show({ kind: "problem", title: "Not deleted", text: answer.reason });
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not deleted", text: whyNot(err, NO_ANSWER) });
    }
  };

  const give = useGiveRole();
  const roleSaved = (made: OwnRole | null, box: { editing: OwnRole | null; giveTo?: RegularPerson }): void => {
    setRoleBox(null);
    if (!made || box.editing) return;
    const to = box.giveTo;
    if (!to) {
      toaster.show({ kind: "done", title: `${made.name} made. Give it to people from their card` });
      return;
    }
    void give(to, made.id, true).then((problem) =>
      toaster.show(
        problem
          ? { kind: "problem", title: `${made.name} made, not given`, text: problem }
          : { kind: "done", title: `${made.name} made and given to ${to.name}` },
      ),
    );
  };

  const head = (
    <PageHeader
      title="Viewers"
      headingId="regulars-title"
      lead="Everyone who has been in your chat, chatting or not: your notes and roles, and how often they come. Stored locally on this PC, and we have no access to it. Never on stream, never what anyone said, and never sent anywhere unless you let an AI assistant read it."
    />
  );
  if (!state)
    return (
      <section className="rg-page vw-page" aria-labelledby="regulars-title">
        {head}
        <p className="muted">{offline ? "Your viewers show here once ShowSteward's background service is running." : "Loading…"}</p>
      </section>
    );

  const now = Date.now();
  const people = list?.people ?? [];
  const nobody = state.all === 0;
  // A Core that doesn't count notes from mods yet leaves the number out (null).
  const counts: Readonly<Record<RegularsShow, number | null>> = {
    all: state.all,
    note: state.withNote,
    regulars: state.regulars,
    never: state.never,
    mods: state.fromMods ?? null,
    won: state.won ?? null,
  };
  const roleById = new Map(roles.map((r) => [r.id, r]));
  return (
    <section className="rg-page vw-page" aria-labelledby="regulars-title">
      {head}
      {state.rehearsal && <p className="small muted">A rehearsal is running: notes and roles can't be changed until it ends.</p>}
      <div className="page-beside">
        <div className="rg-side">
          <div className="card setting-list rg-settings">
            <SettingRow
              title="Tell me when a regular comes back"
              text="A quiet line in Activity, with your note"
              control={(names) => (
                <>
                  <select
                    className="select rg-away"
                    aria-label="How long away"
                    value={state.settings.awayWeeks}
                    disabled={offline}
                    onChange={(e) => change({ awayWeeks: Number(e.currentTarget.value) })}
                  >
                    {REGULAR_AWAY_WEEKS.map((weeks) => (
                      <option key={weeks} value={weeks}>
                        {awayLabel(weeks)}
                      </option>
                    ))}
                  </select>
                  <Switch {...names} on={state.settings.tellMe} disabled={offline} onChange={(tellMe) => change({ tellMe })} />
                </>
              )}
            />
            <StreamsSetting value={state.settings.regularAfter} disabled={offline} save={(regularAfter) => saveSettings({ regularAfter })} />
          </div>

          <div className="vw-roles">
            <div className="sec-head">
              <h2 className="sec-title">Your roles</h2>
              <Button label="New role" icon="plus" size="sm" disabled={offline} onClick={() => setRoleBox({ editing: null })} />
            </div>
            <p className="small muted vw-roles-lead">
              Labels you give people, such as Friend or Artist. They show in their card, and a command's Who can use it can pick them. Press one to rename,
              recolour or delete it.
            </p>
            <div className="card row wrap vw-roles-card">
              {roles.length === 0 ? (
                <span className="small muted">No roles yet</span>
              ) : (
                <>
                  {roles.map((r) => (
                    <MenuButton
                      key={r.id}
                      label={r.name}
                      align="left"
                      trigger={
                        <button type="button" className="chip vw-chip vw-role-btn" title={spelt`${r.name}: rename, change the colour or delete`}>
                          <RoleDot colour={r.colour} />
                          {r.name} <span className="vw-n">{r.people.toLocaleString("en-GB")}</span>
                        </button>
                      }
                      items={() => [
                        { label: "Rename", icon: "edit", onSelect: () => setRoleBox({ editing: r }) },
                        { label: spell("Change the colour"), icon: "palette", onSelect: () => setRoleBox({ editing: r }) },
                        {
                          label: "Show who has it",
                          icon: "users",
                          onSelect: () => {
                            setShow("all");
                            setRole(r.id);
                          },
                        },
                        { label: "Delete the role", icon: "trash", danger: true, onSelect: () => void deleteRole(r) },
                      ]}
                    />
                  ))}
                  <span className="small dim vw-roles-count">The number is how many people have it.</span>
                </>
              )}
            </div>
          </div>
        </div>
        <div className="page-list">
          {nobody ? (
            <div className="card small rg-nobody">
              <b>Everyone in your chat will show here</b>
              <div className="muted">
                {state.channel
                  ? "ShowSteward starts counting with your next stream: who is in your chat, how long they watch and how many messages they send. Press any name in chat to write a note now."
                  : "Sign in to Twitch on the Twitch page, and ShowSteward starts counting with your next stream."}
              </div>
            </div>
          ) : (
            <>
              <div className="row rg-tools vw-bar long-bar" ref={bar}>
                <div className="search rg-search">
                  <Icon name="search" size="sm" />
                  <input
                    className="input"
                    type="search"
                    placeholder="Find a name or note"
                    aria-label="Find a name or note"
                    maxLength={REGULARS_LIMITS.find}
                    value={find}
                    onChange={(e) => setFind(e.currentTarget.value)}
                  />
                </div>
                <Segmented
                  label="Show"
                  className="vw-shows"
                  options={SHOWS.map((s) => ({ label: counts[s] === null ? SHOW_WORDS[s] : `${SHOW_WORDS[s]} ${counts[s].toLocaleString("en-GB")}` }))}
                  value={SHOWS.indexOf(show)}
                  onChange={(i) => setShow(SHOWS[i] ?? "all")}
                />
                {roles.length > 0 && (
                  <select
                    className="select vw-role-filter"
                    aria-label="Role"
                    value={roleGone ? "" : (role ?? "")}
                    onChange={(e) => setRole(e.currentTarget.value === "" ? null : e.currentTarget.value)}
                  >
                    <option value="">Any role</option>
                    {roles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                )}
                <MenuButton
                  label="Order"
                  align="right"
                  trigger={
                    <button type="button" className="btn icon vw-sorti" aria-label={`Order: ${ORDER_LABELS[order]}`} title={`Order: ${ORDER_LABELS[order]}`}>
                      <Icon name="sort" />
                    </button>
                  }
                  items={() => REGULARS_ORDERS.map((o) => ({ label: ORDER_LABELS[o], checked: o === order, onSelect: () => setOrder(o) }))}
                />
                <select
                  className="select rg-order vw-order"
                  aria-label="Order"
                  value={order}
                  onChange={(e) => setOrder(e.currentTarget.value as RegularsOrder)}
                >
                  {REGULARS_ORDERS.map((o) => (
                    <option key={o} value={o}>
                      {ORDER_LABELS[o]}
                    </option>
                  ))}
                </select>
              </div>
              <p className="small muted vw-hint">
                <Icon name="clock" size="sm" />
                Everyone on Twitch's list of who is in your chat is here, chatting or not. Watch time is counted from that list every 5 minutes while you're
                live. Messages are counted, not kept.
              </p>
              {list && people.length === 0 ? (
                <p className="muted rg-none">
                  {find.trim()
                    ? `Nobody matches "${find.trim()}".`
                    : show === "note" && role === null
                      ? "No notes yet. Press any name in chat to write one."
                      : show === "mods" && role === null
                        ? "No notes from mods yet. A mod you allow Add notes of their own writes them from the mod view."
                        : show === "won" && role === null
                          ? "Nobody has won a giveaway yet. Winners show here once you accept them."
                          : "Nobody to show."}
                </p>
              ) : (
                <div className="rg-table-wrap long-wrap">
                  <table className="table rg-table vw-table long-head" aria-label="Viewers">
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th className="vw-c-note">Your note</th>
                        <th>Roles</th>
                        <th>First seen</th>
                        <th>Last here</th>
                        <th>Streams</th>
                        <th>Watch time</th>
                        <th>Messages</th>
                        <th>
                          <span className="sr-only">More</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {people.slice(0, paged.shown).map((p) => {
                        const theirs = p.roles.map((id) => roleById.get(id)).filter((r): r is OwnRoleShown => r !== undefined);
                        const note = p.note ? p.note : null;
                        return (
                          <tr
                            key={p.id}
                            className="rg-row"
                            // UX-131: a click anywhere on the row opens the card with the note ready; the name is the keyboard's way.
                            onClick={(event) => !(event.target as Element).closest("button, a, input, select, [role=menu]") && setCard({ who: p, note: true })}
                          >
                            <td>
                              <button
                                type="button"
                                className="rg-open hit"
                                title="Open their card, ready to change the note"
                                onClick={() => setCard({ who: p, note: true })}
                              >
                                {p.name}
                              </button>
                              <span className={note ? "vw-nt" : "vw-nt dim"}>{note ?? "No note"}</span>
                              {p.modNotes && p.modNotes.length > 0 && (
                                <div className="vw-nt vw-nt-mods">
                                  <ModNoteLines notes={p.modNotes} />
                                </div>
                              )}
                            </td>
                            <td className="rg-note-cell vw-c-note" title={note ?? undefined}>
                              {note ?? <span className="dim">No note</span>}
                              <ModNoteLines notes={p.modNotes} />
                            </td>
                            <td>
                              {theirs.length === 0 ? (
                                <span className="dim">None</span>
                              ) : (
                                <div className="vw-rls">
                                  {theirs.map((r, i) => (
                                    <span key={r.id} className={i === 0 ? "chip vw-chip" : "chip vw-chip vw-more-role"}>
                                      <RoleDot colour={r.colour} />
                                      {r.name}
                                    </span>
                                  ))}
                                  {theirs.length > 1 && (
                                    <span
                                      className="chip vw-chip vw-plus"
                                      title={theirs
                                        .slice(1)
                                        .map((r) => r.name)
                                        .join(", ")}
                                    >
                                      +{theirs.length - 1}
                                    </span>
                                  )}
                                </div>
                              )}
                            </td>
                            <td className="rg-date" title={p.before ? "Here before ShowSteward started keeping dates" : undefined}>
                              {firstSeenCell(p, now)}
                            </td>
                            <td className="rg-date">{lastHereCell(p, now)}</td>
                            <td className="num">{p.streams.toLocaleString("en-GB")}</td>
                            <td className="num vw-num">{watchCell(p.watchMinutes)}</td>
                            {p.firstChat === null && p.messages === 0 ? (
                              <td className="num vw-num dim" title="Never chatted">
                                0
                              </td>
                            ) : (
                              <td className="num vw-num">{p.messages.toLocaleString("en-GB")}</td>
                            )}
                            <td>
                              <MenuButton
                                label={`More about ${p.name}`}
                                align="right"
                                trigger={
                                  <button type="button" className="btn ghost icon sm" aria-label={`More about ${p.name}`} title="More">
                                    <Icon name="more" size="sm" />
                                  </button>
                                }
                                items={() => [
                                  { label: "Open their card", icon: "user", onSelect: () => setCard({ who: p, note: false }) },
                                  { label: "Change the note", icon: "edit", onSelect: () => setCard({ who: p, note: true }) },
                                  { label: "Change their roles", icon: "tag", onSelect: () => setRolesFor(p) },
                                  { label: "Delete everything about them", icon: "trash", danger: true, onSelect: () => void remove(p) },
                                ]}
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              {list && people.length > 0 && <ShowMore shown={paged.shown} here={people.length} of={list.found} more={paged.more} />}
              {list && paged.shown >= people.length && moreLine(people.length, list.found) && (
                <p className="small dim">{moreLine(people.length, list.found)}</p>
              )}
            </>
          )}
        </div>
      </div>
      {card && (
        <RegularDrawer key={`${card.who.id}-${card.note}`} who={card.who} focusNote={card.note} onClose={() => setCard(null)} fallbackFocus={titleFocus} />
      )}
      {rolesFor && (
        <ChangeRolesDialog
          person={rolesFor}
          roles={roles}
          onDone={(makeOne) => {
            setRolesFor(null);
            if (makeOne) setRoleBox({ editing: null, giveTo: rolesFor });
          }}
        />
      )}
      {roleBox && (
        <RoleDialog
          key={roleBox.editing?.id ?? "new"}
          roles={roles}
          editing={roleBox.editing}
          fallbackFocus={titleFocus}
          onDone={(made) => roleSaved(made, roleBox)}
        />
      )}
      {confirmDialog}
    </section>
  );
}

/**
 * S-46 "Change their roles": the same list as D-09's Add a role, in a box over the page. Each press gives or takes
 * one role at once; the tick follows the Core's answer. "New role…" closes it and opens the New role box.
 */
function ChangeRolesDialog({
  person,
  roles,
  onDone,
}: {
  person: RegularPerson;
  roles: readonly OwnRoleShown[];
  onDone: (makeOne: boolean) => void;
}): ReactElement {
  const give = useGiveRole();
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const makeOne = useRef(false);
  const [has, setHas] = useState<readonly string[]>(person.roles);
  const [problem, setProblem] = useState<string | null>(null);
  const toggle = (role: string, on: boolean): void => {
    setProblem(null);
    void give(person, role, on).then((why) => {
      if (why) setProblem(why);
      else setHas((now) => (on ? (now.includes(role) ? now : [...now, role]) : now.filter((r) => r !== role)));
    });
  };
  return (
    <Dialog ref={dialog} labelledBy={`${id}-title`} onClose={() => onDone(makeOne.current)} fallbackFocus={titleFocus}>
      <div className="col own-dialog">
        <h2 id={`${id}-title`}>{person.name}'s roles</h2>
        <div className="menu vw-ticks vw-ticks-box" role="group" aria-labelledby={`${id}-title`}>
          <RoleTicks
            roles={roles}
            has={has}
            onToggle={toggle}
            onNew={() => {
              makeOne.current = true;
              dialog.current?.close("new");
            }}
          />
        </div>
        {problem && (
          <span className="small rg-error" role="alert">
            {problem}
          </span>
        )}
        <div className="row end">
          <button type="button" className="btn primary" ref={autofocus} onClick={() => dialog.current?.close("done")}>
            Done
          </button>
        </div>
      </div>
    </Dialog>
  );
}

/** S-46 "Who is a regular": a number of streams, saved on Enter and when its box is left. */
function StreamsSetting({ value, disabled, save }: { value: number; disabled: boolean; save: (n: number) => Promise<string | null> }): ReactElement {
  const box = useSavedText(
    String(value),
    (text) => {
      const n = Number(text.trim());
      if (!/^\d+$/.test(text.trim()) || n < REGULAR_STREAMS.min || n > REGULAR_STREAMS.max)
        return Promise.resolve(`Write a number from ${REGULAR_STREAMS.min} to ${REGULAR_STREAMS.max}.`);
      return save(n);
    },
    "who is a regular",
  );
  return (
    <SettingRow
      title="Who is a regular"
      text={
        <>
          Anyone who chatted in at least this many streams
          {box.error && (
            <span className="rg-error" role="alert">
              {box.error}
            </span>
          )}
        </>
      }
      control={
        <span className="row rg-streams">
          <input
            className="input num"
            inputMode="numeric"
            aria-label="Streams"
            disabled={disabled}
            aria-invalid={box.error ? "true" : undefined}
            {...box.bind}
          />
          <span className="muted small">streams</span>
        </span>
      }
    />
  );
}
