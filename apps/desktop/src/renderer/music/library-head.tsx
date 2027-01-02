/**
 * The top of Library (decision 94): one search box, and Songs, Artists, Albums, Folders and Plex. The box looks for
 * everything from Songs, and for artists or albums while those show, so there is only ever one of it. Typed in on Folders
 * or Plex, it goes to Songs, where what was found shows.
 */
import { useEffect, useState, type ReactElement } from "react";
import { Segmented } from "@showsteward/ui";
import { LIBRARY_PARTS, musicHref, type MusicPage } from "./music-format.js";
import { SearchBox } from "./page-parts.js";

const LOOK_FOR: Partial<Record<MusicPage, string>> = { artists: "Search your artists", albums: "Search your albums" };

export function LibraryHead({ page, look, onLook }: { page: MusicPage; look: string; onLook: (text: string) => void }): ReactElement {
  const looks = page === "songs" || page in LOOK_FOR;
  const words = LOOK_FOR[page] ?? "Search your music";
  // On its way to Songs: what is typed stays in the box until it is there, or a quick second letter would be all there is.
  const [leaving, setLeaving] = useState(false);
  useEffect(() => setLeaving(false), [page]);
  return (
    <div className="row wrap mus-library-head">
      <SearchBox
        label={words}
        placeholder={words}
        value={looks || leaving ? look : ""}
        onChange={(text) => {
          onLook(text);
          if (looks) return;
          setLeaving(true);
          location.hash = musicHref("songs");
        }}
        className="mus-look"
      />
      <Segmented
        label="Library"
        value={LIBRARY_PARTS.findIndex(([part]) => part === page)}
        options={LIBRARY_PARTS.map(([, label]) => ({ label }))}
        onChange={(i) => {
          location.hash = musicHref(LIBRARY_PARTS[i]![0]);
        }}
      />
    </div>
  );
}
