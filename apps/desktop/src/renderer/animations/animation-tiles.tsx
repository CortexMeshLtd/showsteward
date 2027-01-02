/** The tiles animations are shown as, and what narrows them down: in a folder (S-O86) and when one is chosen (S-O89). */
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode, type RefObject } from "react";
import { type AnimationEntry, type PlayerTheme } from "@showsteward/protocol";
import { Icon } from "@showsteward/ui";
import { useAlertClock } from "../alert-looks/time-line.js";
import { lessMotion } from "../less-motion.js";
import { AnimationPicture, AnimationShown } from "./animation-picture.js";
import { GROUPS, seconds, tileWords, usedByWords, type FolderFilter } from "./animations-format.js";

/** True while the box is narrower than this. */
export function useNarrow(box: RefObject<HTMLElement | null>, below: number): boolean {
  const [narrow, setNarrow] = useState(false);
  useLayoutEffect(() => {
    const el = box.current!;
    const measure = (): void => setNarrow(el.clientWidth < below);
    measure();
    const sizes = new ResizeObserver(measure);
    sizes.observe(el);
    return () => sizes.disconnect();
  }, [box, below]);
  return narrow;
}

export function SearchBox({
  value,
  label,
  placeholder,
  onChange,
}: {
  value: string;
  label: string;
  placeholder: string;
  onChange: (value: string) => void;
}): ReactElement {
  return (
    <span className="af-find">
      <Icon name="search" size="sm" />
      <input
        type="search"
        className="input"
        value={value}
        placeholder={placeholder}
        aria-label={label}
        spellCheck={false}
        onChange={(e) => onChange(e.currentTarget.value)}
      />
    </span>
  );
}

export function Filters({
  filter,
  onChange,
  groups,
  start,
  children,
}: {
  filter: FolderFilter;
  onChange: (next: FolderFilter) => void;
  /** Base's kinds, with Videos before the last of them: a theme's own are all alerts. */
  groups: boolean;
  start?: ReactNode;
  /** After them all, at the end. */
  children?: ReactNode;
}): ReactElement {
  const group = ({ id, label }: (typeof GROUPS)[number]): ReactElement => (
    <button key={id} type="button" className="af-pill" aria-pressed={filter.group === id} onClick={() => onChange({ ...filter, group: id })}>
      {label}
    </button>
  );
  return (
    <div className="af-filters">
      {start}
      <SearchBox label="Search this folder" placeholder="Search" value={filter.search} onChange={(search) => onChange({ ...filter, search })} />
      {groups && GROUPS.slice(0, -1).map(group)}
      <button type="button" className="af-pill" aria-pressed={filter.videos} onClick={() => onChange({ ...filter, videos: !filter.videos })}>
        Videos
      </button>
      {groups && GROUPS.slice(-1).map(group)}
      {children && <span className="spacer" />}
      {children}
    </div>
  );
}

/** How long the pointer rests on one before it plays: going over a page of them starts none. */
const REST_MS = 250;

export function Tiles({
  entries,
  theme,
  chosen = null,
  plays = false,
  folderOf,
  onPick,
}: {
  entries: readonly AnimationEntry[];
  theme: (entry: AnimationEntry) => PlayerTheme | null;
  chosen?: string | null;
  /** Plays the one the pointer rests on: where a press picks it, there is nowhere else to see it move. */
  plays?: boolean;
  /** Which folder one is in, when they are of several. */
  folderOf?: (entry: AnimationEntry) => string;
  onPick: (entry: AnimationEntry) => void;
}): ReactElement {
  const [over, setOver] = useState<string | null>(null);
  useEffect(() => {
    if (!plays || over === null) return;
    const still = (): void => setOver(null);
    addEventListener("blur", still);
    return () => removeEventListener("blur", still);
  }, [plays, over]);
  if (entries.length === 0)
    return (
      <p className="muted" role="status">
        Nothing here matches.
      </p>
    );
  return (
    <ul className="af-tiles">
      {entries.map((entry) => (
        <li key={entry.id}>
          <Tile
            entry={entry}
            theme={theme(entry)}
            chosen={chosen === entry.id}
            playing={over === entry.id}
            onOver={plays && !lessMotion() ? (on) => setOver((was) => (on ? entry.id : was === entry.id ? null : was)) : null}
            folder={folderOf?.(entry)}
            pressed={plays ? undefined : chosen === entry.id}
            onPick={() => onPick(entry)}
          />
        </li>
      ))}
    </ul>
  );
}

function Tile({
  entry,
  theme,
  chosen,
  pressed,
  playing,
  onOver,
  folder,
  onPick,
}: {
  entry: AnimationEntry;
  theme: PlayerTheme | null;
  chosen: boolean;
  pressed: boolean | undefined;
  playing: boolean;
  onOver: ((on: boolean) => void) | null;
  folder: string | undefined;
  onPick: () => void;
}): ReactElement {
  const id = useId();
  const waiting = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(waiting.current), []);
  const over = (on: boolean): void => {
    clearTimeout(waiting.current);
    if (on) waiting.current = setTimeout(() => onOver?.(true), REST_MS);
    else onOver?.(false);
  };
  const under = folder ? folder : usedByWords(entry);
  return (
    <button
      type="button"
      className={chosen ? "af-tile on" : "af-tile"}
      data-animation={entry.id}
      aria-labelledby={id}
      aria-pressed={pressed}
      aria-current={pressed === undefined && chosen ? true : undefined}
      onClick={onPick}
      onPointerEnter={() => over(true)}
      onPointerLeave={() => over(false)}
    >
      <span className="sr-only" id={id}>
        {tileWords(entry)}
        {folder && `. ${folder}`}
      </span>
      <AnimationPicture entry={entry} theme={theme}>
        {playing && theme && <Moving entry={entry} theme={theme} />}
        {entry.kind === "video" && <span className="chip af-kind">Video</span>}
      </AnimationPicture>
      <b className="truncate" translate="no">
        {entry.name}
      </b>
      <small>
        <span className="num">{seconds(entry.durationMs)}</span>
        {entry.sound !== null && <Icon name="volume" size="sm" />}
        {under && (
          <span className="truncate" title={under}>
            {under}
          </span>
        )}
      </small>
    </button>
  );
}

/** Over its still, from the start. Without sound: nobody asked for one. */
function Moving({ entry, theme }: { entry: AnimationEntry; theme: PlayerTheme }): ReactElement {
  const clock = useAlertClock();
  useEffect(() => clock.again(), [clock]);
  return <AnimationShown entry={entry} theme={theme} clock={clock} />;
}
