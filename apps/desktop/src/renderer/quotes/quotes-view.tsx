/**
 * S-52 Quotes (Studio, Alerts and chat; decision record 63), built to the approved mock-up (docs/v2/mockups/studio.html, S-52).
 *
 * The quote book: find, add by hand, change a quote in its row (a double click, or Change it in its menu), delete
 * after a question, close the gaps in the numbers after a question, and save every quote as a CSV file. Then what
 * chat can type, who can add and who can bring quotes up, the wait, the other names, and what it says. Changing and
 * deleting happen here only, never from chat. The list follows `quotes.state` in every window; the settings save as
 * they change, the words when their box is left (lesson 48: two quick changes build on each other).
 *
 * "Or anyone with" under Who can add quotes picks the streamer's own roles (Viewers, S-46): they widen who can add.
 * Each Twitch channel has its own quote book (lesson 41); with nobody signed in, a note says whose book it is.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactElement } from "react";
import {
  QUOTE_LEVELS,
  QUOTE_STARTING_REPLIES,
  QUOTE_VARIABLES,
  quoteDate,
  QUOTES_LIMITS,
  QUOTES_ORDERS,
  type QuoteReply,
  type QuoteSettings,
  type QuotesList,
  type QuotesOrder,
  type QuotesResult,
  type QuotesState,
  type QuoteView,
} from "@showsteward/protocol";
import {
  Badge,
  Banner,
  Button,
  Dialog,
  Icon,
  InsertChips,
  MenuButton,
  PageHeader,
  Segmented,
  SettingRow,
  Switch,
  useConfirm,
  useToaster,
} from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { copyText } from "../app-pages/app-pages-data.js";
import { useBridge, useTopic } from "../bridge.js";
import { askChoices, whoCanCell } from "../commands/builtin-format.js";
import { ErrorLine, invalidProps } from "../commands/commands-ui.js";
import { OwnRolesPicker, pickedRoleNames, useOwnRoles } from "../commands/own-roles.js";
import { usePaged, useStickyBar, PAGE_ROWS } from "../regulars/long-list.js";
import { sourceName } from "../settings-import/import-format.js";
import { useSavedText } from "../shell/saved-text.js";
import {
  channelNote,
  closeGapsBody,
  closeGapsButton,
  countLine,
  DATE_PROBLEM,
  dateFromBox,
  importedBanner,
  ORDER_LABELS,
  quotedWords,
  rolesTail,
  shownLine,
  subLine,
  VARIABLE_HELP,
} from "./quotes-format.js";
import { keptUnsaved, whyNot } from "../shell/why-not.js";

const NO_ANSWER = "ShowSteward's background service did not answer. Try again.";
const LEVELS = askChoices().filter((c) => (QUOTE_LEVELS as readonly string[]).includes(c.value));

/** "VIPs, mods and you", with the badges as drawn. */
function WhoCan({ level }: { level: string }): ReactElement {
  const cell = whoCanCell(level);
  return (
    <>
      {cell.badges.map((b, i) => (
        <span key={b}>
          {i > 0 && ", "}
          <Badge kind={b}>{b === "sub" ? "Subs" : b === "vip" ? "VIPs" : "mods"}</Badge>
        </span>
      ))}
      {cell.words}
    </>
  );
}

export function QuotesScreen({ connection }: { connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [confirm, confirmDialog] = useConfirm();
  const state = useTopic("quotes.state");
  const offline = connection !== "connected";
  const [find, setFind] = useState("");
  const [order, setOrder] = useState<QuotesOrder>("newest");
  const [list, setList] = useState<QuotesList | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const version = state?.version ?? -1;
  const bar = useStickyBar();
  const paged = usePaged(`${find}|${order}`);

  // The newest question wins: an answer to an older one is dropped.
  const asked = useRef(0);
  useEffect(() => {
    if (offline) return;
    const n = ++asked.current;
    bridge.request("quotes.list", { find, order, limit: paged.shown }).then(
      (answer) => n === asked.current && setList(answer),
      () => undefined, // what is shown stays
    );
  }, [bridge, offline, find, order, paged.shown, version]);

  // The settings as last saved: two quick changes build on each other, not on what was drawn (lesson 48).
  const settings = useRef<QuoteSettings | null>(null);
  useEffect(() => {
    if (state) settings.current = state.settings;
  }, [state]);
  const saveSettings = async (patch: Partial<QuoteSettings>): Promise<string | null> => {
    const base = settings.current ?? state?.settings ?? null;
    if (!base) return NO_ANSWER;
    const next = { ...base, ...patch, replies: { ...base.replies, ...patch.replies } };
    settings.current = next;
    try {
      const answer = await bridge.request("quotes.saveSettings", { settings: next });
      settings.current = answer.state.settings;
      return answer.ok ? null : answer.reason;
    } catch (err) {
      if (!keptUnsaved(err)) settings.current = base;
      return whyNot(err, NO_ANSWER);
    }
  };
  const change = (patch: Partial<QuoteSettings>): void =>
    void saveSettings(patch).then((problem) => problem && toaster.show({ kind: "problem", title: "Not saved", text: problem }));

  /** Asks the Core; the toast says what went wrong. True when done. */
  const run = async (ask: () => Promise<QuotesResult>, problemTitle: string, done?: (result: QuotesResult & { ok: true }) => string): Promise<boolean> => {
    try {
      const result = await ask();
      if (!result.ok) {
        toaster.show({ kind: "problem", title: problemTitle, text: result.reason });
        return false;
      }
      if (done) toaster.show({ kind: "done", title: done(result) });
      return true;
    } catch (err) {
      toaster.show({ kind: "problem", title: problemTitle, text: whyNot(err, NO_ANSWER) });
      return false;
    }
  };

  const focusMore = (id: number): void => {
    requestAnimationFrame(() => (document.querySelector<HTMLElement>(`[data-quote-more="${id}"]`) ?? document.getElementById("quotes-title"))?.focus());
  };

  const remove = async (q: QuoteView): Promise<void> => {
    const ok = await confirm({
      title: `Delete quote ${q.id}?`,
      body: `${quotedWords(q.text)} The other quotes keep their numbers, so ${q.id} becomes a gap until you close the gaps.`,
      confirmLabel: "Delete",
      cancelLabel: "Keep it",
      tone: "danger",
      fallbackFocus: () => document.getElementById("quotes-title"),
    });
    if (ok)
      await run(
        () => bridge.request("quotes.remove", { id: q.id }),
        "Not deleted",
        () => `Quote ${q.id} deleted`,
      );
  };

  const closeGaps = async (s: QuotesState): Promise<void> => {
    const ok = await confirm({
      title: "Close the gaps in the numbers?",
      body: closeGapsBody(s),
      confirmLabel: "Close the gaps",
      cancelLabel: "Keep the numbers",
      tone: "primary",
    });
    if (!ok) return;
    try {
      await run(
        () => bridge.request("quotes.closeGaps", {}),
        "The gaps were not closed",
        () => `Quotes numbered 1 to ${s.count}`,
      );
    } finally {
      // A row opened while they were renumbered has another quote's number now (QUOTE5-1).
      setEditing(null);
    }
  };

  const saveCsv = async (): Promise<void> => {
    setSaving(true);
    try {
      const saved = await bridge.appPages.saveQuotes();
      if (saved) toaster.show({ kind: "done", title: `Saved ${saved.name} to ${saved.folder}` });
    } catch (err) {
      toaster.show({ kind: "problem", title: "The quotes were not saved", text: whyNot(err, NO_ANSWER) });
    } finally {
      setSaving(false);
    }
  };

  const head = (actions?: ReactElement): ReactElement => (
    <PageHeader
      title="Quotes"
      headingId="quotes-title"
      lead="Your quote book. Chat can add quotes and bring them back up; changing and deleting them happen here."
      actions={actions}
    />
  );
  if (!state)
    return (
      <section className="qt-page" aria-labelledby="quotes-title">
        {head()}
        <p className="muted">{offline ? "Your quotes show here once ShowSteward's background service is running." : "Loading…"}</p>
      </section>
    );

  const quotes = list?.quotes ?? [];
  const found = list?.found ?? 0;
  const s = state.settings;
  const banner = state.imported ? importedBanner(state.imported, state.next, sourceName(state.imported.source)) : null;
  const whose = channelNote(state.channel, "quotes");
  const gapsButton = closeGapsButton(state, editing);
  return (
    <section className="qt-page" aria-labelledby="quotes-title">
      {head(
        <>
          <Button label="Save as CSV" icon="download" busy={saving} disabled={offline || state.count === 0} onClick={() => void saveCsv()} />
          <Button
            label={gapsButton.label}
            icon="sort"
            disabled={offline || gapsButton.disabled}
            title={gapsButton.why ?? undefined}
            onClick={() => void closeGaps(state)}
          />
          <Button label="Add a quote" icon="plus" variant="primary" disabled={offline} onClick={() => setAdding(true)} />
          <Switch label="Quote commands on" words on={s.on} disabled={offline} onChange={(on) => change({ on })} />
        </>,
      )}
      <div className="page-beside">
        <div className="page-list">
          {whose && (
            <Banner
              tone="info"
              icon="tv"
              className="qt-whose"
              title={whose.title}
              text={whose.text}
              asWritten
              actions={
                <a className="btn sm" href="#twitch">
                  Sign in
                </a>
              }
            />
          )}
          {banner && (
            <Banner
              tone="info"
              icon="package"
              className="qt-banner"
              title={banner.title}
              text={banner.text}
              asWritten
              actions={
                <a className="btn sm ghost" href="#import-export/last">
                  What came across
                </a>
              }
            />
          )}

          {state.count === 0 ? (
            <div className="card qt-empty">
              <div className="row">
                <Icon name="quote" size="lg" />
                <div className="grow">
                  <b>Your quote book is empty</b>
                  <div className="small muted">Add the first one here, or let chat add them with !quote add.</div>
                </div>
              </div>
              <div className="row qt-empty-actions">
                <a className="btn sm" href="#import-export/firebot/quotes">
                  Bring them from Firebot
                </a>
                <Button label="Add one" size="sm" variant="primary" disabled={offline} onClick={() => setAdding(true)} />
              </div>
            </div>
          ) : (
            <div className="qt-list">
              <div className="row qt-tools long-bar" ref={bar}>
                <div className="search qt-search">
                  <Icon name="search" size="sm" />
                  <input
                    className="input"
                    type="search"
                    placeholder="Find words, a name or a game"
                    aria-label="Find words, a name or a game"
                    maxLength={QUOTES_LIMITS.find}
                    value={find}
                    onChange={(e) => setFind(e.currentTarget.value)}
                  />
                </div>
                <span className="small muted">{countLine(state)}</span>
                <span className="spacer" />
                <select className="select qt-order" aria-label="Order" value={order} onChange={(e) => setOrder(e.currentTarget.value as QuotesOrder)}>
                  {QUOTES_ORDERS.map((o) => (
                    <option key={o} value={o}>
                      {ORDER_LABELS[o]}
                    </option>
                  ))}
                </select>
              </div>
              {list && quotes.length === 0 ? (
                <p className="muted qt-none">{`No quote has "${find.trim()}" in its words, name or game.`}</p>
              ) : (
                <div className="panel qt-wrap long-wrap">
                  <table className="table qt-table long-head">
                    <thead>
                      <tr>
                        <th className="qt-c-no">No.</th>
                        <th>The words</th>
                        <th className="qt-c-by">Who said it</th>
                        <th className="qt-c-game qt-by2">Game</th>
                        <th className="qt-c-date">Date</th>
                        <th className="qt-c-added qt-by2">Added by</th>
                        <th className="qt-c-more">
                          <span className="sr-only">More</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {quotes.map((q) =>
                        editing === q.id ? (
                          <EditRow
                            key={q.id}
                            quote={q}
                            onDone={() => {
                              setEditing(null);
                              focusMore(q.id);
                            }}
                          />
                        ) : (
                          <tr
                            key={q.id}
                            className="qt-row"
                            tabIndex={-1}
                            title="Double-click to change it"
                            onDoubleClick={(event) => !(event.target as Element).closest("button, a, input, select") && setEditing(q.id)}
                            onKeyDown={(event) => {
                              if (event.key === "Enter" && event.target === event.currentTarget) {
                                event.preventDefault();
                                setEditing(q.id);
                              }
                            }}
                          >
                            <td className="qt-no">{q.id}</td>
                            <td className="qt-w">
                              <span>{quotedWords(q.text)}</span>
                            </td>
                            <td>
                              {q.by}
                              <span className="qt-sub2">{subLine(q)}</span>
                            </td>
                            <td className="qt-by2">{q.game}</td>
                            <td>{quoteDate(q.at)}</td>
                            <td className="qt-by2">{q.addedBy}</td>
                            <td>
                              <MenuButton
                                label={`More about quote ${q.id}`}
                                align="right"
                                trigger={
                                  <button
                                    type="button"
                                    className="btn ghost icon sm"
                                    aria-label={`More about quote ${q.id}`}
                                    title="More"
                                    data-quote-more={q.id}
                                  >
                                    <Icon name="more" size="sm" />
                                  </button>
                                }
                                items={() => [
                                  { label: "Change it", icon: "edit", onSelect: () => setEditing(q.id) },
                                  {
                                    label: "Copy the words",
                                    icon: "copy",
                                    onSelect: () =>
                                      void copyText(q.text).then((copied) =>
                                        toaster.show(
                                          copied ? { kind: "done", title: `Copied the words of quote ${q.id}` } : { kind: "problem", title: "Not copied" },
                                        ),
                                      ),
                                  },
                                  { label: "Delete", icon: "trash", danger: true, onSelect: () => void remove(q) },
                                ]}
                              />
                            </td>
                          </tr>
                        ),
                      )}
                    </tbody>
                  </table>
                </div>
              )}
              {list && quotes.length > 0 && (
                <div className="row long-more">
                  {found > quotes.length && <Button label={`Show ${Math.min(PAGE_ROWS, found - quotes.length)} more`} size="sm" onClick={paged.more} />}
                  <span className="small muted">{shownLine(quotes.length, found, state)}</span>
                </div>
              )}
            </div>
          )}
        </div>
        <div className="qt-side">
          <InChat state={state} />
          <div className="card setting-list qt-settings">
            <SettingRow
              title="Who can add quotes"
              text="Each choice includes the ones to its right. You can always add."
              control={
                <div className="qt-who">
                  <Segmented
                    label="Who can add quotes"
                    value={LEVELS.findIndex((c) => c.value === s.addBy)}
                    options={LEVELS.map((c) => ({ label: c.label }))}
                    onChange={(i) => {
                      const level = LEVELS[i]?.value as QuoteSettings["addBy"] | undefined;
                      if (level && level !== s.addBy) change({ addBy: level });
                    }}
                  />
                  {/* As S-13's: roles widen the buttons, and are kept, unused, while Everyone is chosen. */}
                  {s.addBy === "everyone" ? (
                    <div className="own-roles">
                      <span className="own-roles-label own-roles-note small">Everyone can add, so roles add nothing.</span>
                    </div>
                  ) : (
                    <OwnRolesPicker picked={s.addRoles} what="Who can add quotes" disabled={offline} onChange={(addRoles) => change({ addRoles })} />
                  )}
                </div>
              }
            />
            <SettingRow
              title="Who can bring quotes up"
              text="!quote, !quote 17, !quote castle and !quote last"
              control={
                <Segmented
                  label="Who can bring quotes up"
                  value={LEVELS.findIndex((c) => c.value === s.askBy)}
                  options={LEVELS.map((c) => ({ label: c.label }))}
                  onChange={(i) => {
                    const level = LEVELS[i]?.value as QuoteSettings["askBy"] | undefined;
                    if (level && level !== s.askBy) change({ askBy: level });
                  }}
                />
              }
            />
            <WaitSetting value={s.waitSeconds} disabled={offline} save={(waitSeconds) => saveSettings({ waitSeconds })} />
            <AliasSetting aliases={s.aliases} disabled={offline} save={(aliases) => saveSettings({ aliases })} />
          </div>
          <Replies replies={s.replies} disabled={offline} save={(replies) => saveSettings({ replies: { ...s.replies, ...replies } })} />
        </div>
      </div>

      {adding && <AddDialog state={state} onClose={() => setAdding(false)} />}
      {confirmDialog}
    </section>
  );
}

/** "In chat": what chat can type, and who can, as the settings are now. */
function InChat({ state }: { state: QuotesState }): ReactElement {
  const ask = <WhoCan level={state.settings.askBy} />;
  const roles = useOwnRoles();
  const addRoles = state.settings.addBy === "everyone" ? "" : rolesTail(pickedRoleNames(state.settings.addRoles, roles));
  return (
    <>
      <div className="sec-head qt-sec">
        <h2>In chat</h2>
      </div>
      <div className="panel">
        <table className="table qt-forms">
          <thead>
            <tr>
              <th className="qt-c-typed">Typed in chat</th>
              <th>What happens</th>
              <th className="qt-c-who">Who can</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="mono">!quote</td>
              <td className="small">Shows a quote picked at random</td>
              <td className="small">{ask}</td>
            </tr>
            <tr>
              <td className="mono">!quote 17</td>
              <td className="small">Shows quote 17</td>
              <td className="small">{ask}</td>
            </tr>
            <tr>
              <td className="mono">!quote castle</td>
              <td className="small">Shows a quote with "castle" in its words or its name (who said it), at random if there are several</td>
              <td className="small">{ask}</td>
            </tr>
            <tr>
              <td className="mono">!quote last</td>
              <td className="small">Shows the newest quote</td>
              <td className="small">{ask}</td>
            </tr>
            <tr>
              <td className="mono qt-wrapcell">
                !quote add @mossy_owl
                <br />
                The moat is decorative.
              </td>
              <td className="small">{`Adds quote ${state.next} said by mossy_owl, with the game you're playing and today's date. Without an @name, it was said by you.`}</td>
              <td className="small">
                <WhoCan level={state.settings.addBy} />
                {addRoles}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="small dim qt-note">Changing and deleting a quote can't be done from chat, only on this page.</p>
    </>
  );
}

/** "Wait between quotes": seconds, saved on Enter and when its box is left. */
function WaitSetting({ value, disabled, save }: { value: number; disabled: boolean; save: (n: number) => Promise<string | null> }): ReactElement {
  const ids = useId();
  const box = useSavedText(
    String(value),
    (text) => {
      const t = text.trim();
      if (!/^\d+$/.test(t) || Number(t) > QUOTES_LIMITS.waitSeconds) return Promise.resolve("Write a whole number of seconds, up to a day.");
      return save(Number(t));
    },
    "the wait between quotes",
  );
  return (
    <SettingRow
      title="Wait between quotes"
      text={
        <>
          For everyone. Adding never waits.
          <ErrorLine id={`${ids}-err`} text={box.error} />
        </>
      }
      control={
        <span className="row qt-wait">
          <input className="input num" inputMode="numeric" aria-label="Seconds" disabled={disabled} {...box.bind} {...invalidProps(`${ids}-err`, box.error)} />
          <span className="muted small">seconds</span>
        </span>
      }
    />
  );
}

/** "Also works as": the other names for !quote, as chips with Add. */
function AliasSetting({
  aliases,
  disabled,
  save,
}: {
  aliases: readonly string[];
  disabled: boolean;
  save: (a: string[]) => Promise<string | null>;
}): ReactElement {
  const ids = useId();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const done = useRef(false);
  const finish = (input: HTMLInputElement, keep: boolean): void => {
    const word = input.value.trim().replace(/^!+/, "").toLowerCase();
    setOpen(false);
    requestAnimationFrame(() => addButton.current?.focus());
    if (!keep || !word || aliases.includes(word)) return;
    if (!/^[a-z0-9_]{1,50}$/.test(word)) return setError(`"!${word.slice(0, 30)}" can't be a command: use letters, digits and _ only.`);
    void save([...aliases, word]).then(setError);
  };
  return (
    <SettingRow
      title="Also works as"
      text={
        <>
          Other names for !quote. The name !quote itself can't be changed.
          <ErrorLine id={`${ids}-err`} text={error} />
        </>
      }
      control={
        <span className="row wrap qt-aliases" role="group" aria-label="Other names for !quote" {...invalidProps(`${ids}-err`, error)}>
          {aliases.map((alias) => (
            <span key={alias} className="chip mono">
              {`!${alias}`}
              <button
                className="cmd-chip-x hit"
                type="button"
                aria-label={`Remove !${alias}`}
                disabled={disabled}
                onClick={() => {
                  void save(aliases.filter((a) => a !== alias)).then(setError);
                  requestAnimationFrame(() => addButton.current?.focus());
                }}
              >
                <Icon name="x" size="sm" />
              </button>
            </span>
          ))}
          {open ? (
            <input
              className="input mono cmd-alias-input"
              type="text"
              autoComplete="off"
              spellCheck="false"
              maxLength={60}
              aria-label="Another name for !quote"
              placeholder="!name"
              ref={(el) => {
                if (el && !done.current) el.focus();
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === "Escape") {
                  event.preventDefault();
                  event.stopPropagation();
                  done.current = true;
                  finish(event.currentTarget, event.key === "Enter");
                }
              }}
              onBlur={(event) => {
                if (done.current) return;
                done.current = true;
                finish(event.currentTarget, true);
              }}
            />
          ) : (
            <Button
              ref={addButton}
              label="Add"
              icon="plus"
              size="sm"
              variant="ghost"
              disabled={disabled || aliases.length >= QUOTES_LIMITS.aliases}
              onClick={() => {
                done.current = false;
                setOpen(true);
              }}
            />
          )}
        </span>
      }
    />
  );
}

const REPLY_ROWS: readonly { key: QuoteReply; title: string; sub?: string }[] = [
  { key: "show", title: "Showing a quote", sub: "!quote, !quote 17, !quote castle, !quote last" },
  { key: "added", title: "A quote added", sub: "!quote add" },
  { key: "noNumber", title: "No quote with that number" },
  { key: "notFound", title: "Nothing found" },
  { key: "empty", title: "The book is empty" },
];

/** "What it says": a line for each answer, the Click to insert chips, and putting the words back. */
function Replies({
  replies,
  disabled,
  save,
}: {
  replies: QuoteSettings["replies"];
  disabled: boolean;
  save: (r: Partial<QuoteSettings["replies"]>) => Promise<string | null>;
}): ReactElement {
  const toaster = useToaster();
  const last = useRef<{ key: QuoteReply; el: HTMLInputElement } | null>(null);
  const boxes = {
    show: useSavedText(replies.show, (t) => save({ show: t }), "the words for showing a quote"),
    added: useSavedText(replies.added, (t) => save({ added: t }), "the words for a quote added"),
    noNumber: useSavedText(replies.noNumber, (t) => save({ noNumber: t }), "the words for no quote with that number"),
    notFound: useSavedText(replies.notFound, (t) => save({ notFound: t }), "the words for nothing found"),
    empty: useSavedText(replies.empty, (t) => save({ empty: t }), "the words for an empty book"),
  };
  const ids = useId();
  const asDrawn = REPLY_ROWS.every((r) => replies[r.key] === QUOTE_STARTING_REPLIES[r.key]);
  const insert = (token: string): void => {
    const target = last.current ?? { key: "show" as const, el: null };
    const field = boxes[target.key];
    const el = target.el;
    const text = field.value;
    const at = el ? (el.selectionStart ?? text.length) : text.length;
    const end = el ? (el.selectionEnd ?? at) : at;
    field.set(`${text.slice(0, at)}${token}${text.slice(end)}`);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + token.length, at + token.length);
    });
  };
  return (
    <>
      <div className="sec-head qt-sec">
        <h2>What it says</h2>
        <Button
          label="Put the words back as they were"
          size="sm"
          variant="ghost"
          disabled={disabled || asDrawn}
          onClick={() =>
            void save({ ...QUOTE_STARTING_REPLIES }).then((problem) =>
              toaster.show(problem ? { kind: "problem", title: "Not saved", text: problem } : { kind: "done", title: "The words are back as they were" }),
            )
          }
        />
      </div>
      <div className="card qt-replies">
        {REPLY_ROWS.map((r) => {
          const box = boxes[r.key];
          return (
            <div key={r.key} className="qt-rep">
              <div>
                <b>{r.title}</b>
                {r.sub && <span className="qt-rep-sub">{r.sub}</span>}
              </div>
              <div className="field">
                <input
                  className="input"
                  aria-label={r.title}
                  maxLength={QUOTES_LIMITS.reply}
                  disabled={disabled}
                  {...box.bind}
                  onFocus={(event) => {
                    last.current = { key: r.key, el: event.currentTarget };
                    box.bind.onFocus();
                  }}
                  {...invalidProps(`${ids}-${r.key}-err`, box.error)}
                />
                <ErrorLine id={`${ids}-${r.key}-err`} text={box.error} />
              </div>
            </div>
          );
        })}
        <InsertChips
          className="qt-chips"
          disabled={disabled}
          values={QUOTE_VARIABLES.map((v) => ({ token: `{${v}}`, help: VARIABLE_HELP[v] ?? v }))}
          onInsert={insert}
        />
      </div>
    </>
  );
}

interface Draft {
  text: string;
  by: string;
  game: string;
  date: string;
}

/** The fields a quote is written in: the words, who said it, the game and the date. */
function QuoteFields({
  draft,
  set,
  wordsLabel,
  idBase,
  onKeyDown,
  wordsRef,
}: {
  draft: Draft;
  set: (d: Partial<Draft>) => void;
  wordsLabel: string;
  idBase: string;
  onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void;
  wordsRef?: (el: HTMLTextAreaElement | null) => void;
}): ReactElement {
  return (
    <>
      <textarea
        ref={wordsRef}
        className="input qt-words"
        aria-label={wordsLabel}
        maxLength={QUOTES_LIMITS.text}
        value={draft.text}
        onChange={(e) => set({ text: e.currentTarget.value })}
        onKeyDown={onKeyDown}
      />
      <div className="field">
        <label htmlFor={`${idBase}-by`}>Who said it</label>
        <input
          id={`${idBase}-by`}
          className="input"
          maxLength={QUOTES_LIMITS.name}
          value={draft.by}
          onChange={(e) => set({ by: e.currentTarget.value })}
          onKeyDown={onKeyDown}
        />
      </div>
      <div className="field">
        <label htmlFor={`${idBase}-game`}>Game</label>
        <input
          id={`${idBase}-game`}
          className="input"
          maxLength={QUOTES_LIMITS.game}
          value={draft.game}
          onChange={(e) => set({ game: e.currentTarget.value })}
          onKeyDown={onKeyDown}
        />
      </div>
      <div className="field">
        <label htmlFor={`${idBase}-date`}>Date</label>
        <input
          id={`${idBase}-date`}
          className="input"
          maxLength={30}
          value={draft.date}
          onChange={(e) => set({ date: e.currentTarget.value })}
          onKeyDown={onKeyDown}
        />
      </div>
    </>
  );
}

/** A quote changed in its row: Enter saves, Esc cancels; only what was changed is sent, and the number stays. */
function EditRow({ quote, onDone }: { quote: QuoteView; onDone: () => void }): ReactElement {
  const bridge = useBridge();
  const ids = useId();
  const [draft, setDraft] = useState<Draft>({ text: quote.text, by: quote.by, game: quote.game, date: quoteDate(quote.at) });
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async (): Promise<void> => {
    if (busy) return;
    const at = dateFromBox(draft.date, quote.at);
    if (at === undefined) return setProblem(DATE_PROBLEM);
    if (!draft.text.trim()) return setProblem("A quote needs its words.");
    setBusy(true);
    try {
      const result = await bridge.request("quotes.edit", {
        id: quote.id,
        ...(draft.text !== quote.text ? { text: draft.text } : {}),
        ...(draft.by !== quote.by ? { by: draft.by } : {}),
        ...(draft.game !== quote.game ? { game: draft.game } : {}),
        ...(at !== quote.at ? { at } : {}),
      });
      if (result.ok) onDone();
      else setProblem(result.reason);
    } catch (err) {
      setProblem(whyNot(err, NO_ANSWER));
    } finally {
      setBusy(false);
    }
  };
  const keys = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onDone();
    } else if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void save();
    }
  };
  return (
    <tr className="qt-edit">
      <td className="qt-no">{quote.id}</td>
      <td colSpan={6}>
        <div className="qt-e">
          <QuoteFields
            draft={draft}
            set={(d) => {
              setDraft((now) => ({ ...now, ...d }));
              setProblem(null);
            }}
            wordsLabel={`The words of quote ${quote.id}`}
            idBase={ids}
            onKeyDown={keys}
            wordsRef={(el) => {
              if (el && document.activeElement?.closest("tr") !== el.closest("tr")) el.focus();
            }}
          />
          <div className="row qt-e-actions">
            <Button label="Cancel" size="sm" variant="ghost" onClick={onDone} />
            <Button label="Save" size="sm" variant="primary" busy={busy} onClick={() => void save()} />
          </div>
        </div>
        {problem ? (
          <p className="error qt-e-note" role="alert">
            {problem}
          </p>
        ) : (
          <p className="small muted qt-e-note">{[quote.addedBy && `Added by ${quote.addedBy}.`, `The number stays ${quote.id}.`].filter(Boolean).join(" ")}</p>
        )}
      </td>
    </tr>
  );
}

/** "Add a quote": the game and date start as what you're playing and today. */
function AddDialog({ state, onClose }: { state: QuotesState; onClose: () => void }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const now = useRef(Date.now());
  const [asNew] = useState(() => crypto.randomUUID());
  const [draft, setDraft] = useState<Draft>({ text: "", by: "", game: state.game, date: quoteDate(now.current) });
  const [next, setNext] = useState(state.next);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const touchedGame = useRef(false);

  // What you're playing now: the state carries it as it was when last sent, so ask once more.
  useEffect(() => {
    let live = true;
    bridge.request("quotes.get", {}).then(
      (fresh) => {
        if (!live) return;
        setNext(fresh.next);
        if (!touchedGame.current) setDraft((d) => ({ ...d, game: fresh.game }));
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [bridge]);

  const add = async (): Promise<void> => {
    if (busy) return;
    if (!draft.text.trim()) return setProblem("Write the words of the quote.");
    const at = dateFromBox(draft.date, now.current);
    if (at === undefined) return setProblem(DATE_PROBLEM);
    setBusy(true);
    try {
      const result = await bridge.request("quotes.add", { text: draft.text, by: draft.by, game: draft.game, at, asNew });
      if (result.ok) {
        toaster.show({ kind: "done", title: `Quote ${result.id ?? next} added` });
        dialog.current?.close("added");
      } else setProblem(result.reason);
    } catch (err) {
      setProblem(whyNot(err, NO_ANSWER));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog ref={dialog} className="dialog qt-add" size="wide" labelledBy={`${ids}-title`} onClose={onClose}>
      <h2 id={`${ids}-title`}>Add a quote</h2>
      <div className="qt-add-fields">
        <div className="field qt-add-words">
          <label htmlFor={`${ids}-words`}>The words</label>
          <textarea
            id={`${ids}-words`}
            className="input qt-words"
            maxLength={QUOTES_LIMITS.text}
            value={draft.text}
            ref={(el) => {
              if (el && !el.dataset.seen) {
                el.dataset.seen = "1";
                el.focus();
              }
            }}
            onChange={(e) => {
              const text = e.currentTarget.value;
              setDraft((d) => ({ ...d, text }));
              setProblem(null);
            }}
            {...invalidProps(`${ids}-err`, problem, `${ids}-help`)}
          />
          <span className="help" id={`${ids}-help`}>
            Up to {QUOTES_LIMITS.text} characters.
          </span>
        </div>
        <div className="field">
          <label htmlFor={`${ids}-by`}>Who said it</label>
          <input
            id={`${ids}-by`}
            className="input"
            maxLength={QUOTES_LIMITS.name}
            value={draft.by}
            onChange={(e) => {
              const by = e.currentTarget.value;
              setDraft((d) => ({ ...d, by }));
            }}
          />
        </div>
        <div className="field">
          <label htmlFor={`${ids}-game`}>Game</label>
          <input
            id={`${ids}-game`}
            className="input"
            maxLength={QUOTES_LIMITS.game}
            value={draft.game}
            onChange={(e) => {
              touchedGame.current = true;
              const game = e.currentTarget.value;
              setDraft((d) => ({ ...d, game }));
            }}
          />
        </div>
        <div className="field">
          <label htmlFor={`${ids}-date`}>Date</label>
          <input
            id={`${ids}-date`}
            className="input"
            maxLength={30}
            value={draft.date}
            onChange={(e) => {
              const date = e.currentTarget.value;
              setDraft((d) => ({ ...d, date }));
              setProblem(null);
            }}
          />
        </div>
      </div>
      <ErrorLine id={`${ids}-err`} text={problem} />
      <div className="row end">
        <Button label="Cancel" variant="ghost" onClick={() => dialog.current?.close("")} />
        <Button label={`Add as quote ${next}`} variant="primary" busy={busy} onClick={() => void add()} />
      </div>
    </Dialog>
  );
}
