/**
 * The music library's frame in the Studio window (mock-up music.html, S-M01 to S-M17): its own
 * sidebar, as Animation Studio has (decision record 41), the page, and the player bar along the
 * bottom. Loaded when Music is first opened. The frame is the container app.css's
 * `@container mus-frame` rules measure: under 1,000 px the sidebar is a rail and the bar compact.
 */
import { Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode, type RefObject } from "react";
import { Icon, navKeyDown, NavItem, RailItem, type IconName } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { AlbumPage, AlbumsPage } from "./albums-page.js";
import { ArtistPage, ArtistsPage } from "./artists-page.js";
import { ExcludedPage } from "./excluded-page.js";
import { FoldersPage } from "./folders-page.js";
import { frameFolded, studioReturnHref } from "./frame-shape.js";
import { HomePage } from "./home-page.js";
import { LibraryProvider, useLibrary } from "./library.js";
import { MissingPage } from "./missing-page.js";
import { musicPageWidth, musicRouteOf, numberWords, sidebarPageOf, type MusicPage } from "./music-format.js";
import { Waiting } from "./page-parts.js";
import { LAZY_PAGES } from "./pages.js";
import { FavouritesPage, PlaylistPage, PlaylistsPage } from "./playlists-page.js";
import { QueuePage } from "./queue-page.js";
import { SearchPage } from "./search-page.js";
import { PlayerBar, useMusicState } from "./shared.js";

export function MusicApp({ hash, connection, banner }: { hash: string; connection: ConnectionState | null; banner: ReactNode }): ReactElement {
  const { page } = musicRouteOf(hash);
  const frame = useRef<HTMLDivElement>(null);
  const folded = useFolded(frame);
  return (
    <LibraryProvider connection={connection}>
      <div className="mus-frame" ref={frame}>
        <div className="window-body">
          <MusicSidebar current={sidebarPageOf(page)} folded={folded} />
          <div className="main-col">
            {banner}
            <PageFrame hash={hash} connection={connection} />
          </div>
        </div>
        <PlayerBar onQueue={page === "queue"} />
      </div>
    </LibraryProvider>
  );
}
export default MusicApp;

/** The page that scrolls. A list is where it was left; one album, artist or playlist starts at its top. */
function PageFrame({ hash, connection }: { hash: string; connection: ConnectionState | null }): ReactElement {
  const { memory } = useLibrary();
  const main = useRef<HTMLElement>(null);
  const key = `scroll:${hash}`;
  const { page, id, path } = musicRouteOf(hash);
  const keeps = page !== "album" && page !== "artist" && page !== "playlist";
  // The place belongs to the page being shown: not to the last one, whose scroll event may come late.
  const shown = useRef(key);
  useLayoutEffect(() => {
    shown.current = key;
    if (main.current) main.current.scrollTop = keeps ? ((memory.get(key) as number | undefined) ?? 0) : 0;
  }, [key, keeps, memory]);
  return (
    <main
      // Connect Plex is a wizard: it fills the page and scrolls by itself.
      className={page === "connect-plex" ? "te-main" : "content mus-content"}
      data-page={page === "connect-plex" ? undefined : musicPageWidth(page)}
      id="content"
      tabIndex={-1}
      ref={main}
      onScroll={(event) => {
        if (event.target === event.currentTarget && shown.current === key) memory.set(key, event.currentTarget.scrollTop);
      }}
    >
      <Suspense fallback={<Waiting text="Opening…" />}>
        <Page page={page} id={id} path={path} connection={connection} />
      </Suspense>
    </main>
  );
}

function Page({ page, id, path, connection }: { page: MusicPage; id: string; path: string; connection: ConnectionState | null }): ReactElement {
  switch (page) {
    case "home":
      return <HomePage />;
    case "search":
      return <SearchPage />;
    case "artists":
      return <ArtistsPage />;
    case "artist":
      return <ArtistPage key={id} id={id} />;
    case "albums":
      return <AlbumsPage />;
    case "album":
      return <AlbumPage key={id} id={id} />;
    case "playlists":
      return <PlaylistsPage />;
    case "playlist":
      return <PlaylistPage key={id} id={id} />;
    case "favourites":
      return <FavouritesPage />;
    case "excluded":
      return <ExcludedPage />;
    case "folders":
      return <FoldersPage source={id} path={path} />;
    case "queue":
      return <QueuePage />;
    case "missing":
      return <MissingPage />;
    default: {
      const Lazy = LAZY_PAGES[page];
      return <Lazy connection={connection} />;
    }
  }
}

type Entry = readonly [MusicPage, string, IconName];
const LIBRARY: readonly Entry[] = [
  ["home", "Home", "home"],
  ["search", "Search", "search"],
  ["artists", "Artists", "users"],
  ["albums", "Albums", "grid"],
  ["playlists", "Playlists", "list"],
  ["folders", "Folders", "folder"],
  ["plex", "Plex", "disc"],
  ["web", "Web player", "external"],
  ["queue", "Queue", "layers"],
];
const SET_UP: readonly Entry[] = [
  ["sources", "Sources", "plug"],
  ["display", "Now-playing display", "tv"],
  ["settings", "Settings", "settings"],
  ["routing", "Audio routing", "sliders"],
];
const EXCLUDED: Entry = ["excluded", "Excluded", "ban"];
const MISSING: Entry = ["missing", "Missing files", "alert"];

/** Whether the music frame is under 1,000 px wide (UX-036): measured before it is drawn, and again as the window changes. */
function useFolded(frame: RefObject<HTMLElement | null>): boolean {
  const [folded, setFolded] = useState(false);
  useLayoutEffect(() => {
    const el = frame.current;
    if (!el) return;
    const measure = (): void => setFolded(frameFolded(el.getBoundingClientRect().width));
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [frame]);
  return folded;
}

/**
 * The music frame's own sidebar (decision record 41). Under 1,000 px wide it folds to a rail of its
 * icons, each with a tooltip and its name, and a button at the top opens it over the page (UX-036).
 * Excluded and Missing files end the Library group, under Queue, while they have any (UX-036).
 */
function MusicSidebar({ current, folded }: { current: MusicPage; folded: boolean }): ReactElement {
  const queued = useMusicState({ tick: false })?.queueCount ?? 0;
  const { missing = 0, excluded = 0 } = useLibrary().overview ?? {};
  const [open, setOpen] = useState(false);
  const nav = useRef<HTMLElement>(null);
  /** The control the focus goes to once it opens or closes, as the one that had it goes away (lesson 168). */
  const refocus = useRef<string | null>(null);
  const rail = folded && !open;

  // Another page, or the window made wide again, closes it.
  useEffect(() => setOpen(false), [current, folded]);
  useEffect(() => {
    const to = refocus.current;
    refocus.current = null;
    if (to) nav.current?.querySelector<HTMLElement>(to)?.focus();
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent): void => {
      if (!nav.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  /** `focus`: what has the focus after: the button that does the opposite, or the page now open. */
  const toggle = (to: boolean, focus = ".mus-fold button"): void => {
    refocus.current = focus;
    setOpen(to);
  };

  const counts: Partial<Record<MusicPage, { n: number; warn?: boolean }>> = {
    queue: { n: queued },
    excluded: { n: excluded },
    missing: { n: missing, warn: true },
  };
  const library = [...LIBRARY, ...(excluded > 0 || current === "excluded" ? [EXCLUDED] : []), ...(missing > 0 || current === "missing" ? [MISSING] : [])];
  const item = ([page, label, icon]: Entry): ReactElement => {
    const href = page === "home" ? "#music" : `#music/${page}`;
    const count = counts[page];
    const shown = count && count.n > 0 ? numberWords(count.n) : null;
    return (
      <li key={page} className={rail ? "mus-rail-li" : undefined}>
        {rail ? (
          <>
            <RailItem label={shown ? `${label}: ${shown}` : label} icon={icon} href={href} current={page === current} />
            {shown && (
              <span className={count?.warn ? "mus-rail-n warn" : "mus-rail-n"} aria-hidden="true">
                {shown}
              </span>
            )}
          </>
        ) : (
          <NavItem
            label={label}
            icon={icon}
            href={href}
            current={page === current}
            chip={shown ? { text: shown, tone: count?.warn ? "warn" : undefined } : undefined}
          />
        )}
      </li>
    );
  };
  const back = studioReturnHref();
  return (
    <nav
      ref={nav}
      className="sidebar mus-sidebar"
      id="sidebar"
      aria-label="Music"
      data-folded={folded ? "" : undefined}
      data-open={folded && open ? "" : undefined}
      onClick={(event) => {
        // A page chosen over the page closes it, the same page included; the focus stays on its icon.
        const href = open ? (event.target as Element).closest("a")?.getAttribute("href") : null;
        if (href) toggle(false, `a[href="${href}"]`);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && folded && open) {
          event.stopPropagation();
          toggle(false);
          return;
        }
        navKeyDown(event);
      }}
    >
      {folded && (
        <div className="mus-fold">
          {open ? (
            <NavItem label="Hide the sidebar" icon="x" onSelect={() => toggle(false)} />
          ) : (
            <RailItem label="Show the sidebar" icon="right" onSelect={() => toggle(true)} />
          )}
        </div>
      )}
      {rail ? (
        <RailItem label="Back to Studio" icon="left" href={back} />
      ) : (
        <a className="nav-item mus-back" href={back} title="Back to the Studio page you came from">
          <Icon name="left" size="sm" /> Studio
        </a>
      )}
      <h4 role="presentation" id="nav-music-library" className={rail ? "mus-rail-head" : undefined}>
        Library
      </h4>
      <ul aria-labelledby="nav-music-library">{library.map(item)}</ul>
      <h4 role="presentation" id="nav-music-set-up" className={rail ? "mus-rail-head" : undefined}>
        Set up
      </h4>
      <ul aria-labelledby="nav-music-set-up">{SET_UP.map(item)}</ul>
    </nav>
  );
}
