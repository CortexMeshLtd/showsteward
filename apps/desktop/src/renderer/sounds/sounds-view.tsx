/**
 * Sounds (Studio, Sound; decision record 66), built to the approved mock-ups in
 * docs/v2/mockups/studio.html:
 *   #sounds            S-56 the list: listen here, the kind, the wait, how chat plays it, its reward, plays and its
 *                      switch; search, filters and the order (remembered), no sounds yet, a search that finds
 *                      nothing, Sounds switched off, a row's menu (right-click, the menu key, or ⋯) and deleting
 *   #sounds/settings   S-58 the Settings tab (sounds-settings.tsx)
 *   #sounds/new, /<id> S-57 the editor (sound-editor.tsx)
 * with S-56-moved above the tabs (sounds-links.tsx) and S-59, Add the starter sounds, as a dialog (starter-sounds.tsx).
 *
 * Everything follows `sounds.state`; every change goes through the Core and says what it answered (lesson 1).
 * Under 1,200 px of page the Kind and Plays columns and the small pictures go; under 900 px Test and Edit fold
 * into ⋯ (sounds.css, a container query on the list).
 */
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactElement } from "react";
import { assetPath, SOUNDS_LIMITS, type SoundsResult, type SoundsState, type SoundView } from "@showsteward/protocol";
import { Banner, Button, Icon, MenuButton, PageHeader, Segmented, Switch, useConfirm, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { barsFor, peaksBetween, useWave, WaveBars } from "../assets/wave.js";
import { copyText } from "../app-pages/app-pages-data.js";
import { useSoundPlayer } from "../assets/media.js";
import { useBridge, useTopic } from "../bridge.js";
import { SoundEditor } from "./sound-editor.js";
import { addSound } from "./sounds-draft.js";
import {
  addedWords,
  chatCell,
  deleteQuestion,
  fileLine,
  filterLabel,
  kindCell,
  noneFound,
  offText,
  ORDER_LABELS,
  playingLine,
  rewardCell,
  shownLine,
  SOUND_FILTERS,
  SOUND_ORDERS,
  soundRoute,
  soundsPageOf,
  visibleSounds,
  waitWords,
  type SoundFilter,
  type SoundOrder,
} from "./sounds-format.js";
import { SoundsMovedNote } from "./sounds-links.js";
import { SoundsSettingsTab, useSoundsSettings } from "./sounds-settings.js";
import { StarterSounds } from "./starter-sounds.js";
import { whyNot } from "../shell/why-not.js";

const NO_ANSWER = "ShowSteward's background service did not answer. Try again.";
/** Rows shown before "Show all". */
const FIRST_ROWS = 50;
const LEAD =
  "Viewers type # and a sound's name in chat, and it plays in its turn with your alerts. Each sound has its own wait, and can be a channel point reward too.";

/** The order, filter and search, remembered (S-56 "The order, filters and search are remembered"). */
const LIST_KEY = "showsteward.sounds.list";
interface ListMemory {
  filter: SoundFilter;
  order: SoundOrder;
  search: string;
}
function readMemory(): ListMemory {
  const none: ListMemory = { filter: "all", order: "played", search: "" };
  try {
    const value = JSON.parse(globalThis.localStorage?.getItem(LIST_KEY) ?? "null") as Partial<ListMemory> | null;
    if (!value || typeof value !== "object") return none;
    return {
      filter: SOUND_FILTERS.includes(value.filter as SoundFilter) ? (value.filter as SoundFilter) : "all",
      order: SOUND_ORDERS.includes(value.order as SoundOrder) ? (value.order as SoundOrder) : "played",
      search: typeof value.search === "string" ? value.search.slice(0, 60) : "",
    };
  } catch {
    return none;
  }
}
function keepMemory(memory: ListMemory): void {
  try {
    globalThis.localStorage?.setItem(LIST_KEY, JSON.stringify(memory));
  } catch {
    // Not remembered: the list opens as it starts next time.
  }
}

/** Asks the Core; a toast says how it went, in the Core's words. True when done. */
export function useSoundsRun(): (ask: () => Promise<SoundsResult>, problemTitle: string, done?: boolean) => Promise<SoundsResult | null> {
  const toaster = useToaster();
  return async (ask, problemTitle, done = true) => {
    try {
      const result = await ask();
      if (!result.ok) toaster.show({ kind: "problem", title: problemTitle, text: result.reason });
      else if (done && result.message) toaster.show({ kind: "done", title: result.message });
      return result;
    } catch (err) {
      toaster.show({ kind: "problem", title: problemTitle, text: whyNot(err, NO_ANSWER) });
      return null;
    }
  };
}

export function SoundsScreen({ hash, connection }: { hash: string; connection: ConnectionState | null }): ReactElement {
  const page = soundsPageOf(hash);
  const state = useTopic("sounds.state");
  if (page.page === "new" || page.page === "edit")
    return (
      <div className="sn-host">
        <SoundEditor key={page.page === "edit" ? page.id : "new"} id={page.page === "edit" ? page.id : null} state={state} connection={connection} />
      </div>
    );
  return <SoundsPage tab={page.page} state={state} connection={connection} />;
}

function SoundsPage({ tab, state, connection }: { tab: "list" | "settings"; state: SoundsState | null; connection: ConnectionState | null }): ReactElement {
  const offline = connection !== "connected";
  const queue = useSoundsSettings(state);
  const [starters, setStarters] = useState(false);
  const [added, setAdded] = useState<{ title: string; text: string } | null>(null);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const settings = queue.now;
  const full = (state?.sounds.length ?? 0) >= SOUNDS_LIMITS.sounds;

  const head = (
    <PageHeader
      title="Sounds"
      headingId="sounds-title"
      lead={LEAD}
      actions={
        <>
          <Button label="Add the starter sounds" icon="package" disabled={offline || !state} onClick={() => setStarters(true)} />
          <Button
            label="Add a sound"
            icon="plus"
            variant="primary"
            disabled={offline || !state || full}
            title={full ? `You have ${SOUNDS_LIMITS.sounds} sounds, the most there can be. Delete one to add another.` : undefined}
            onClick={() => addSound()}
          />
          {settings && <Switch label="Sounds on" words on={settings.on} disabled={offline} onChange={(on) => queue.set((s) => ({ ...s, on }))} />}
        </>
      }
    />
  );
  if (!state || !settings)
    return (
      <section className="sn-page" aria-labelledby="sounds-title">
        {head}
        <p className="muted">{offline ? "Your sounds show here once ShowSteward's background service is running." : "Loading…"}</p>
      </section>
    );

  const choose = (to: "list" | "settings"): void => {
    location.hash = to === "list" ? "#sounds" : "#sounds/settings";
  };
  const tabKeys = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight" && event.key !== "Home" && event.key !== "End") return;
    event.preventDefault();
    const to = event.key === "ArrowLeft" || event.key === "Home" ? "list" : "settings";
    tabs.current[to === "list" ? 0 : 1]?.focus();
    choose(to);
  };

  return (
    <section className="sn-page" aria-labelledby="sounds-title">
      {head}
      <SoundsMovedNote place="sounds" />
      {added && (
        <Banner
          tone="good"
          icon="check"
          className="sn-banner"
          title={added.title}
          text={added.text}
          asWritten
          actions={<Button label="Close" icon="x" iconOnly size="sm" variant="ghost" onClick={() => setAdded(null)} />}
        />
      )}
      {!settings.on && <Banner tone="warn" icon="volumeoff" className="sn-banner" title="Sounds are off" text={offText(state.sounds)} asWritten />}
      <div className="tabs sn-tabs">
        <div role="tablist" aria-label="Sounds" onKeyDown={tabKeys}>
          {(["list", "settings"] as const).map((t, i) => (
            <button
              key={t}
              ref={(el) => {
                tabs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`sn-tab-${t}`}
              aria-controls="sn-panel"
              aria-selected={tab === t ? "true" : "false"}
              tabIndex={tab === t ? 0 : -1}
              className={tab === t ? "on" : undefined}
              onClick={() => choose(t)}
            >
              {t === "list" ? (
                <>
                  Your sounds <span className="dim num">{state.sounds.length}</span>
                </>
              ) : (
                "Settings"
              )}
            </button>
          ))}
        </div>
      </div>
      <div id="sn-panel" role="tabpanel" aria-labelledby={`sn-tab-${tab}`}>
        {tab === "list" ? (
          <SoundsList state={state} offline={offline} onStarters={() => setStarters(true)} />
        ) : (
          <SoundsSettingsTab state={state} queue={queue} offline={offline} onStarters={() => setStarters(true)} />
        )}
      </div>
      {starters && (
        <StarterSounds
          state={state}
          onClose={() => setStarters(false)}
          onAdded={(names) => {
            setAdded(addedWords(names, settings.waitSeconds));
            if (tab !== "list") choose("list");
          }}
        />
      )}
    </section>
  );
}

function SoundsList({ state, offline, onStarters }: { state: SoundsState; offline: boolean; onStarters: () => void }): ReactElement {
  const [memory, setMemory] = useState(readMemory);
  const [all, setAll] = useState(false);
  const [confirm, confirmDialog] = useConfirm();
  const bridge = useBridge();
  const run = useSoundsRun();
  const points = useTopic("points.state");
  const searchBox = useRef<HTMLInputElement>(null);
  const change = (patch: Partial<ListMemory>): void => {
    const next = { ...memory, ...patch };
    setMemory(next);
    setAll(false);
    keepMemory(next);
  };
  const currencyName = (id: string): string => points?.currencies.find((c) => c.id === id)?.name ?? "Coins";

  if (state.sounds.length === 0)
    return (
      <div className="card sn-empty" data-testid="sounds-empty">
        <div className="empty">
          <Icon name="volume" size="xl" />
          <b>No sounds yet</b>
          <p>{`Add your own sounds and short videos, or start with some of the ${state.starters.all} that come with ShowSteward. Viewers play them by typing # and the name.`}</p>
          <div className="row sn-empty-actions">
            <Button label="Add the starter sounds" size="sm" variant="primary" disabled={offline} onClick={onStarters} />
            <Button label="Add a sound" size="sm" disabled={offline} onClick={() => addSound()} />
          </div>
        </div>
      </div>
    );

  const shown = visibleSounds(state.sounds, memory);
  const rows = all ? shown : shown.slice(0, FIRST_ROWS);
  const none = noneFound(memory.search);

  const remove = async (view: SoundView): Promise<void> => {
    const question = deleteQuestion(view.sound);
    const ok = await confirm({
      ...question,
      confirmLabel: "Delete",
      cancelLabel: "Keep it",
      tone: "danger",
      fallbackFocus: () => document.getElementById("sounds-title"),
    });
    if (ok) await run(() => bridge.request("sounds.remove", { id: view.sound.id }), "Not deleted");
  };

  return (
    <div className="sn-list">
      <div className="row sn-tools">
        <div className="search sn-search">
          <Icon name="search" size="sm" />
          <input
            ref={searchBox}
            className="input"
            type="search"
            placeholder="Find a sound by its name"
            aria-label="Find a sound by its name"
            maxLength={60}
            value={memory.search}
            onChange={(e) => change({ search: e.currentTarget.value })}
          />
        </div>
        <Segmented
          label="Show"
          className="sn-filters"
          value={SOUND_FILTERS.indexOf(memory.filter)}
          options={SOUND_FILTERS.map((f) => ({ label: filterLabel(f, state.sounds) }))}
          onChange={(i) => change({ filter: SOUND_FILTERS[i] ?? "all" })}
        />
        <span className="spacer" />
        <select className="select sn-order" aria-label="Order" value={memory.order} onChange={(e) => change({ order: e.currentTarget.value as SoundOrder })}>
          {SOUND_ORDERS.map((o) => (
            <option key={o} value={o}>
              {ORDER_LABELS[o]}
            </option>
          ))}
        </select>
      </div>
      {shown.length === 0 ? (
        <div className="card sn-none">
          {memory.search.trim() ? (
            <div className="empty">
              <b>{none.title}</b>
              <p>The search looks at names only.</p>
              <div className="row sn-empty-actions">
                <Button
                  label="Clear the search"
                  size="sm"
                  onClick={() => {
                    change({ search: "" });
                    searchBox.current?.focus();
                  }}
                />
                {none.add && (
                  <Button asWritten label={`Add #${none.add}`} size="sm" disabled={offline} onClick={() => addSound({ start: { name: none.add! } })} />
                )}
              </div>
            </div>
          ) : (
            <div className="empty">
              <b>None of your sounds are in this group</b>
              <div className="row sn-empty-actions">
                <Button label="Show all" size="sm" onClick={() => change({ filter: "all" })} />
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="panel sn-table-panel">
          <table className="table sn-table">
            <caption className="sr-only">Your sounds</caption>
            <colgroup>
              <col className="sn-col-on" />
              <col />
              <col className="sn-col-kind" />
              <col className="sn-col-wait" />
              <col className="sn-col-chat" />
              <col className="sn-col-reward" />
              <col className="sn-col-plays" />
              <col className="sn-col-acts" />
            </colgroup>
            <thead>
              <tr>
                <th scope="col">On</th>
                <th scope="col">Sound</th>
                <th scope="col" className="sn-c-kind">
                  Kind
                </th>
                <th scope="col">Wait</th>
                <th scope="col">In chat</th>
                <th scope="col" className="sn-c-reward">
                  Channel point reward
                </th>
                <th scope="col" className="sn-c-plays">
                  Plays
                </th>
                <th scope="col">
                  <span className="sr-only">Test, edit and more</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((view) => (
                <SoundRow key={view.sound.id} view={view} offline={offline} currencyName={currencyName} onDelete={() => void remove(view)} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!all && shown.length > rows.length && (
        <div className="row sn-more">
          <Button label={`Show all ${shown.length}`} size="sm" onClick={() => setAll(true)} />
          <span className="small muted">{shownLine(rows.length, shown.length, memory.order)}</span>
        </div>
      )}
      <p className="small dim sn-foot">
        A sound plays when a message starts with its name, such as <span className="mono">#airhorn</span> or <span className="mono">#airhorn lol</span>. Its
        wait starts when it is asked for in chat, not when its turn comes. A channel point reward plays it whatever the wait. Test plays it on your overlay
        only, skips the wait and costs nothing.
      </p>
      {confirmDialog}
    </div>
  );
}

/** A redraw every tenth of a second while `on`, for "Playing here · 1.2 of 3.0 s". */
function useTicking(on: boolean): void {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!on) return;
    const timer = setInterval(() => setTick((n) => n + 1), 100);
    return () => clearInterval(timer);
  }, [on]);
}

function SoundRow({
  view,
  offline,
  currencyName,
  onDelete,
}: {
  view: SoundView;
  offline: boolean;
  currencyName: (id: string) => string;
  onDelete: () => void;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const run = useSoundsRun();
  const player = useSoundPlayer();
  const more = useRef<HTMLButtonElement>(null);
  const [switching, setSwitching] = useState<boolean | null>(null);
  const [testing, setTesting] = useState(false);
  const { sound } = view;
  const name = `#${sound.name}`;
  const key = `sound:${sound.id}`;
  const playing = player.playing === key;
  useTicking(playing);
  const on = switching ?? sound.on;
  const video = sound.kind === "video";
  const partMs = sound.endMs - sound.startMs;
  const chat = chatCell(sound, currencyName);
  const reward = rewardCell(sound);

  const listen = (): void => player.toggle(key, assetPath(sound.asset), sound.volumePercent / 100, { startMs: sound.startMs, endMs: sound.endMs });
  const setOn = async (next: boolean): Promise<void> => {
    setSwitching(next);
    await run(() => bridge.request("sounds.setOn", { id: sound.id, on: next }), next ? `${name} was not switched on` : `${name} was not switched off`, false);
    setSwitching(null);
  };
  const test = async (): Promise<void> => {
    setTesting(true);
    try {
      const result = await bridge.request("sounds.test", { id: sound.id });
      toaster.show(result.ok ? { kind: "done", title: result.message } : { kind: "problem", title: `${name} did not play`, text: result.message });
    } catch (err) {
      toaster.show({ kind: "problem", title: `${name} did not play`, text: whyNot(err, NO_ANSWER) });
    } finally {
      setTesting(false);
    }
  };
  const openMenu = (event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>): void => {
    if ((event.target as Element).closest(".menu")) return;
    event.preventDefault();
    more.current?.click();
  };

  return (
    <tr
      className={[playing && "sn-now", !on && "off"].filter(Boolean).join(" ") || undefined}
      data-sound={sound.name}
      onContextMenu={openMenu}
      onKeyDown={(event) => {
        if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) openMenu(event);
      }}
    >
      <td>
        <Switch label={`${name} on`} on={on} disabled={offline} onChange={(next) => void setOn(next)} />
      </td>
      <td>
        <div className="sn-snd">
          <Button
            label={playing ? `Stop ${name}` : video ? `Watch ${name}` : `Listen to ${name}`}
            asWritten
            title={playing ? "Stop" : video ? "Watch here" : "Listen here"}
            icon={playing ? "pause" : "play"}
            iconOnly
            size="sm"
            variant="ghost"
            className={playing ? "sn-playing" : undefined}
            onClick={listen}
          />
          {video ? (
            <VideoThumb asset={sound.asset} startMs={sound.startMs} playing={playing} />
          ) : (
            <WaveThumb asset={sound.asset} startMs={sound.startMs} endMs={sound.endMs} />
          )}
          <div className="grow sn-snd-text">
            <a className="sn-nm" href={soundRoute(sound.id)}>
              {name}
            </a>
            {view.problem && !playing ? (
              <span className="sn-f sn-problem">
                <Icon name="alert" size="sm" /> {view.problem}
              </span>
            ) : (
              <span className="sn-f">{playing ? playingLine(player.position(), partMs) : fileLine(sound)}</span>
            )}
          </div>
        </div>
      </td>
      <td className="small sn-c-kind">
        {video && <Icon name="video" size="sm" />} {kindCell(sound)}
      </td>
      <td className="small num">{waitWords(sound.waitSeconds)}</td>
      <td className={chat.dim ? "small dim" : "small"} title={chat.title}>
        {chat.text}
      </td>
      <td className={reward ? "small sn-c-reward" : "small dim sn-c-reward"}>
        {reward ? (
          <>
            <Icon name="award" size="sm" /> {reward.title} · <span className="num">{reward.cost}</span>
            {!view.rewardSent && <span className="sn-unsent"> · Not on Twitch yet</span>}
          </>
        ) : (
          "None"
        )}
      </td>
      <td className="num sn-c-plays">{view.plays.toLocaleString("en-GB")}</td>
      <td>
        <div className="row end sn-acts">
          <Button
            label="Test"
            size="sm"
            variant="ghost"
            className="sn-wide"
            aria-label={`Test ${name} on stream`}
            busy={testing}
            disabled={offline}
            onClick={() => void test()}
          />
          <a className="btn sm sn-wide" href={soundRoute(sound.id)} aria-label={`Edit ${name}`}>
            Edit
          </a>
          <MenuButton
            label={`More for ${name}`}
            align="right"
            trigger={
              <button ref={more} type="button" className="btn ghost icon sm" aria-label={`More for ${name}`} title="More">
                <Icon name="more" size="sm" />
              </button>
            }
            items={() => [
              { label: playing ? "Stop" : "Listen here", icon: playing ? "pause" : "play", onSelect: listen },
              { label: "Test on stream", icon: "tv", onSelect: () => void test() },
              { label: "Edit", icon: "edit", onSelect: () => void (location.hash = soundRoute(sound.id)) },
              {
                label: `Copy ${name}`,
                icon: "copy",
                onSelect: () =>
                  void copyText(name).then((copied) =>
                    toaster.show(copied ? { kind: "done", title: `Copied ${name}` } : { kind: "problem", title: "Not copied" }),
                  ),
              },
              { label: "Duplicate", icon: "copy", onSelect: () => void run(() => bridge.request("sounds.duplicate", { id: sound.id }), "Not duplicated") },
              { label: "Delete…", icon: "trash", danger: true, divider: true, onSelect: onDelete },
            ]}
          />
        </div>
      </td>
    </tr>
  );
}

/** The small waveform of the part that plays, read once the row is in view. */
function WaveThumb({ asset, startMs, endMs }: { asset: string; startMs: number; endMs: number }): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(typeof IntersectionObserver === "undefined");
  useEffect(() => {
    const el = box.current;
    if (seen || !el) return;
    const observer = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setSeen(true));
    observer.observe(el);
    return () => observer.disconnect();
  }, [seen]);
  const wave = useWave(seen ? asset : null);
  const ready = wave.kind === "ready" ? wave.wave : null;
  return (
    <div className="sn-at" ref={box} aria-hidden="true">
      {ready && (
        <WaveBars
          className="sn-at-bars"
          peaks={peaksBetween(ready.envelope, startMs, Math.max(startMs + 1, endMs), barsFor(44))}
          height={18}
          loudest={ready.loudest}
        />
      )}
    </div>
  );
}

/** A video's first frame of its part, playing without sound while it plays here (the sound comes from the window's player). */
function VideoThumb({ asset, startMs, playing }: { asset: string; startMs: number; playing: boolean }): ReactElement {
  const video = useRef<HTMLVideoElement>(null);
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    const el = video.current;
    if (!el) return;
    if (playing) {
      el.currentTime = startMs / 1000;
      void el.play().catch(() => undefined);
    } else {
      el.pause();
      el.currentTime = startMs / 1000;
    }
  }, [playing, startMs]);
  if (broken)
    return (
      <div className="sn-vt" aria-hidden="true">
        <Icon name="video" size="sm" />
      </div>
    );
  return (
    <video
      ref={video}
      className="sn-vt"
      src={`${assetPath(asset)}#t=${(startMs / 1000).toFixed(1)}`}
      muted
      playsInline
      preload="metadata"
      aria-hidden="true"
      onError={() => setBroken(true)}
    />
  );
}
