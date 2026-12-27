/**
 * Sound configuration (mock-up S-A09, docs/v2/mockups/animation.html #S-A09), at
 * #animations/<id>/sound: pick a sound, trim it, set how loud it is, and decide how it behaves
 * alongside music and muted alerts. Opened from the Simple view's Sound "More", the inspector's
 * "Sound settings", and a double click on a sound clip in the timeline.
 *
 *   Pick a sound   the streamer's own sounds ("Yours") and then the built-in ones, from the media
 *                  library (`assets.list`), each playable, long names on two lines; "Add your own"
 *                  opens the asset picker, which adds files from this computer.
 *   The sound      "Hear it" (what the stream hears: trim, fades, volume), the waveform with its trim
 *                  handles (drag, arrow keys, or type the times), volume, fades, when it starts,
 *                  lowering the music, what it does while alerts are muted, and which volume
 *                  control it counts under.
 *
 * An animation can have more than one sound: the screen works on the selected one. "Sounds in this
 * animation" (UX-083) lists them all, with when each starts, how long it is heard and how loud;
 * choosing a row changes that one, and "Add another sound" at its head adds one. It sits beside the
 * sound's settings, or above them when the page is narrow.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactElement } from "react";
import { assetPath, type Asset, type AnimationDocument, type SoundLayer } from "@showsteward/protocol";
import { Banner, Chip, EmptyState, Icon, Segmented, sliderFill } from "@showsteward/ui";
import type { ShowStewardBridge } from "../../../../bridge/api.js";
import { AssetPicker } from "../../../assets/asset-picker.js";
import { useSoundPlayer } from "../../../assets/media.js";
import { setSoundVolume } from "../editor-simple.js";
import { primaryId } from "../editor-store.js";
import { useEditorState, type EditorApi } from "../use-editor.js";
import { hearSound, stopHearing, useHearing, useWave } from "./sound-audio.js";
import { addSound, changeSound, currentSound, removeSound, setBus, setDuck, setFade, setStart, setTrim, setWhenMuted, soundLayers } from "./sound-commands.js";
import {
  cutWords,
  fadeRoom,
  parseSeconds,
  seconds,
  secondsWords,
  soundLine,
  soundPlace,
  soundRowWords,
  soundSpan,
  startChoice,
  type StartChoice,
} from "./sound-format.js";
import { BigWave } from "./sound-wave.js";

// ---------- the media library's sounds ----------

interface SoundLibrary {
  readonly assets: readonly Asset[] | null;
  readonly failed: string | null;
  reload(): void;
}

function useSoundLibrary(bridge: ShowStewardBridge): SoundLibrary {
  const [assets, setAssets] = useState<readonly Asset[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let current = true;
    bridge.request("assets.list", { kind: "sound" }).then(
      (list) => {
        if (!current) return;
        setAssets(list.assets.filter((a) => a.kind === "sound"));
        setFailed(null);
      },
      (err: unknown) => current && setFailed(err instanceof Error ? err.message : String(err)),
    );
    return () => {
      current = false;
    };
  }, [bridge, round]);
  return { assets, failed, reload: () => setRound((n) => n + 1) };
}

// ---------- a typed time ----------

function TimeInput({ label, ms, disabled, onCommit }: { label: string; ms: number; disabled: boolean; onCommit: (ms: number) => void }): ReactElement {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = (): void => {
    if (draft === null) return;
    const v = parseSeconds(draft);
    setDraft(null);
    if (v !== null && v !== ms) onCommit(v);
  };
  return (
    <span className="snd-time">
      <input
        className="input num"
        type="text"
        inputMode="decimal"
        aria-label={`${label}, in seconds`}
        value={draft ?? seconds(ms)}
        style={{ width: `${Math.max(4, (draft ?? seconds(ms)).length) + 1}ch` }}
        disabled={disabled}
        onChange={(e) => setDraft(e.currentTarget.value)}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          else if (e.key === "Escape" && draft !== null) {
            e.preventDefault();
            e.stopPropagation();
            setDraft(null);
          }
        }}
      />
      <b className="num"> s</b>
    </span>
  );
}

// ---------- the screen ----------

/** The list's key for its "No sound" row (asset ids never start with "#"). */
const NO_SOUND = "#none";

export function SoundScreen({ editor }: { editor: EditorApi }): ReactElement {
  const { store, bridge, toaster } = editor;
  const doc = useEditorState(store, (s) => s.doc);
  const readOnly = useEditorState(store, (s) => s.readOnly);
  const selected = useEditorState(store, (s) => primaryId(s));
  const library = useSoundLibrary(bridge);
  const preview = useSoundPlayer();
  const [search, setSearch] = useState("");
  const [picking, setPicking] = useState<"this" | "another" | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const sound = currentSound(doc, selected);
  const all = soundLayers(doc);
  const listId = useId();

  // Leaving the screen stops what it was playing.
  useEffect(() => () => stopHearing(), []);

  const choose = (asset: Pick<Asset, "id" | "name" | "durationMs">, another = false): void => {
    if (!another && sound) editor.run(changeSound(sound.id, asset));
    else if (editor.run(addSound(asset))) toaster.show({ kind: "done", title: another ? "Another sound added" : "Sound added" });
  };
  const noSound = (): void => {
    if (sound && editor.run(removeSound(sound.id))) toaster.show({ kind: "done", title: "Sound taken out. Undo with Ctrl Z" });
  };

  const assets = library.assets ?? [];
  const words = search.trim().toLowerCase();
  const found = words ? assets.filter((a) => a.name.toLowerCase().includes(words)) : assets;
  // "Yours" first, then "Built-in" (UX-083), each in the media library's order.
  const groups = [
    { key: "yours", title: "Yours", list: found.filter((a) => a.origin !== "built-in") },
    { key: "built-in", title: "Built-in", list: found.filter((a) => a.origin === "built-in") },
  ];
  const shown = groups.flatMap((g) => g.list);
  const asset = sound ? assets.find((a) => a.id === sound.asset) : undefined;

  // The list is one stop for Tab: Up and Down move through it, Left and Right reach a row's play button.
  const rowKeys = [...shown.map((a) => a.id), ...(words ? [] : [NO_SOUND])];
  const activeRow = active !== null && rowKeys.includes(active) ? active : sound && rowKeys.includes(sound.asset) ? sound.asset : (rowKeys[0] ?? null);
  const listKeys = (event: KeyboardEvent<HTMLDivElement>): void => {
    const el = document.activeElement as HTMLElement | null;
    const row = el?.closest<HTMLElement>(".item");
    if (!row || !event.currentTarget.contains(row)) return;
    const rows = [...event.currentTarget.querySelectorAll<HTMLElement>(".item")];
    const col = el?.dataset.col ?? "pick";
    const cell = (r: HTMLElement | undefined, c: string): HTMLElement | null =>
      r?.querySelector<HTMLElement>(`[data-col="${c}"]`) ?? r?.querySelector<HTMLElement>('[data-col="pick"]') ?? null;
    const at = rows.indexOf(row);
    let to: HTMLElement | null = null;
    if (event.key === "ArrowDown" || event.key === "ArrowUp")
      to = cell(rows[Math.max(0, Math.min(rows.length - 1, at + (event.key === "ArrowDown" ? 1 : -1)))], col);
    else if (event.key === "ArrowLeft") to = cell(row, "play");
    else if (event.key === "ArrowRight") to = cell(row, "pick");
    else if (event.key === "Home") to = cell(rows[0], "pick");
    else if (event.key === "End") to = cell(rows.at(-1), "pick");
    if (!to) return;
    event.preventDefault();
    to.focus();
  };

  return (
    <div className="as-body snd">
      <aside className="pane snd-pane" aria-label="Pick a sound">
        <div className="pane-h">
          <h3 aria-level={2}>Pick a sound</h3>
          <span className="spacer" />
          <button type="button" className="btn ghost sm" disabled={readOnly} onClick={() => setPicking("this")}>
            <Icon name="upload" size="sm" /> Add your own
          </button>
        </div>
        <div className="snd-search">
          <div className="search">
            <Icon name="search" size="sm" />
            <input
              className="input"
              type="search"
              placeholder="Search sounds"
              aria-label="Search sounds"
              value={search}
              onChange={(e) => setSearch(e.currentTarget.value)}
            />
          </div>
        </div>
        <div
          className="scroll grow list snd-list"
          role="group"
          aria-label="Sounds. Up and Down move through them; Left reaches a sound's play button."
          onKeyDown={listKeys}
        >
          {library.failed ? (
            <p className="small error snd-list-note">Your sounds could not be listed. {library.failed}</p>
          ) : !library.assets ? (
            <p className="small muted snd-list-note">Loading your sounds…</p>
          ) : shown.length === 0 && words ? (
            <p className="small muted snd-list-note">No sounds match "{search.trim()}".</p>
          ) : null}
          {groups.map((g, gi) => {
            const last = gi === groups.length - 1;
            if (g.list.length === 0 && !(last && library.assets && !words)) return null;
            return (
              <div key={g.key} className="snd-group">
                <h4 aria-level={3} id={`${listId}-${g.key}`} className="snd-group-h">
                  {g.title}
                </h4>
                <div role="list" aria-labelledby={`${listId}-${g.key}`}>
                  {g.list.map((a) => {
                    const on = sound?.asset === a.id;
                    const playing = preview.playing === a.id;
                    return (
                      <div key={a.id} role="listitem" className={on ? "item on" : "item hover"}>
                        <button
                          type="button"
                          className="btn icon sm"
                          data-col="play"
                          tabIndex={-1}
                          onFocus={() => setActive(a.id)}
                          aria-label={playing ? `Stop ${a.name}` : `Play ${a.name}`}
                          title={playing ? "Stop" : "Play the whole file"}
                          aria-pressed={playing}
                          onClick={() => {
                            stopHearing();
                            preview.toggle(a.id, assetPath(a.id));
                          }}
                        >
                          <Icon name={playing ? "pause" : "play"} size="sm" />
                        </button>
                        <button
                          type="button"
                          className="snd-pick grow"
                          data-col="pick"
                          tabIndex={activeRow === a.id ? 0 : -1}
                          aria-pressed={on}
                          onFocus={() => setActive(a.id)}
                          onClick={() => !on && choose(a)}
                        >
                          <span className="t snd-two" title={a.name}>
                            {a.name}
                          </span>
                          <span className="s">{soundLine(a)}</span>
                        </button>
                        {on && <Icon name="check" size="sm" className="snd-check" />}
                      </div>
                    );
                  })}
                  {last && library.assets && !words && (
                    <div role="listitem" className={sound ? "item hover" : "item on"}>
                      <Icon name="micoff" className="snd-none-icon" />
                      <button
                        type="button"
                        className="snd-pick grow"
                        data-col="pick"
                        tabIndex={activeRow === NO_SOUND ? 0 : -1}
                        aria-pressed={!sound}
                        onFocus={() => setActive(NO_SOUND)}
                        onClick={noSound}
                      >
                        <span className="t">No sound</span>
                        <span className="s">{all.length > 1 ? "Take this sound out of the animation" : "The animation plays silently"}</span>
                      </button>
                      {!sound && <Icon name="check" size="sm" className="snd-check" />}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </aside>
      <div className="content snd-content">
        <div className={sound ? "snd-split" : "snd-split is-none"}>
          {sound && (
            <SoundsInAnimation
              all={all}
              sound={sound}
              doc={doc}
              assets={assets}
              readOnly={readOnly}
              onChoose={(id) => store.select([id])}
              onAdd={() => setPicking("another")}
            />
          )}
          <div className="col snd-col">
            {readOnly && (
              <Banner
                tone="info"
                title="This is a built-in animation"
                text='Its sound can be heard here but not changed. Use "Duplicate and edit" in the editor to make your own copy.'
              />
            )}
            {sound ? (
              <SoundSettings key={sound.id} editor={editor} doc={doc} sound={sound} asset={asset} library={library} readOnly={readOnly} />
            ) : (
              <>
                <div className="row">
                  <h2>No sound</h2>
                </div>
                <EmptyState icon="micoff" title="This animation plays silently" text="Pick a sound on the left to play with it, or add one of your own." />
              </>
            )}
            <div className="banner info">
              <Icon name="obs" />
              <div className="grow">
                <b>Where you will hear it</b>
                <span>
                  On stream, this sound comes through the overlay source of the scene on air, "ShowSteward Overlay:" and its layout's name, in the OBS mixer.
                  Here in the Studio it plays through your normal speakers so you can check it without OBS.
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
      {picking && (
        <AssetPicker
          kind="sound"
          current={picking === "this" ? (sound?.asset ?? null) : null}
          onPick={(a) => choose(a, picking === "another")}
          onClose={() => {
            setPicking(null);
            library.reload();
          }}
        />
      )}
    </div>
  );
}

// ---------- the animation's sounds (UX-083) ----------

interface SoundsProps {
  all: readonly SoundLayer[];
  sound: SoundLayer;
  doc: AnimationDocument;
  assets: readonly Asset[];
  readOnly: boolean;
  onChoose: (id: string) => void;
  onAdd: () => void;
}

/** S-A09 "Sounds in this animation": one row a sound (name, when it starts, how long it is heard, how loud), the chosen one lit; Up and Down choose. */
function SoundsInAnimation({ all, sound, doc, assets, readOnly, onChoose, onAdd }: SoundsProps): ReactElement {
  const headId = useId();
  const rows = useRef<HTMLDivElement>(null);
  const keys = (event: KeyboardEvent<HTMLDivElement>): void => {
    const at = all.findIndex((l) => l.id === sound.id);
    let to = -1;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") to = Math.min(all.length - 1, at + 1);
    else if (event.key === "ArrowUp" || event.key === "ArrowLeft") to = Math.max(0, at - 1);
    else if (event.key === "Home") to = 0;
    else if (event.key === "End") to = all.length - 1;
    const next = all[to];
    if (!next) return;
    event.preventDefault();
    onChoose(next.id);
    rows.current?.querySelectorAll<HTMLElement>('[role="radio"]')[to]?.focus();
  };
  return (
    <div className="card snd-layers">
      <div className="row snd-layers-h">
        <b id={headId}>Sounds in this animation</b>
        <span className="dim num">{all.length}</span>
        <span className="spacer" />
        <button type="button" className="btn ghost sm" disabled={readOnly} onClick={onAdd}>
          <Icon name="plus" size="sm" /> Add another sound
        </button>
      </div>
      <div ref={rows} role="radiogroup" aria-label="Sound to change" aria-describedby={headId} onKeyDown={keys}>
        {all.map((l) => {
          const on = l.id === sound.id;
          const file = assets.find((a) => a.id === l.asset);
          const words = soundRowWords(doc, l, file?.durationMs ?? null);
          const name = file?.name ?? l.name;
          return (
            <button
              key={l.id}
              type="button"
              role="radio"
              aria-checked={on}
              tabIndex={on ? 0 : -1}
              className={on ? "snd-layer on" : "snd-layer"}
              title={name}
              onClick={() => onChoose(l.id)}
            >
              <Icon name="volume" size="sm" />
              <b className="snd-layer-name">{name}</b>
              <span className="small muted truncate">{words.starts}</span>
              <span className="num small muted">{words.length}</span>
              <span className="num small muted">{words.volume}</span>
            </button>
          );
        })}
      </div>
      {all.length === 1 && <p className="small muted snd-layers-note">An animation can play more than one sound, such as a whoosh and then a chime.</p>}
    </div>
  );
}

// ---------- the chosen sound ----------

const DUCKS = [
  { duck: "little", label: "A little" },
  { duck: "half", label: "By half" },
  { duck: "lot", label: "A lot" },
] as const;

interface SettingsProps {
  editor: EditorApi;
  doc: AnimationDocument;
  sound: SoundLayer;
  asset: Asset | undefined;
  library: SoundLibrary;
  readOnly: boolean;
}

function SoundSettings({ editor, doc, sound, asset, library, readOnly }: SettingsProps): ReactElement {
  const { store, toaster } = editor;
  const ids = { volume: useId(), fadeIn: useId(), fadeOut: useId(), trim: useId(), starts: useId(), muted: useId() };
  const wave = useWave(sound.asset);
  const hearing = useHearing();
  const preview = useSoundPlayer();
  const fileMs = wave.kind === "ready" ? wave.wave.durationMs : (asset?.durationMs ?? null);
  const span = soundSpan(sound, fileMs ?? 0);
  const place = soundPlace(doc, sound, fileMs);
  const cut = cutWords(place);
  const off = readOnly || fileMs === null;
  const [lastDuck, setLastDuck] = useState<"little" | "half" | "lot">(sound.duck === "off" ? "half" : sound.duck);
  const heard = hearing?.key === sound.id;
  const missing = !!library.assets && !asset;

  useEffect(() => {
    if (sound.duck !== "off") setLastDuck(sound.duck);
  }, [sound.duck]);

  const hear = (): void => {
    if (heard) {
      stopHearing();
      return;
    }
    preview.stop();
    void hearSound(sound.id, store.getState().doc, sound, (message) =>
      toaster.show({ kind: "problem", title: "The sound could not be played", text: message }),
    );
  };

  const trim = (start: number, end: number): void => {
    if (fileMs !== null) editor.run(setTrim(sound.id, start, end, fileMs));
  };
  const start = startChoice(doc, sound);
  const markers = doc.markers;
  const startOptions: { choice: StartChoice; label: string; unavailable?: boolean; tooltip?: string }[] = [
    { choice: { kind: "animation" }, label: "With the animation" },
  ];
  if (markers.length === 0)
    startOptions.push({
      choice: { kind: "marker", name: "" },
      label: "At a marker",
      unavailable: true,
      tooltip: "This animation has no markers. Markers are added on the timeline.",
    });
  else if (markers.length === 1)
    for (const m of markers) startOptions.push({ choice: { kind: "marker", name: m.name }, label: `At marker "${m.name}" (${secondsWords(m.t)})` });
  else startOptions.push({ choice: { kind: "marker", name: start.kind === "marker" ? start.name : markers[0]!.name }, label: "At a marker" });
  startOptions.push({ choice: { kind: "time", ms: place.start }, label: "At a time I choose" });
  const startIndex = startOptions.findIndex(
    (o) => o.choice.kind === start.kind && (start.kind !== "marker" || markers.length > 1 || (o.choice.kind === "marker" && o.choice.name === start.name)),
  );

  const fadeSlider = (which: "in" | "out", id: string): ReactElement => {
    const value = which === "in" ? sound.fadeInMs : sound.fadeOutMs;
    const room = fileMs === null ? 0 : fadeRoom(sound, which, fileMs);
    const max = Math.max(room, value, 10);
    return (
      <div className="field">
        <label htmlFor={id}>{which === "in" ? "Fade in" : "Fade out"}</label>
        <div className="row">
          <input
            id={id}
            type="range"
            className="slider"
            min={0}
            max={max}
            step={10}
            value={value}
            style={sliderFill(value, 0, max)}
            disabled={off || room === 0}
            aria-valuetext={secondsWords(value)}
            onChange={(e) => fileMs !== null && editor.run(setFade(sound.id, which, Number(e.currentTarget.value), fileMs))}
            onPointerUp={store.settle}
            onBlur={store.settle}
          />
          <span className="num small muted snd-num">{secondsWords(value)}</span>
        </div>
      </div>
    );
  };

  return (
    <>
      <div className="row snd-title">
        <h2 className="truncate">{asset?.name ?? sound.name}</h2>
        {missing && <Chip tone="bad">File missing</Chip>}
        <span className="spacer" />
        <button type="button" className="btn" aria-pressed={heard} disabled={missing} onClick={hear}>
          <Icon name={heard ? "stop" : "play"} size="sm" /> {heard ? "Stop" : "Hear it"}
        </button>
      </div>
      {missing && (
        <Banner
          tone="bad"
          title="This sound's file is not in your media library"
          text="It may have been removed. Pick another sound on the left, or add the file again."
        />
      )}

      <div className="field" role="group" aria-labelledby={ids.trim}>
        <label id={ids.trim}>Trim</label>
        <BigWave layer={sound} wave={wave} fileMs={fileMs} disabled={off} onTrim={trim} onSettle={store.settle} />
        <div className="row small muted snd-times">
          <span>
            Starts at <TimeInput label="Starts at" ms={span.start} disabled={off} onCommit={(v) => trim(v, span.end)} />
          </span>
          <span className="spacer" />
          <span>
            Plays for <TimeInput label="Plays for" ms={span.plays} disabled={off} onCommit={(v) => trim(span.start, span.start + v)} />
          </span>
          <span className="spacer" />
          <span>
            Ends at <TimeInput label="Ends at" ms={span.end} disabled={off} onCommit={(v) => trim(span.start, v)} /> of{" "}
            <span className="num">{seconds(span.file)} s</span>
          </span>
        </div>
        <span className="help">Drag the pink handles to cut silence from the start or a long tail from the end. The original file is not changed.</span>
        {cut && (
          <span className="small snd-cut-note" role="note">
            <Icon name="alert" size="sm" /> {cut}
          </span>
        )}
      </div>

      <div className="grid g3">
        <div className="field">
          <label htmlFor={ids.volume}>Volume</label>
          <div className="row">
            <input
              id={ids.volume}
              type="range"
              className="slider accent"
              min={0}
              max={100}
              value={Math.round(sound.volume * 100)}
              style={sliderFill(Math.round(sound.volume * 100), 0, 100)}
              disabled={readOnly}
              aria-valuetext={`${Math.round(sound.volume * 100)}%`}
              onChange={(e) => editor.run(setSoundVolume(sound.id, Number(e.currentTarget.value) / 100))}
              onPointerUp={store.settle}
              onBlur={store.settle}
            />
            <span className="num small muted snd-num">{Math.round(sound.volume * 100)}%</span>
          </div>
        </div>
        {fadeSlider("in", ids.fadeIn)}
        {fadeSlider("out", ids.fadeOut)}
      </div>

      <div className="field" role="group" aria-labelledby={ids.starts}>
        <label id={ids.starts}>Starts</label>
        <div className="row wrap">
          <Segmented
            label="When the sound starts"
            value={startIndex}
            onChange={(i) => {
              const o = startOptions[i];
              if (o && !o.unavailable) editor.run(setStart(sound.id, o.choice));
            }}
            options={startOptions.map((o) => ({
              label: <>{o.label}</>,
              unavailable: readOnly || !!o.unavailable,
              ...(o.tooltip ? { tooltip: o.tooltip } : {}),
            }))}
          />
          {start.kind === "marker" && markers.length > 1 && (
            <select
              className="select snd-marker"
              aria-label="Marker"
              value={start.name}
              disabled={readOnly}
              onChange={(e) => editor.run(setStart(sound.id, { kind: "marker", name: e.currentTarget.value }))}
            >
              {markers.map((m) => (
                <option key={m.name} value={m.name}>
                  {`"${m.name}" (${secondsWords(m.t)})`}
                </option>
              ))}
            </select>
          )}
          {start.kind === "time" && (
            <span className="small muted">
              at{" "}
              <TimeInput
                label="Starts at, in the animation"
                ms={start.ms}
                disabled={readOnly}
                onCommit={(v) => editor.run(setStart(sound.id, { kind: "time", ms: v }))}
              />{" "}
              of {secondsWords(doc.durationMs)}
            </span>
          )}
        </div>
      </div>

      <div className="card snd-settings">
        <div className="setting">
          <Icon name="music" />
          <div className="grow">
            <b>Lower the music while this plays</b>
            <span>Music in the "ShowSteward Music" source dips, then comes back up when the sound ends.</span>
          </div>
          <Segmented
            label="How far the music dips"
            value={DUCKS.findIndex((d) => d.duck === (sound.duck === "off" ? lastDuck : sound.duck))}
            onChange={(i) => {
              const d = DUCKS[i];
              if (!d) return;
              setLastDuck(d.duck);
              editor.run(setDuck(sound.id, d.duck));
            }}
            options={DUCKS.map((d) => ({ label: d.label, unavailable: readOnly || sound.duck === "off" }))}
          />
          <input
            className="switch"
            type="checkbox"
            role="switch"
            aria-label="Lower the music while this plays"
            checked={sound.duck !== "off"}
            disabled={readOnly}
            onChange={(e) => editor.run(setDuck(sound.id, e.currentTarget.checked ? lastDuck : "off"))}
          />
        </div>
        <div className="setting snd-setting-top">
          <Icon name="bell" />
          <div className="grow" role="radiogroup" aria-labelledby={ids.muted}>
            <b id={ids.muted}>When alerts are muted</b>
            <span>You can mute alerts from the dashboard or a deck button. Choose what this sound does then.</span>
            <div className="col snd-radios">
              <label className="check">
                <input
                  type="radio"
                  className="radio"
                  name={ids.muted}
                  checked={sound.whenMuted === "silent"}
                  disabled={readOnly}
                  onChange={() => editor.run(setWhenMuted(sound.id, "silent"))}
                />{" "}
                Stay silent too <span className="dim small">(recommended)</span>
              </label>
              <label className="check">
                <input
                  type="radio"
                  className="radio"
                  name={ids.muted}
                  checked={sound.whenMuted === "play"}
                  disabled={readOnly}
                  onChange={() => editor.run(setWhenMuted(sound.id, "play"))}
                />{" "}
                Play anyway, because this sound matters
              </label>
            </div>
          </div>
        </div>
        <div className="setting">
          <Icon name="sliders" />
          <div className="grow">
            <b>Counts as</b>
            <span>Decides which volume control on the dashboard moves it.</span>
          </div>
          <Segmented
            label="Counts as"
            value={sound.bus === "alerts" ? 0 : 1}
            onChange={(i) => editor.run(setBus(sound.id, i === 0 ? "alerts" : "effects"))}
            options={[
              { label: "Alert sounds", unavailable: readOnly },
              { label: "Effect sounds", unavailable: readOnly },
            ]}
          />
        </div>
      </div>
    </>
  );
}
