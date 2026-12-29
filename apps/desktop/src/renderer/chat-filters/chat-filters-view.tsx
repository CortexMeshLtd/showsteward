/**
 * S-34 Chat filters (Studio, Safety), mock-up docs/v2/mockups/studio.html "S-34": the family friendly
 * switch and how each of its parts is going, the four filters, what happens to somebody who is caught
 * and who is left alone, covering swear words on stream, Twitch's own blocked words and AutoMod, and
 * beside them "Try a message" and what was caught this stream. Every change saves at once and the page
 * follows `chatFilters.state`.
 *
 * One component holds the state for this page and the two it opens, S-35 (filter-settings.tsx) and
 * S-36 (blocked-words.tsx), so going between them never loads again.
 */
import { useEffect, useRef, useState, type ReactElement } from "react";
import {
  CHAT_FILTER_IDS,
  CHAT_FILTER_LIMITS,
  CHAT_FILTER_TIMEOUTS,
  FAMILY_PARTS,
  SAY_WHY,
  SWEAR_LEVELS,
  type AutomodLevel,
  type ChatCaught,
  type ChatFilterId,
  type ChatFiltersState,
  type ChatFilterTryResult,
  type FamilyPart,
} from "@showsteward/protocol";
import { Banner, Button, Chip, Icon, PageColumns, PageHeader, Segmented, SettingRow, Switch, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { BlockedWordsPage } from "./blocked-words.js";
import {
  AUTOMOD_LABELS,
  automodLine,
  BLOCKED_WORDS_ROUTE,
  blockedLine,
  canUndoTimeout,
  caughtLine,
  chatFiltersPageOf,
  familyLine,
  filterLine,
  filterRoute,
  FILTERS,
  LEVELS,
  SAY_WHY_LABELS,
  STEP_TITLES,
  stepLabel,
  switchFilter,
} from "./chat-filters-format.js";
import { FilterSettingsPage } from "./filter-settings.js";
import { Choice, refocus, useProblem, usePress } from "./parts.js";
import { useChatFilters, type ChatFiltersData } from "./use-chat-filters.js";

/** "This stream" shows this many; the rest are in Activity. */
const NEWEST = 3;
const TRY_SAMPLE = "come and see www.example.com";

export interface FiltersPageProps {
  data: ChatFiltersData;
  state: ChatFiltersState;
  offline: boolean;
}

export function ChatFiltersScreen({ hash, connection }: { hash: string; connection: ConnectionState | null }): ReactElement {
  const data = useChatFilters();
  const { state } = data;
  const offline = connection !== "connected";
  const page = chatFiltersPageOf(hash);
  // From one of these pages to another: the link that was pressed has gone, so focus goes to the new page's heading.
  const before = useRef(page);
  useEffect(() => {
    if (before.current === page) return;
    before.current = page;
    refocus(() => document.querySelector<HTMLElement>(".cf-page h1"));
  }, [page]);

  let body: ReactElement;
  if (!state)
    body = (
      <section className="cf-page" aria-labelledby="cf-title">
        <MainHead />
        <p className="muted">{offline ? "The chat filters show here once ShowSteward's background service is running." : "Loading…"}</p>
      </section>
    );
  else if (page === null) body = <MainPage data={data} state={state} offline={offline} />;
  else if (page === "blocked-words") body = <BlockedWordsPage data={data} state={state} offline={offline} />;
  else body = <FilterSettingsPage filter={page} data={data} state={state} offline={offline} />;
  return (
    <>
      {body}
      {data.dialog}
    </>
  );
}

function MainHead(): ReactElement {
  return <PageHeader title="Chat filters" headingId="cf-title" lead="Takes unwanted messages out of your chat, and keeps swearing off your stream." />;
}

/** What stops the filters working, at the top of S-34 and S-35: Twitch not connected, or no permission to delete. */
export function FiltersNotice({ data, state }: { data: ChatFiltersData; state: ChatFiltersState }): ReactElement | null {
  if (!state.connected)
    return (
      <div role="status" className="cf-notice">
        <Banner
          tone="warn"
          title="Twitch is not connected"
          text={'The filters and Twitch\'s own settings work once it is. Until then, only "On stream" works.'}
          actions={
            <a className="btn sm" href="#twitch">
              Connect Twitch
            </a>
          }
        />
      </div>
    );
  const { needs, settings } = state;
  if (needs === null || !CHAT_FILTER_IDS.some((id) => settings[id].on)) return null;
  return (
    <div role="status" className="cf-notice">
      <Banner
        tone="warn"
        title="ShowSteward can't delete messages yet"
        text="Twitch asks you once. Until then the filters keep messages off your stream, but they stay in your Twitch chat."
        actions={<Button label="Allow on Twitch" size="sm" onClick={() => void data.allow(needs)} />}
      />
    </div>
  );
}

function MainPage({ data, state, offline }: FiltersPageProps): ReactElement {
  const { settings } = state;
  const { save } = data;
  const permit = state.permit.on && state.permit.clash === null;
  return (
    <section className="cf-page" aria-labelledby="cf-title">
      <MainHead />
      <div className="ed page-beside">
        <PageColumns beside>
          <FiltersNotice data={data} state={state} />
          <FamilyCard data={data} state={state} offline={offline} />

          <section className="sec" aria-labelledby="cf-filters">
            <h2 id="cf-filters">Filters</h2>
            <div className="panel">
              {CHAT_FILTER_IDS.map((id) => (
                <div className="cfl" key={id} data-filter={id}>
                  <Icon name={FILTERS[id].icon} />
                  <div>
                    <b>{FILTERS[id].name}</b>
                    <span className="s">{filterLine(id, settings, permit)}</span>
                  </div>
                  <a className="btn ghost sm" href={filterRoute(id)} aria-label={`Change ${FILTERS[id].name}`}>
                    Change
                  </a>
                  <Switch label={FILTERS[id].name} on={settings[id].on} disabled={offline} onChange={(on) => void save(switchFilter(id, on))} />
                </div>
              ))}
            </div>
          </section>

          <section className="sec" aria-labelledby="cf-caught">
            <h2 id="cf-caught">When a filter catches someone</h2>
            <div className="panel">
              {STEP_TITLES.map((title, i) => (
                <div className="cfs" key={title}>
                  <span className="n" aria-hidden="true">
                    {i + 1}
                  </span>
                  <b>{title}</b>
                  <Choice
                    label={title}
                    className="cf-w270"
                    value={settings.steps[i as 0 | 1 | 2]}
                    options={CHAT_FILTER_TIMEOUTS.map((seconds) => ({ value: seconds, label: stepLabel(seconds) }))}
                    disabled={offline}
                    onChange={(seconds) => void save((s) => ({ steps: s.steps.with(i, seconds) as typeof s.steps }))}
                  />
                </div>
              ))}
            </div>
            <p className="small dim">
              Counted for each viewer, over all the filters. Everybody starts again at your next stream. ShowSteward never bans anyone by itself.
            </p>
            <div className="card setting-list">
              <SettingRow
                title="Say why in chat"
                text={'A short line such as "@name, links aren\'t allowed here". Each filter has its own words.'}
                control={(names) => (
                  <Choice
                    {...names}
                    className="cf-w270"
                    value={settings.sayWhy}
                    options={SAY_WHY.map((value) => ({ value, label: SAY_WHY_LABELS[value] }))}
                    disabled={offline}
                    onChange={(sayWhy) => void save({ sayWhy })}
                  />
                )}
              />
            </div>
          </section>

          <section className="sec" aria-labelledby="cf-alone">
            <h2 id="cf-alone">Who is left alone</h2>
            <div className="card setting-list">
              <SettingRow title="You and your mods" text="Twitch never lets an app delete these." control={<Chip icon="lock">Always</Chip>} />
              <SettingRow
                title="VIPs"
                control={
                  <Switch label="Leave VIPs alone" on={settings.leaveAlone.vips} disabled={offline} onChange={(vips) => void save({ leaveAlone: { vips } })} />
                }
              />
              <SettingRow
                title="Subscribers"
                control={
                  <Switch
                    label="Leave subscribers alone"
                    on={settings.leaveAlone.subscribers}
                    disabled={offline}
                    onChange={(subscribers) => void save({ leaveAlone: { subscribers } })}
                  />
                }
              />
            </div>
          </section>

          <section className="sec" aria-labelledby="cf-stream">
            <h2 id="cf-stream">On stream</h2>
            <div className="card setting-list">
              <SettingRow
                title="Cover swear words"
                text={"On the overlay's chat, in alerts and in ShowSteward's own replies: \"What the ****\". Read aloud skips them."}
                control={(names) => <Switch {...names} on={settings.cover} disabled={offline} onChange={(cover) => void save({ cover })} />}
              />
            </div>
          </section>

          <section className="sec" aria-labelledby="cf-twitch">
            <h2 id="cf-twitch">Kept on Twitch</h2>
            <p className="small muted">
              These are Twitch's own settings for your channel. They work even when ShowSteward is closed, and viewers never see the message at all.
            </p>
            <div className="card setting-list">
              <SettingRow
                title="Blocked words"
                text={blockedLine(state.blockedWords)}
                control={
                  <a className="btn ghost sm" href={BLOCKED_WORDS_ROUTE} aria-label="Open Blocked words">
                    Open
                  </a>
                }
              />
              <AutomodRow data={data} state={state} offline={offline} />
            </div>
          </section>
        </PageColumns>

        <aside className="ed-side" aria-label="Try a message, and this stream">
          <h2 className="panel-title">Try a message</h2>
          <TryMessage state={state} offline={offline} />
          <h2 className="panel-title">This stream</h2>
          <ThisStream data={data} caught={state.caught} offline={offline} />
          <Banner
            tone="neutral"
            title="Viewers on Twitch may see a message for a moment"
            text="An app can only delete what has already been sent. It never reaches your overlay. Words that must never show belong in Blocked words."
          />
        </aside>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- family friendly

function FamilyCard({ data, state, offline }: FiltersPageProps): ReactElement {
  const { on, parts } = state.family;
  return (
    <div className="card col cf-family">
      <div className="row">
        <Icon name="smile" size="lg" />
        <div className="grow">
          <h2 id="cf-family-title" className="sec-title">
            Family friendly
          </h2>
          <span className="small muted" id="cf-family-text">
            One switch for a stream anyone can watch.
          </span>
        </div>
        <Switch aria-labelledby="cf-family-title" aria-describedby="cf-family-text" on={on} disabled={offline} onChange={data.setFamily} />
      </div>
      <div className="col cf-level">
        <span className="label">How strict about swearing</span>
        <Segmented
          label="How strict about swearing"
          className="cf-seg"
          value={SWEAR_LEVELS.indexOf(state.settings.swearing.level)}
          options={SWEAR_LEVELS.map((level) => ({ label: LEVELS[level].label, disabled: offline }))}
          onChange={(i) => {
            const level = SWEAR_LEVELS[i];
            if (level) void data.save({ swearing: { level } });
          }}
        />
        <span className="small dim">Slurs are caught at every level.</span>
      </div>
      {!on && <span className="label">While it is on</span>}
      <ul className="cft" aria-live="polite">
        {FAMILY_PARTS.map((id) => {
          const part = parts.find((p) => p.id === id);
          return part && <FamilyLine key={id} part={part} on={on} data={data} offline={offline} />;
        })}
      </ul>
      <span className="small dim">
        {on
          ? "Switch it off and everything goes back to how you had it. You can still change each part by itself."
          : "Switched off again, everything goes back to how you had it."}
      </span>
    </div>
  );
}

/** How each look is drawn, and said to somebody who can't see the icon. */
const LINE_LOOK = {
  done: { icon: "check", said: "Done: " },
  working: { icon: null, said: "On its way: " },
  changed: { icon: "info", said: "Changed: " },
  failed: { icon: "alert", said: "Not done: " },
  off: { icon: "min", said: "" },
} as const;

function FamilyLine({ part, on, data, offline }: { part: FamilyPart; on: boolean; data: ChatFiltersData; offline: boolean }): ReactElement {
  const { look, text, reason, offer } = familyLine(part, on);
  const { icon, said } = LINE_LOOK[look];
  const line = useRef<HTMLLIElement>(null);
  // The button stays where it is while its work is done, so the focus does too; then it goes to the line.
  const [pressed, setPressed] = useState<"Try again" | "Put it back on" | null>(null);
  useEffect(() => {
    if (pressed === null || offer !== null || look === "working") return;
    setPressed(null);
    refocus(() => line.current);
  }, [look, offer, pressed]);
  const label = offer === "put-back" ? "Put it back on" : offer === "retry" ? "Try again" : look === "working" ? pressed : null;
  return (
    <li ref={line} tabIndex={-1} data-part={part.id} data-look={look}>
      {icon === null ? <span className="spinner sm" aria-hidden="true" /> : <Icon name={icon} size="sm" />}
      <div>
        <span className="sr-only">{said}</span>
        {text}
        {reason && <span className="small cf-why">{reason}</span>}
        {offer === "allow" && part.feature && <Button label="Allow on Twitch" size="sm" disabled={offline} onClick={() => void data.allow(part.feature!)} />}
        {label && (
          <Button
            label={label}
            size="sm"
            busy={look === "working"}
            disabled={offline}
            onClick={() => {
              setPressed(label);
              data.retryFamily(part.id);
            }}
          />
        )}
      </div>
    </li>
  );
}

// ---------------------------------------------------------------- AutoMod

const NOT_KNOWN = "not-known";

function AutomodRow({ data, state, offline }: FiltersPageProps): ReactElement {
  const { automod, connected } = state;
  const toaster = useToaster();
  const press = usePress(data.allow);
  const problem = useProblem();
  /** The level just chosen, until Twitch has it. */
  const [choosing, setChoosing] = useState<AutomodLevel | null>(null);
  const shown = choosing ?? automod.level;
  const choose = async (level: number): Promise<void> => {
    setChoosing(level as AutomodLevel);
    const result = await press("chatFilters.setAutomod", { level });
    setChoosing(null);
    if (result?.ok) toaster.show({ kind: "done", title: result.done });
    else problem("AutoMod was not changed", result);
  };
  const { feature } = automod;
  return (
    <SettingRow
      title="AutoMod"
      text={
        <>
          {automodLine(automod, state.family.on)}
          {automod.reason && <span className="cf-why">{automod.reason}</span>}
        </>
      }
      control={(names) =>
        feature ? (
          <Button label="Allow on Twitch" size="sm" disabled={offline} aria-describedby={names["aria-describedby"]} onClick={() => void data.allow(feature)} />
        ) : (
          <Choice<string>
            {...names}
            aria-labelledby={undefined}
            label="AutoMod level"
            className="cf-w180"
            value={shown === null ? NOT_KNOWN : String(shown)}
            options={[
              ...(shown === null ? [{ value: NOT_KNOWN, label: automod.reason === null ? "Checking…" : "Not known" }] : []),
              ...AUTOMOD_LABELS.map((label, level) => ({ value: String(level), label })),
              // Only while it is one: Twitch's own page is where a mix is made.
              ...(shown === "mix" ? [{ value: "mix", label: "Your own mix" }] : []),
            ]}
            disabled={offline || !connected}
            onChange={(value) => void (/^\d$/.test(value) && choose(Number(value)))}
          />
        )
      }
    />
  );
}

// ---------------------------------------------------------------- Try a message

function TryMessage({ state, offline }: { state: ChatFiltersState; offline: boolean }): ReactElement {
  const bridge = useBridge();
  const [text, setText] = useState(TRY_SAMPLE);
  const [result, setResult] = useState<ChatFilterTryResult | "away" | null>(null);
  // The answer follows the filters as they are, so a change to them asks again.
  const key = JSON.stringify(state.settings);
  const empty = text.trim() === "";
  useEffect(() => {
    if (empty || offline) return;
    let wanted = true;
    const timer = setTimeout(() => {
      bridge.request("chatFilters.try", { text }).then(
        (r) => wanted && setResult(r),
        () => wanted && setResult("away"),
      );
    }, 250);
    return () => {
      wanted = false;
      clearTimeout(timer);
    };
    // `key` is not read here: it is the settings the Core's answer depends on.
  }, [bridge, text, empty, offline, key]);

  return (
    <div className="card col cf-try">
      <input
        className="input"
        aria-label="A message to try"
        value={text}
        maxLength={CHAT_FILTER_LIMITS.maxTry}
        onChange={(event) => setText(event.currentTarget.value)}
      />
      <div className="row wrap" role="status">
        {empty ? <span className="small muted">Type a message to see what would happen to it.</span> : <TryAnswer result={offline ? "away" : result} />}
      </div>
      <span className="small dim">Nothing is sent to your chat.</span>
    </div>
  );
}

function TryAnswer({ result }: { result: ChatFilterTryResult | "away" | null }): ReactElement {
  if (result === null) return <span className="small muted">Looking…</span>;
  if (result === "away") return <span className="small muted">ShowSteward's background service is not answering. Try again in a moment.</span>;
  const { filter, because, off } = result;
  if (filter === null)
    return (
      <Chip tone="good" icon="check">
        No filter catches this
      </Chip>
    );
  return (
    <>
      <Chip tone={off ? "neutral" : "warn"} icon={FILTERS[filter].icon}>
        {`${FILTERS[filter].name} ${off ? "would catch this" : "catches this"}`}
      </Chip>
      {because && (
        <span className="small muted cf-because">
          because of <b>{because}</b>
        </span>
      )}
      {off && <span className="small muted">That filter is switched off.</span>}
    </>
  );
}

// ---------------------------------------------------------------- this stream

function ThisStream({ data, caught, offline }: { data: ChatFiltersData; caught: ChatFiltersState["caught"]; offline: boolean }): ReactElement {
  const toaster = useToaster();
  const press = usePress(data.allow);
  const problem = useProblem();
  const [busy, setBusy] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  /** Whose time-out was undone. Its button goes once the Core has said so, however long that takes. */
  const [undone, setUndone] = useState<string | null>(null);
  const newest = caught.newest.slice(0, NEWEST);
  const undoable = (item: ChatCaught): boolean => canUndoTimeout(item, Date.now());
  const buttonGone = undone !== null && !newest.some((item) => item.messageId === undone && undoable(item));
  useEffect(() => {
    if (!buttonGone) return;
    setUndone(null);
    refocus(() => list.current);
  }, [buttonGone]);
  if (caught.total === 0) return <p className="small muted">Nothing caught so far.</p>;
  const undo = async (item: ChatCaught): Promise<void> => {
    setBusy(item.messageId);
    const result = await press("chatFilters.answer", { messageId: item.messageId, answer: "undo-timeout" });
    setBusy(null);
    if (!result?.ok) return problem(`${item.name} is still timed out`, result);
    setUndone(item.messageId);
    toaster.show({ kind: "done", title: result.done });
  };
  return (
    <>
      <div className="panel">
        <div className="list" role="list" aria-label="Caught this stream" ref={list} tabIndex={-1}>
          {newest.map((item) => (
            <div className="item" role="listitem" key={item.messageId}>
              <Icon name={FILTERS[item.filter satisfies ChatFilterId].icon} />
              <div className="grow">
                <div className="t truncate">{item.name}</div>
                <div className="s">{caughtLine(item)}</div>
              </div>
              {undoable(item) && (
                <Button
                  label="Undo time-out"
                  variant="ghost"
                  size="sm"
                  aria-label={`Undo time-out for ${item.name}`}
                  busy={busy === item.messageId}
                  disabled={offline}
                  onClick={() => void undo(item)}
                />
              )}
            </div>
          ))}
        </div>
      </div>
      <p className="small dim">{`${caught.total.toLocaleString("en-GB")} caught so far. The whole list is in Activity, under Mod.`}</p>
    </>
  );
}
