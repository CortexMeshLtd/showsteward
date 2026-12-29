/**
 * Music in the Studio (decision 94; S-M01 to S-M18): an ordinary page with the menu beside it. Its tabs are Library,
 * Playlists, Queue, Web player and Settings, each with an address of its own, and the player is along the bottom of the
 * page. An album, an artist, a playlist, the missing files and the like are pages below a tab, with the Back bar.
 * Loaded when Music is first opened. The page and its player are the container `mus-frame` that app.css measures.
 */
import { Suspense, useLayoutEffect, useRef, type ReactElement, type ReactNode } from "react";
import { Icon, PageHeader } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { AlbumPage, AlbumsPage } from "./albums-page.js";
import { ArtistPage, ArtistsPage } from "./artists-page.js";
import { ExcludedPage } from "./excluded-page.js";
import { FoldersPage } from "./folders-page.js";
import { LibraryHead } from "./library-head.js";
import { LibraryProvider, useKept, useLibrary } from "./library.js";
import { MissingPage } from "./missing-page.js";
import { MUSIC_TABS, musicHref, musicRouteOf, musicTabOf, SETTINGS_PARTS, settingsPartOf, type MusicPage, type MusicTab } from "./music-format.js";
import { Waiting } from "./page-parts.js";
import { LAZY_PAGES } from "./pages.js";
import { FavouritesPage, PlaylistPage, PlaylistsPage } from "./playlists-page.js";
import { QueuePage } from "./queue-page.js";
import { PlayerBar } from "./shared.js";
import { PlexMusicPage, SongsPage } from "./songs-page.js";

export function MusicApp({ hash, connection, notice }: { hash: string; connection: ConnectionState | null; notice?: ReactNode }): ReactElement {
  return (
    <LibraryProvider connection={connection}>
      <div className="mus-frame">
        <PageFrame hash={hash} connection={connection} notice={notice} />
        <PlayerBar onQueue={musicRouteOf(hash).page === "queue"} />
      </div>
    </LibraryProvider>
  );
}
export default MusicApp;

/** The page that scrolls. A list is where it was left; one album, artist or playlist starts at its top. */
function PageFrame({ hash, connection, notice }: { hash: string; connection: ConnectionState | null; notice: ReactNode }): ReactElement {
  const { memory } = useLibrary();
  const main = useRef<HTMLElement>(null);
  const key = `scroll:${hash}`;
  const { page, id, path } = musicRouteOf(hash);
  const tab = musicTabOf(page);
  const keeps = page !== "album" && page !== "artist" && page !== "playlist";
  // The words in Library's search box: kept while the streamer is on other pages, and as its parts change.
  const [look, setLook] = useKept("library:look", "");
  // The place belongs to the page being shown: not to the last one, whose scroll event may come late.
  const shown = useRef(key);
  useLayoutEffect(() => {
    shown.current = key;
    if (main.current) main.current.scrollTop = keeps ? ((memory.get(key) as number | undefined) ?? 0) : 0;
  }, [key, keeps, memory]);
  const body = (
    <Suspense fallback={<Waiting text="Opening…" />}>
      <Page page={page} id={id} path={path} look={look} connection={connection} />
    </Suspense>
  );
  return (
    <main
      // Connect Plex is a wizard: it fills the page and scrolls by itself.
      className={page === "connect-plex" ? "mus-connect" : page === "web" ? "content mus-content mus-web" : "content mus-content"}
      data-page={page === "connect-plex" ? undefined : "full"}
      id="content"
      tabIndex={-1}
      ref={main}
      onScroll={(event) => {
        if (event.target === event.currentTarget && shown.current === key) memory.set(key, event.currentTarget.scrollTop);
      }}
    >
      {notice}
      {tab && (
        <>
          <PageHeader
            title="Music"
            actions={
              tab === "songs" && (
                <a className="btn" href={musicHref("sources")}>
                  <Icon name="settings" size="sm" /> Manage sources
                </a>
              )
            }
          />
          <MusicTabs current={tab} />
        </>
      )}
      {tab === "songs" && <LibraryHead page={page} look={look} onLook={setLook} />}
      {tab === "sources" ? (
        <div className="mus-set">
          <nav className="mus-set-nav" aria-label="Music settings">
            {SETTINGS_PARTS.map(([part, label]) => (
              <a key={part} href={musicHref(part)} aria-current={part === settingsPartOf(page) ? (part === page ? "page" : "true") : undefined}>
                {label}
              </a>
            ))}
          </nav>
          <div className="mus-set-page">{body}</div>
        </div>
      ) : (
        body
      )}
    </main>
  );
}

function MusicTabs({ current }: { current: MusicTab }): ReactElement {
  return (
    <nav className="tabs mus-tabs" aria-label="Music">
      {MUSIC_TABS.map(([page, label]) => (
        <a key={page} href={musicHref(page)} aria-current={page === current ? "page" : undefined}>
          {label}
        </a>
      ))}
    </nav>
  );
}

function Page({
  page,
  id,
  path,
  look,
  connection,
}: {
  page: MusicPage;
  id: string;
  path: string;
  look: string;
  connection: ConnectionState | null;
}): ReactElement {
  switch (page) {
    case "songs":
      return <SongsPage look={look} />;
    case "artists":
      return <ArtistsPage look={look} />;
    case "artist":
      return <ArtistPage key={id} id={id} />;
    case "albums":
      return <AlbumsPage look={look} />;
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
    case "plex-music":
      return <PlexMusicPage />;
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
