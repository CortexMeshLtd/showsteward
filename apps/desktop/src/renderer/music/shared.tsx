/**
 * The music pieces every part shares (the library's pages, the set-up pages, the dashboard's Music
 * panel): what is playing, a track as a row, the source and label chips, cover art, and the player bar.
 *
 *   const music = useMusicState();       what is playing, its position counting on by itself
 *   <TrackRow track={t} />               a row on any list, with its "..." menu
 *   <Artwork src={t.artwork} of={t.title} size={32} />
 *   <LabelChoice ... />                  the label chip that opens "Label for this source"
 */
import { createContext, useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from "react";
import {
  MUSIC_LABEL_WORDS,
  MUSIC_LABELS,
  MUSIC_LIMITS,
  MUSIC_PROVIDER_WORDS,
  type MusicLabel,
  type MusicProviderId,
  type MusicStateView,
  type MusicTrack,
} from "@showsteward/protocol";
import { Button, Chip, Field, Icon, Slider, Tooltip, type IconName, type IconSize } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { useMusicConnected, useMusicTopic } from "./topics.js";
import { useDelayedSave } from "../shell/delayed-save.js";
import { PathText } from "../shell/path-text.js";
import { Popover } from "../shell/popover.js";
import { useSavedText, type SaveText } from "../shell/saved-text.js";
import { useMusicActions } from "./actions.js";
import { ExcludeButton } from "./exclude-button.js";
import { artColour, artistLine, lengthWords, matchParts, numberWords, positionNow, sameTrack, timeWords, trackKey } from "./music-format.js";
import { TrackMenu, type TrackMenuItem } from "./track-menu.js";
// The track lists (UX-087, UX-094).
import type { MusicSelection } from "@showsteward/protocol";
import { useToaster } from "@showsteward/ui";
import { MARKS_CHANGED } from "./actions.js";
import { countWords, keyOf } from "./music-format.js";
import { ALL_TICKED, isTicked, nextSort, NO_TICKS, tickedPlaces, tickRow, type Ticks, type TrackSort, type TrackSortBy } from "./track-list.js";
import { AddToPlaylistButton } from "./track-menu.js";
import { Grip, Windowed } from "./windowed.js";

export { lengthWords, timeWords } from "./music-format.js";

/**
 * The whole of a line that can be cut short (`.truncate`), as its tooltip (UX-145), so a long name
 * reads on hover without opening it: `<div className="t truncate" {...cutTitle(track.title)}>`.
 */
export const cutTitle = (text: string | null | undefined): { title?: string } => (text ? { title: text } : {});

// ---------- what is playing ----------

/**
 * What is playing, or null before the first answer. While it plays, `positionSec` counts on between
 * messages (`at` goes with it), once a second, and stands still while the background service is away. `{ tick: false }` gives the state as it was sent, for
 * a screen that shows no position, so it is not drawn every second.
 */
export function useMusicState({ tick = true }: { tick?: boolean } = {}): MusicStateView | null {
  const sent = useMusicTopic("music.state");
  const connected = useMusicConnected();
  const [now, setNow] = useState(() => Date.now());
  const playing = tick && sent?.status === "playing";
  useEffect(() => {
    setNow(Date.now());
    if (!playing || !connected) return;
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [playing, connected, sent]);
  if (!sent || !playing) return sent;
  const at = Math.max(now, sent.at);
  return { ...sent, positionSec: positionNow(sent, at), at };
}

/** The track playing (or paused) now, for the speaker mark on its row in any list; null when none. */
export function useNowPlaying(): MusicTrack | null {
  const state = useMusicState({ tick: false });
  return state && state.status !== "idle" && state.status !== "stopped" ? state.track : null;
}

// ---------- chips ----------

export const PROVIDER_ICONS: Readonly<Record<MusicProviderId, IconName>> = { local: "folder", plex: "disc", web: "external", app: "monitor" };

/** "Local" or "Plex" (or "Web", "App" in what is playing), with anything after it ("Local · D:\Music"), or other words in its place. */
/** "Local", "Plex · Attic · Music", or "Local ·" and a folder by its own name with the path it is in cut at the start (`path`, UX-026). */
export function SourceChip({
  provider,
  detail,
  path,
  children,
}: {
  provider: MusicProviderId;
  detail?: string;
  path?: string;
  children?: string;
}): ReactElement {
  return (
    <Chip icon={PROVIDER_ICONS[provider]} className={detail || path ? "mus-chip-long" : undefined}>
      {path ? (
        <>
          <span className="mus-chip-lead">{`${MUSIC_PROVIDER_WORDS[provider]} ·`}</span>
          <PathText path={path} inline />
        </>
      ) : detail ? (
        <span className="truncate" {...cutTitle(`${MUSIC_PROVIDER_WORDS[provider]} · ${detail}`)}>{`${MUSIC_PROVIDER_WORDS[provider]} · ${detail}`}</span>
      ) : (
        <>{children ?? MUSIC_PROVIDER_WORDS[provider]}</>
      )}
    </Chip>
  );
}

const LABEL_LOOK: Readonly<Record<MusicLabel, { tone: "good" | "bad"; icon: IconName; says: string }>> = {
  stream: { tone: "good", icon: "check", says: "Viewers hear it, and so do you." },
  "listen-only": { tone: "bad", icon: "ban", says: "Skipped while you're live." },
};

/** The streamer excluded it (S-M18). */
export const ExcludedChip = (): ReactElement => <Chip icon="ban">Excluded</Chip>;

/** "Play on stream" or "Do not stream". */
export function LabelChip({ label }: { label: MusicLabel }): ReactElement {
  const look = LABEL_LOOK[label];
  return (
    <Chip tone={look.tone} icon={look.icon}>
      {MUSIC_LABEL_WORDS[label]}
    </Chip>
  );
}

export interface LabelChoiceProps {
  /** Makes its button's id; one for each place on a screen. */
  id: string;
  /** What is labelled, for its spoken name: "Stream music". */
  name: string;
  label: MusicLabel;
  disabled?: boolean;
  onLabel: (label: MusicLabel) => void;
  /** A folder inside another one: whether it has a label of its own, and how it goes back to following the folder it is in. */
  inside?: { own: boolean; onFollow: () => void };
  /** The streamer's own note about the source, where one can be kept; it saves itself. */
  note?: { text: string; save: SaveText };
  /** "What the labels mean": opens S-M16 (setup/about-labels.tsx). */
  onAbout: () => void;
}

/** The label chip as a button: it opens the two labels, the streamer's note, and what the labels mean. */
export function LabelChoice({ id, name, label, disabled, onLabel, inside, note, onAbout }: LabelChoiceProps): ReactElement {
  const look = LABEL_LOOK[label];
  /** The one it has by itself; null while it follows the folder it is in. */
  const own = inside && !inside.own ? null : label;
  if (disabled) return <LabelChip label={label} />;
  return (
    <Popover
      id={id}
      trigger={
        <>
          <Icon name={look.icon} size="sm" /> {MUSIC_LABEL_WORDS[label]} <Icon name="down" size="sm" />
        </>
      }
      triggerClass={own ? `chip mus-label-btn ${look.tone}` : "chip mus-label-btn"}
      triggerLabel={`${name}: ${MUSIC_LABEL_WORDS[label]}${own ? "" : ", as the folder it is in"}. Change the label`}
      label={`Label for ${name}`}
      className="mus-label-pop"
    >
      {(close) => (
        <>
          <h4>{inside ? "Label for this folder" : "Label for this source"}</h4>
          {MUSIC_LABELS.map((choice) => (
            <button
              key={choice}
              type="button"
              className="mus-label-option"
              aria-pressed={choice === own}
              onClick={() => {
                close();
                if (choice !== own) onLabel(choice);
              }}
            >
              <Icon name={LABEL_LOOK[choice].icon} className={LABEL_LOOK[choice].tone} />
              <span className="grow">
                <b>{MUSIC_LABEL_WORDS[choice]}</b>
                <span className="small muted">{LABEL_LOOK[choice].says}</span>
              </span>
              {choice === own && <Icon name="check" size="sm" />}
            </button>
          ))}
          {inside && (
            <button
              type="button"
              className="mus-label-option"
              aria-pressed={own === null}
              onClick={() => {
                close();
                if (own !== null) inside.onFollow();
              }}
            >
              <Icon name="folder" />
              <span className="grow">
                <b>The same as the folder it is in</b>
                <span className="small muted">It changes when that one does.</span>
              </span>
              {own === null && <Icon name="check" size="sm" />}
            </button>
          )}
          <hr />
          {note && <LabelNote name={name} text={note.text} save={note.save} />}
          <button
            type="button"
            onClick={() => {
              close();
              onAbout();
            }}
          >
            <Icon name="info" /> What the labels mean
          </button>
        </>
      )}
    </Popover>
  );
}

function LabelNote({ name, text, save }: { name: string; text: string; save: SaveText }): ReactElement {
  const box = useSavedText(text, save, `The note for ${name}`);
  return (
    <div className="mus-label-note">
      <Field label="Your note (optional)" error={box.error ?? undefined}>
        <input className="input" maxLength={MUSIC_LIMITS.note} placeholder="For example: bought on Bandcamp" {...box.bind} />
      </Field>
    </div>
  );
}

// ---------- cover art ----------

export interface ArtworkProps {
  /** A track's, album's, artist's or playlist's `artwork`: "/music-art/..." or null. */
  src?: string | null;
  /** What picks the colour when there is no picture: an album's title, so its tracks match. */
  of: string;
  /** Width in px; "fill" takes its box's width. */
  size?: number | "fill";
  icon?: IconName;
  iconSize?: IconSize;
  round?: boolean;
  /** One of the colours ("a3") in place of the one `of` picks. */
  tone?: string;
  /** Dimmed: its server can't be reached. */
  faded?: boolean;
}

/**
 * Cover art, or a coloured square. Decorative: the words beside it say what it is. The window serves
 * "/music-art/..." itself, from the Core's overlay server (window/security.ts), as it does the media
 * library's pictures, so its content rules stay as strict as they are.
 */
export function Artwork({ src = null, of, size = 32, icon, iconSize, round, tone, faded }: ArtworkProps): ReactElement {
  const [broken, setBroken] = useState<string | null>(null);
  const shown = src !== null && src.startsWith("/music-art/") && broken !== src ? src : null;
  const style: CSSProperties | undefined = size === "fill" ? undefined : { width: `${size}px` };
  return (
    <div
      className={["mus-art", tone ?? artColour(of), size === "fill" && "fill", round && "round", faded && "faded"].filter(Boolean).join(" ")}
      style={style}
      aria-hidden="true"
    >
      {shown ? (
        <img src={shown} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setBroken(shown)} />
      ) : icon ? (
        <Icon name={icon} size={iconSize} />
      ) : null}
    </div>
  );
}

// ---------- a track as a row ----------

/** `text` with the words looked for in bold (S-M07). */
export function Matched({ text, query }: { text: string; query?: string }): ReactElement {
  if (!query) return <>{text}</>;
  return <>{matchParts(text, query).map((part, i) => (i % 2 === 1 ? <b key={i}>{part}</b> : part))}</>;
}

/** One of a track list's three columns of words: its heading, and what it shows and is sorted by. */
export interface TrackColumn {
  head: string;
  by: Exclude<TrackSortBy, "number" | "length">;
}
export const TITLE_COLUMN: TrackColumn = { head: "Title", by: "title" };
export const ARTIST_COLUMN: TrackColumn = { head: "Artist", by: "artist" };
export const ALBUM_COLUMN: TrackColumn = { head: "Album", by: "album" };

/**
 * The columns of a track list (UX-087, mock-up docs/v2/audit/mockups/music-lists.html): every row and the
 * headings line up in them, all the way down. app.css sizes them; by the list's own width the third column
 * folds away under 960 px, and under 760 px the second goes under the first as a second line.
 */
export interface TrackColumns {
  /** A tick box on each row, and one in the headings for every row (UX-094). */
  ticks: boolean;
  /** "#": the row's place or number (with its grip on a list in play order), or the time it played. */
  num: "number" | "time" | null;
  art: boolean;
  a: TrackColumn;
  b: TrackColumn | null;
  c: TrackColumn | null;
  /** The source as a small icon, with its name in a tooltip. */
  source: boolean;
  /** The label, only where it is not "Play on stream", and why a track will be passed over. */
  label: boolean;
  /** One more column's heading, for what the row puts in its `extra` ("Excluded", with when). */
  extra: string | null;
}

/** A list that sets no columns: Home's "Recently played". */
const PLAIN_COLUMNS: TrackColumns = {
  ticks: false,
  num: null,
  art: true,
  a: TITLE_COLUMN,
  b: ARTIST_COLUMN,
  c: ALBUM_COLUMN,
  source: true,
  label: true,
  extra: null,
};
const ColumnsContext = createContext<TrackColumns>(PLAIN_COLUMNS);

/** The list's classes for its columns (app.css `.mus-table`). */
const columnClasses = (c: TrackColumns): string =>
  [
    "mus-table",
    c.ticks && "t-ticks",
    c.num === "number" && "t-num",
    c.num === "time" && "t-time",
    !c.art && "t-no-art",
    !c.b && "t-no-b",
    !c.c && "t-no-c",
    !c.source && "t-no-src",
    !c.label && "t-no-label",
    c.extra && "t-extra",
  ]
    .filter(Boolean)
    .join(" ");

const SOURCE_PLACE: Readonly<Record<MusicProviderId, string>> = { local: "On this computer", plex: "On Plex", web: "In the web player", app: "In another app" };

/** What a column shows for a track. */
function cellWords(track: MusicTrack, column: TrackColumn, name: string | undefined): string {
  switch (column.by) {
    case "name":
      return name ?? track.title;
    case "title":
      return track.title;
    case "artist":
      return track.artist || "Unknown artist";
    case "album":
      return track.album ?? "";
  }
}

/** A row's tick box. */
export interface TrackTick {
  on: boolean;
  /** `range`: Shift was held, so every row from the one ticked last is ticked too. */
  onTick: (on: boolean, range: boolean) => void;
}

export interface TrackRowProps {
  track: MusicTrack;
  /** Its tick box, on a list whose rows can be ticked (TrackTable gives it). */
  tick?: TrackTick;
  /** In the "#" column: its place ("12"), its number on the album, or the time it played ("21:04"). */
  number?: string;
  /** It can be moved: its grip takes the number's place on hover (a playlist, the queue). */
  grip?: boolean;
  /** It is the one playing now. */
  playing?: boolean;
  /** Dimmed: it will be passed over, or it can't play. Absent: worked out from the track. */
  dimmed?: boolean;
  /** Shown in a "name" column: a file's name on S-M02. */
  name?: string;
  /** Why it will be passed over, or anything else to say ("requested by Sam"). Absent: the track's own reason, if any. */
  note?: string | null;
  /** The words looked for, in bold (S-M07). */
  query?: string;
  /** More for its "..." menu, at the end ("Remove from this playlist"). */
  menu?: readonly TrackMenuItem[];
  /** In the extra column (TrackColumns.extra). */
  extra?: ReactNode;
  /** In place of the "..." menu. */
  end?: ReactNode;
  /** -1 in a list that is one stop for Tab, for every row but the current one. */
  tab?: 0 | -1;
  /** Double-click, Enter and the button on its cover play it, unless this says otherwise (null: nothing). */
  onPlay?: (() => void) | null;
}

/**
 * A track on any list, as one line in the list's columns (UX-087). On hover and focus it shows its tick box,
 * its grip and a play button on its cover; Enter on it plays it (UX-094). Put it in an element with
 * role="listitem", or in a TrackTable.
 */
export function TrackRow({
  track,
  tick,
  number,
  grip = false,
  playing = false,
  dimmed,
  name,
  note,
  query,
  menu,
  extra,
  end,
  tab = 0,
  onPlay,
}: TrackRowProps): ReactElement {
  const columns = useContext(ColumnsContext);
  const { play } = useMusicActions();
  const passedOver = track.excluded && !playing;
  const why =
    note !== undefined
      ? note
      : !track.available
        ? (track.why ?? "can't play now")
        : passedOver
          ? "passed over"
          : track.label === "listen-only"
            ? "skipped while you're live"
            : null;
  const dim = dimmed ?? (!track.available || passedOver || track.label === "listen-only");
  const go = onPlay === undefined ? () => void play({ kind: "tracks", tracks: [{ provider: track.provider, id: track.id }] }, track.title) : onPlay;
  const playButton = go && (
    <button type="button" className="mus-play-over" data-col="play" tabIndex={tab} aria-label={`Play ${track.title}`} title="Play" onClick={go}>
      <Icon name="play" size="sm" />
    </button>
  );
  const speaker = <Icon name="volume" size="sm" className="mus-playing" label="Playing now" />;
  // Only a label that is not the usual one has a chip (UX-087); the menu's foot says every track's.
  const chip = track.excluded ? (
    <Chip icon="ban">
      <span className="mus-chip-words">Excluded</span>
    </Chip>
  ) : !track.available ? (
    <Chip tone="warn" icon="alert">
      <span className="mus-chip-words">Can't play</span>
    </Chip>
  ) : track.label === "listen-only" ? (
    <Chip tone="bad" icon="ban">
      <span className="mus-chip-words">{MUSIC_LABEL_WORDS["listen-only"]}</span>
    </Chip>
  ) : null;
  const words = (column: TrackColumn): ReactElement => {
    const text = cellWords(track, column, name);
    return (
      <span className="truncate" title={text || undefined}>
        <Matched text={text} query={query} />
      </span>
    );
  };
  const a = cellWords(track, columns.a, name);
  return (
    <div
      className={["item hover mus-track", playing && "on", dim && "skip", tick?.on && "ticked"].filter(Boolean).join(" ")}
      onDoubleClick={(event) => {
        // A double click on a button or box in the row is that control's own.
        if (go && !(event.target as Element).closest("button, input, a, .menu")) go();
      }}
      onKeyDown={(event) => {
        // Enter plays the row: on the row itself, its tick box or its grip. Its buttons and menus keep their own.
        if (event.key !== "Enter" || !go || event.defaultPrevented) return;
        const target = event.target as Element;
        if (target.closest("a, .menu, [role=menu], [role=dialog]") || (target.closest("button") && !target.closest('[data-col="grip"]'))) return;
        event.preventDefault();
        go();
      }}
    >
      {columns.ticks && (
        <span className="mus-c-tick">
          {tick && (
            <input
              type="checkbox"
              className="box"
              checked={tick.on}
              tabIndex={tab}
              data-col="tick"
              aria-label={track.title}
              title="Shift and click ticks every row between"
              onClick={(event) => tick.onTick(event.currentTarget.checked, event.shiftKey)}
              // The click sets it, with the rows between when Shift is held.
              onChange={() => undefined}
            />
          )}
        </span>
      )}
      {columns.num && (
        <span className="mus-c-num">
          {playing ? speaker : <span className="dim num mus-num">{number}</span>}
          {grip && <Grip name={track.title} tab={tab} />}
          {!columns.art && !grip && playButton}
        </span>
      )}
      {columns.art && (
        <span className="mus-c-art">
          <Artwork src={track.artwork} of={track.album ?? track.title} size={24} />
          {playing && !columns.num && speaker}
          {playButton}
        </span>
      )}
      <span className="mus-c-a">
        <span className="t truncate" title={a}>
          <Matched text={a} query={query} />
        </span>
        {/* In a narrow list the second column goes here, under the first. */}
        {columns.b && <span className="s">{words(columns.b)}</span>}
      </span>
      {columns.b && <span className="mus-c-b">{words(columns.b)}</span>}
      {columns.c && <span className="mus-c-c">{words(columns.c)}</span>}
      {columns.source && (
        <span className="mus-c-src" title={SOURCE_PLACE[track.provider]}>
          <Icon name={PROVIDER_ICONS[track.provider]} size="sm" />
          <span className="sr-only">{SOURCE_PLACE[track.provider]}</span>
        </span>
      )}
      {columns.label && (
        <span className="mus-c-label" title={why ?? undefined}>
          {chip}
          {why && (chip ? <span className="sr-only">{` · ${why}`}</span> : <span className="small dim truncate">{why}</span>)}
        </span>
      )}
      {columns.extra && <span className="mus-c-extra">{extra}</span>}
      <span className="dim num mus-c-len">{lengthWords(track.durationMs)}</span>
      <span className="mus-c-end">{end === undefined ? <TrackMenu track={track} more={menu} tab={tab} /> : end}</span>
    </div>
  );
}

/** A row's place while its page is read, in the list's columns. */
export const RowGap = (): ReactElement => (
  <div className="item mus-track is-waiting">
    <span className="mus-c-a">
      <span className="mus-gap-bar" />
    </span>
  </div>
);

// ---------- a list of tracks: its headings, its ticks and the ticked bar (UX-087, UX-094) ----------

/** How a heading's sort is said: the first way, then the other. */
const SORT_WORDS = { words: ["A to Z", "Z to A"], number: ["lowest first", "highest first"], length: ["shortest first", "longest first"] } as const;

/** The column headings, which sort the list when `sort` is given. */
function TrackHead({
  columns,
  sort,
  ticked,
  count,
  onTickAll,
}: {
  columns: TrackColumns;
  sort?: TrackSortChoice;
  ticked: number;
  count: number;
  onTickAll: (on: boolean) => void;
}): ReactElement {
  const box = useRef<HTMLInputElement>(null);
  const some = ticked > 0 && ticked < count;
  useEffect(() => {
    if (box.current) box.current.indeterminate = some;
  }, [some]);
  const head = (words: string, by: TrackSortBy): ReactNode => {
    if (!sort) return words;
    const on = sort.value?.by === by ? sort.value : null;
    const order = SORT_WORDS[by === "length" || by === "number" ? by : "words"];
    const now = on ? `sorted ${on.down ? order[1] : order[0]}` : "not sorted";
    const name = words === "#" ? "Number" : words;
    return (
      <button
        type="button"
        className="mus-sort hit"
        aria-label={`${name}, ${now}. Sort by ${name.toLowerCase()}`}
        onClick={() => sort.set(nextSort(sort.value, by))}
      >
        <span className="truncate">{words}</span>
        {on && <Icon name={on.down ? "down" : "up"} size="sm" />}
      </button>
    );
  };
  return (
    <div className="mus-thead">
      {columns.ticks && (
        <span className="mus-c-tick">
          <input
            ref={box}
            type="checkbox"
            className="box"
            checked={count > 0 && ticked === count}
            aria-label="Tick every track"
            title="Tick every track"
            onChange={(event) => onTickAll(event.currentTarget.checked)}
          />
        </span>
      )}
      {columns.num && <span className="mus-c-num">{columns.num === "time" ? "Played" : head("#", "number")}</span>}
      {columns.art && <span className="mus-c-art" />}
      <span className="mus-c-a">{head(columns.a.head, columns.a.by)}</span>
      {columns.b && <span className="mus-c-b">{head(columns.b.head, columns.b.by)}</span>}
      {columns.c && <span className="mus-c-c">{head(columns.c.head, columns.c.by)}</span>}
      {columns.source && <span className="mus-c-src" />}
      {columns.label && <span className="mus-c-label">Label</span>}
      {columns.extra && <span className="mus-c-extra">{columns.extra}</span>}
      <span className="mus-c-len">{head("Time", "length")}</span>
      <span className="mus-c-end" />
    </div>
  );
}

const UNDO_MS = 10_000;

/** Excludes several tracks, or puts them back, with one message and one Undo (UX-094). One goes as a track's menu does. */
function useExcludeMany(): (tracks: readonly MusicTrack[], on: boolean) => Promise<void> {
  const bridge = useBridge();
  const toaster = useToaster();
  const actions = useMusicActions();
  const many = async (tracks: readonly MusicTrack[], on: boolean): Promise<void> => {
    const change = tracks.filter((t) => t.excluded !== on);
    if (change.length === 1) await actions.exclude(change[0]!, on);
    if (change.length < 2) return;
    const done: MusicTrack[] = [];
    await actions.attempt(on ? "Not every track was excluded" : "Not every track was put back", async () => {
      try {
        for (const track of change) {
          await bridge.request("music.exclude", { track: keyOf(track), on });
          done.push(track);
        }
      } finally {
        window.dispatchEvent(new Event(MARKS_CHANGED));
      }
    });
    if (done.length === 0) return;
    const what = countWords(done.length, "track");
    toaster.show(
      on
        ? {
            kind: "done",
            icon: "ban",
            title: `${what} excluded`,
            text: "They won't play again. Your files and Plex aren't touched.",
            lifetimeMs: UNDO_MS,
            // They are excluded now, whatever they were when they were ticked.
            action: {
              label: "Undo",
              run: () =>
                void many(
                  done.map((track) => ({ ...track, excluded: true })),
                  false,
                ),
            },
          }
        : { kind: "done", title: `${what} can play again` },
    );
  };
  return many;
}

/**
 * What can be done with the ticked tracks, on every list that has ticks (UX-094): Play, Play next, Add to
 * queue, Add to playlist, and Exclude (Put back when all of them are excluded). `more` goes after them
 * ("Remove from playlist").
 */
export function TickedBar({ tracks, onClear, more }: { tracks: readonly MusicTrack[]; onClear: () => void; more?: ReactNode }): ReactElement {
  const { play, queue } = useMusicActions();
  const excludeMany = useExcludeMany();
  const some: MusicSelection = { kind: "tracks", tracks: tracks.slice(0, MUSIC_LIMITS.selection).map(keyOf) };
  const words = tracks.length === 1 ? tracks[0]!.title : countWords(tracks.length, "track");
  const back = tracks.every((t) => t.excluded);
  return (
    <div className="row wrap mus-ticked" role="group" aria-label="Ticked tracks">
      <b role="status">{`${numberWords(tracks.length)} ticked`}</b>
      {tracks.length > MUSIC_LIMITS.selection && <span className="small muted">{`The first ${numberWords(MUSIC_LIMITS.selection)} are used.`}</span>}
      <span className="spacer" />
      <Button label="Play" icon="play" size="sm" variant="primary" onClick={() => void play(some, words)} />
      <Button label="Play next" size="sm" onClick={() => void queue(some, words, true)} />
      <Button label="Add to queue" size="sm" onClick={() => void queue(some, words)} />
      <AddToPlaylistButton selection={some} size="sm" name={words} />
      <Button label={back ? "Put back" : "Exclude"} icon={back ? "refresh" : "ban"} size="sm" onClick={() => void excludeMany(tracks, !back)} />
      {more}
      <Button label="Untick all" title="Untick all" icon="x" iconOnly variant="ghost" size="sm" onClick={onClear} />
    </div>
  );
}

/** A column heading's sort, kept by the page (useTrackSort in page-parts.tsx). */
export interface TrackSortChoice {
  value: TrackSort | null;
  set: (next: TrackSort | null) => void;
}

/** A ticked row: where it is in the list as shown, and its track. */
export interface TickedRow {
  index: number;
  track: MusicTrack;
}

export interface TrackTableProps {
  /** The list's spoken name ("Tracks in Boss fights"). */
  label: string;
  count: number;
  /** What is at a place, the same wherever it moves to; null while it is being read. */
  itemKey: (index: number) => string | null;
  /** The track at a place; undefined while it is being read. */
  trackAt: (index: number) => MusicTrack | undefined;
  /** Its columns, where they are not Home's (ticks off, no "#", Title, Artist, Album, source and label). */
  columns: Partial<TrackColumns>;
  /** The headings sort the list (not a list in play order: a playlist, the queue). */
  sort?: TrackSortChoice;
  onSpan?: (from: number, to: number) => void;
  onMove?: (from: number, to: number) => void;
  /** A list read a page at a time: "Tick every track" asks for the rest of it, and ticks it as it comes. */
  wantAll?: () => void;
  /** More for the ticked bar ("Remove from playlist"); `untick` clears the ticks. */
  barMore?: (ticked: readonly TickedRow[], untick: () => void) => ReactNode;
  /** A short list (search's, 200 at most): every row is drawn at once. */
  drawAll?: boolean;
  /** A row: a TrackRow given `tick`. */
  children: (index: number, tab: 0 | -1, tick: TrackTick | undefined) => ReactNode;
  className?: string;
}

/**
 * A list of tracks as a table (UX-087, UX-094): the ticked bar when something is ticked, the column headings,
 * and the rows, of which only those in view are drawn (Windowed). Rows are as tall as the density says.
 */
export function TrackTable({
  label,
  count,
  itemKey,
  trackAt,
  columns,
  sort,
  onSpan,
  onMove,
  wantAll,
  barMore,
  drawAll = false,
  children,
  className,
}: TrackTableProps): ReactElement {
  const {
    ticks: canTick = false,
    num = null,
    art = true,
    a = TITLE_COLUMN,
    b = ARTIST_COLUMN,
    c = ALBUM_COLUMN,
    source = true,
    label: labels = true,
    extra = null,
  } = columns;
  const set = useMemo<TrackColumns>(
    () => ({ ticks: canTick, num, art, a, b, c, source, label: labels, extra }),
    [canTick, num, art, a, b, c, source, labels, extra],
  );
  const [ticks, setTicks] = useState<Ticks>(NO_TICKS);
  const places = canTick ? tickedPlaces(ticks, count, itemKey) : [];
  const chosen: TickedRow[] = [];
  for (const index of places) {
    const track = trackAt(index);
    if (track) chosen.push({ index, track });
  }
  const untick = (): void => setTicks(NO_TICKS);
  return (
    <ColumnsContext.Provider value={set}>
      <div className={[columnClasses(set), className].filter(Boolean).join(" ")}>
        {chosen.length > 0 && <TickedBar tracks={chosen.map((row) => row.track)} onClear={untick} more={barMore?.(chosen, untick)} />}
        <div className="card mus-rows">
          <TrackHead
            columns={set}
            sort={sort}
            // Every row ticked counts the rows still being read, so its box is ticked, not half.
            ticked={canTick && ticks.all && ticks.keys.size === 0 ? count : places.length}
            count={count}
            onTickAll={(on) => {
              setTicks(on ? ALL_TICKED : NO_TICKS);
              if (on) wantAll?.();
            }}
          />
          <Windowed count={count} label={label} itemKey={itemKey} row="track" onSpan={onSpan} onMove={onMove} spare={drawAll ? count : undefined}>
            {(i, tab) =>
              children(
                i,
                tab,
                canTick ? { on: isTicked(ticks, itemKey(i)), onTick: (on, range) => setTicks((was) => tickRow(was, count, itemKey, i, on, range)) } : undefined,
              )
            }
          </Windowed>
        </div>
      </div>
    </ColumnsContext.Provider>
  );
}

// ---------- the player bar ----------

/** One value at a time, the newest last: a slider sends while it is dragged without queueing up old places. */
function useNewest(send: (value: number) => Promise<unknown>): (value: number) => void {
  const latest = useRef(send);
  latest.current = send;
  const waiting = useRef<{ value: number } | null>(null);
  const busy = useRef(false);
  return (value) => {
    waiting.current = { value };
    if (busy.current) return;
    busy.current = true;
    void (async () => {
      while (waiting.current) {
        const { value: next } = waiting.current;
        waiting.current = null;
        await latest.current(next).catch(() => undefined);
      }
      busy.current = false;
    })();
  };
}

/** A value being dragged: it shows at once and gives way to the Core's own once that has caught up, or once `of` is something else. */
function useDraft(sent: number, of = ""): [shown: number, setDraft: (value: number) => void] {
  const [draft, setDraft] = useState<{ value: number; of: string } | null>(null);
  useEffect(() => {
    if (draft === null) return;
    const timer = setTimeout(() => setDraft(null), 1_500);
    return () => clearTimeout(timer);
  }, [draft]);
  return [draft?.of === of ? draft.value : sent, (value) => setDraft({ value, of })];
}

/**
 * The slider for the place in a track, held by the mouse: which track was taken hold of. When that one
 * ends, what is left of the drag belongs to no track (`ours` is false) until the mouse lets go.
 */
export function useHeldTrack(track: MusicTrack | null): { hold: () => void; letGo: () => void; held: () => boolean; ours: () => boolean } {
  const held = useRef<MusicTrack | null>(null);
  return {
    hold: () => (held.current = track),
    letGo: () => (held.current = null),
    held: () => held.current !== null,
    ours: () => track !== null && (held.current === null || sameTrack(held.current, track)),
  };
}

/** Where the track is, with its slider (the bar, the queue's "Now playing" card and the dashboard's panel). */
export function SeekBar({ state }: { state: MusicStateView }): ReactElement {
  const { seek } = useMusicActions();
  // The track moves once the slider rests, not at every step on the way.
  const save = useDelayedSave<"seek", { to: number; track: MusicTrack }>(200, (_key, { to, track }) => void seek(to, track));
  const { track, durationSec: length } = state;
  const [at, setDraft] = useDraft(state.positionSec, track ? trackKey(track) : "");
  const hand = useHeldTrack(track);
  const connected = useMusicConnected();
  const still = track === null || length <= 0 || state.playingFrom === "web" || !connected;
  return (
    <div className="row small num mus-seek">
      <span>{timeWords(at)}</span>
      <Slider
        className="slider accent"
        min={0}
        max={Math.max(1, Math.floor(length))}
        step={1}
        value={Math.min(Math.floor(at), Math.max(1, Math.floor(length)))}
        disabled={still}
        aria-label="Place in the track"
        aria-valuetext={`${timeWords(at)} of ${timeWords(length)}`}
        onPointerDown={hand.hold}
        onPointerUp={hand.letGo}
        onPointerCancel={hand.letGo}
        onChange={(event) => {
          if (!track || !hand.ours()) return;
          const to = Number(event.currentTarget.value);
          setDraft(to);
          save.later("seek", { to, track });
        }}
      />
      <span>{timeWords(length)}</span>
    </div>
  );
}

/** "Stream" or "Listen", its slider and its number. */
export function VolumeSlider({ output, state }: { output: "stream" | "listen"; state: MusicStateView | null }): ReactElement {
  const { setVolume } = useMusicActions();
  const connected = useMusicConnected();
  const send = useNewest((percent) => setVolume(output, percent / 100));
  const sent = Math.round((output === "stream" ? (state?.streamVolume ?? 0) : (state?.listenVolume ?? 0)) * 100);
  const [percent, setDraft] = useDraft(sent);
  const name = output === "stream" ? "Stream" : "Listen";
  const what = output === "stream" ? "How loud the music is on stream" : "How loud the music is for you";
  return (
    <div className="row small mus-volume" title={what}>
      <Icon name={output === "stream" ? "tv" : "headphones"} size="sm" />
      <span className="mus-volume-name">{name}</span>
      <Slider
        value={percent}
        disabled={state === null || !connected}
        aria-label={what}
        onChange={(event) => {
          const to = Number(event.currentTarget.value);
          setDraft(to);
          send(to);
        }}
      />
      <span className="num">{percent}</span>
    </div>
  );
}

const REPEAT_WORDS = { off: "Repeat: off", all: "Repeat: the whole list", one: "Repeat: this track" } as const;
const REPEAT_NEXT = { off: "all", all: "one", one: "off" } as const;

/** Shuffle, previous, play or pause, next, repeat. */
export function TransportButtons({ state, modes = true }: { state: MusicStateView | null; modes?: boolean }): ReactElement {
  const { control, setMode } = useMusicActions();
  const connected = useMusicConnected();
  const on = state?.status === "playing" || state?.status === "loading";
  const idle = !connected || state === null || (state.track === null && state.queueCount === 0);
  const repeat = state?.repeat ?? "off";
  return (
    <div className="row mus-transport">
      {modes && (
        <Button
          label="Shuffle"
          title="Shuffle"
          icon="shuffle"
          iconOnly
          variant="ghost"
          size="sm"
          pressed={state?.shuffle ?? false}
          disabled={!connected || state === null}
          onClick={() => void setMode({ shuffle: !state?.shuffle })}
        />
      )}
      <Button label="Previous" title="Previous" icon="prev" iconOnly variant="ghost" disabled={idle} onClick={() => void control("previous")} />
      <Button
        label={on ? "Pause" : "Play"}
        title={on ? "Pause" : "Play"}
        icon={on ? "pause" : "play"}
        iconOnly
        variant={idle ? "default" : "primary"}
        className="music-play"
        disabled={idle}
        onClick={() => void control(on ? "pause" : "play")}
      />
      <Button label="Next" title="Next" icon="next" iconOnly variant="ghost" disabled={idle} onClick={() => void control("next")} />
      {modes && (
        <Button
          label={REPEAT_WORDS[repeat]}
          title={REPEAT_WORDS[repeat]}
          icon="repeat"
          iconOnly
          variant="ghost"
          size="sm"
          className={repeat === "one" ? "music-repeat-one" : undefined}
          pressed={repeat !== "off"}
          disabled={!connected || state === null}
          onClick={() => void setMode({ repeat: REPEAT_NEXT[repeat] })}
        />
      )}
    </div>
  );
}

/** "Playing on stream", "Only you hear it" or "Not known", while a track is on. */
function ReachChip({ state, connected }: { state: MusicStateView | null; connected: boolean }): ReactElement | null {
  const sounding = state?.status === "playing" || state?.status === "loading";
  if (!connected) return <Chip>Not known</Chip>;
  if (state?.onStream)
    return (
      <span className="chip accent" title="Music is reaching your stream">
        <span className="dot live" /> Playing on stream
      </span>
    );
  return sounding ? (
    <Chip icon="headphones" className="mus-only-you">
      Only you hear it
    </Chip>
  ) : null;
}

/** The track's source and label as one small mark, with both in its tooltip (UX-086): the label's own icon and colour. */
function LabelMark({ track }: { track: MusicTrack }): ReactElement {
  const look = LABEL_LOOK[track.label];
  const says = `${MUSIC_PROVIDER_WORDS[track.provider]} · ${MUSIC_LABEL_WORDS[track.label]}`;
  return (
    <span className={`mus-bar-mark ${look.tone}`} role="img" aria-label={says} title={says}>
      <Icon name={look.icon} size="sm" />
    </span>
  );
}

/** Both volumes behind one button, for the compact bar (UX-086), with whether the music reaches the stream. */
function VolumesButton({ state, connected }: { state: MusicStateView | null; connected: boolean }): ReactElement {
  const levels = `Stream ${Math.round((state?.streamVolume ?? 0) * 100)}, Listen ${Math.round((state?.listenVolume ?? 0) * 100)}`;
  return (
    <div className="mus-bar-vol" title={`Volumes: ${levels}`}>
      <Popover
        id="mus-bar-volumes"
        trigger={<Icon name={state && state.streamVolume === 0 && state.listenVolume === 0 ? "volumeoff" : "volume"} size="sm" />}
        triggerClass="btn ghost sm icon"
        triggerLabel={`Volumes: ${levels}`}
        label="Volumes"
        className="mus-vol-pop"
      >
        {() => (
          // Up and Down move a slider here, not between the controls.
          <div className="col mus-vol-sliders" onKeyDown={(event) => (event.key === "ArrowUp" || event.key === "ArrowDown") && event.stopPropagation()}>
            {state?.track && (
              <div className="row">
                <ReachChip state={state} connected={connected} />
              </div>
            )}
            <VolumeSlider output="stream" state={state} />
            <VolumeSlider output="listen" state={state} />
          </div>
        )}
      </Popover>
    </div>
  );
}

/**
 * The bar along the bottom of every music page: what is playing, its buttons, and both volumes. One
 * height in every state, 72 px (UX-086). The `@container mus-frame` rules in app.css give it three
 * shapes: three columns with words; from 1,000 to 1,400 px the volumes without their words; and under
 * 1,000 px compact, the seek line along its top edge, the buttons as icons and the volumes behind one button.
 * `onQueue`: the queue's own page is open.
 */
export function PlayerBar({ onQueue = false }: { onQueue?: boolean } = {}): ReactElement {
  const bridge = useBridge();
  const state = useMusicState();
  const connected = useMusicConnected();
  const track = state?.track ?? null;
  const queued = numberWords(state?.queueCount ?? 0);
  const byLine = track ? [artistLine(track), state?.requestedBy && `requested by ${state.requestedBy}`].filter(Boolean).join(" · ") : "";
  return (
    <footer className="mus-bar" aria-label="Player" data-toasts-above="" data-track={track ? "" : undefined}>
      <div className="row mus-bar-now">
        {track ? (
          <Artwork src={track.artwork} of={track.album ?? track.title} size={48} icon="music" />
        ) : (
          <div className="mus-art none" aria-hidden="true">
            <Icon name="music" />
          </div>
        )}
        <div className="grow mus-bar-words">
          {track ? (
            <>
              <div className="truncate mus-bar-title" title={track.title}>
                {track.title}
              </div>
              <div className="row small mus-bar-by">
                <LabelMark track={track} />
                <span className="muted truncate" {...cutTitle(byLine)}>
                  {byLine}
                </span>
              </div>
            </>
          ) : (
            <>
              <div className="muted truncate">Nothing playing</div>
              <div className="dim small">{state && !state.hasMusic ? "Add some music to begin" : "Choose something to play"}</div>
            </>
          )}
        </div>
        {/* A problem is a warning mark with the words in its tooltip, so the bar keeps its height (UX-086). */}
        {state?.problem && (
          <>
            <Tooltip text={state.problem} asWritten placement="top">
              <span className="mus-bar-problem" role="img" aria-label={state.problem} tabIndex={0}>
                <Icon name="alert" size="sm" />
              </span>
            </Tooltip>
            <span className="sr-only" role="status">
              {state.problem}
            </span>
          </>
        )}
      </div>
      <div className="col mus-bar-mid">
        <TransportButtons state={state} modes={track !== null} />
        {state && track && <SeekBar state={state} />}
      </div>
      <div className="row mus-bar-end">
        {track && (
          <div className="row mus-bar-does">
            {state && (
              <span className="small num mus-bar-time" aria-hidden="true">
                {`${timeWords(state.positionSec)} / ${timeWords(state.durationSec)}`}
              </span>
            )}
            <span className="mus-bar-reach">
              <ReachChip state={state} connected={connected} />
            </span>
            <ExcludeButton state={state} connected={connected} />
            <a
              className="btn ghost sm mus-queue"
              aria-current={onQueue ? "page" : undefined}
              href="#music/queue"
              title={`Queue: ${queued}`}
              onClick={(event) => {
                // In the dashboard the queue opens in the Studio.
                if (location.pathname.endsWith("/studio.html")) return;
                event.preventDefault();
                void bridge.windows.open("studio", "#music/queue");
              }}
            >
              <Icon name="layers" size="sm" />
              <span className="mus-queue-words">
                Queue <span className="dim">{queued}</span>
              </span>
            </a>
          </div>
        )}
        <div className="mus-bar-volumes">
          <VolumeSlider output="stream" state={state} />
          <VolumeSlider output="listen" state={state} />
        </div>
        <VolumesButton state={state} connected={connected} />
      </div>
    </footer>
  );
}
