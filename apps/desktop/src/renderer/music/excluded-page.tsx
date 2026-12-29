/** S-M18: the tracks the streamer excluded, newest first, and the way back for each. */
import type { ReactElement } from "react";
import { MUSIC_LIMITS, type MusicTrack } from "@showsteward/protocol";
import { Button, EmptyState, PageHeader } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { useMusicActions } from "./actions.js";
import { usePages } from "./library.js";
import { excludedWhen, sameTrack, trackKey } from "./music-format.js";
import { ListFault, ListGap, musicCrumbs } from "./page-parts.js";
import { RowGap, TrackRow, TrackTable, useNowPlaying, type TrackColumns } from "./shared.js";

interface Excluded {
  track: MusicTrack;
  at: number;
}

/**
 * Newest first, read a page at a time, so the headings do not sort it. Every row is excluded, so there is
 * no label column; "Excluded" says when, with Put back beside it (UX-087, UX-094).
 */
const EXCLUDED: Partial<TrackColumns> = { ticks: true, label: false, extra: "Excluded" };

export function ExcludedPage(): ReactElement {
  const bridge = useBridge();
  const { exclude } = useMusicActions();
  const now = useNowPlaying();
  const list = usePages<Excluded>("excluded", "excluded", async (offset, limit) => {
    const page = await bridge.request("musicLibrary.excluded", { offset, limit });
    return { total: page.total, items: page.tracks };
  });
  const { total } = list;
  return (
    <>
      <PageHeader
        crumbs={musicCrumbs("Excluded")}
        title="Excluded"
        lead="These tracks never play by themselves: not from the queue, a playlist, an album or shuffle. The files are still where they were."
      />
      <ListGap
        store={list}
        title="Your excluded tracks could not be shown"
        none={
          <EmptyState icon="ban" title="Nothing is excluded" text={`Press Exclude in the player, or choose "Exclude from playing" in a track's "…" menu.`} />
        }
      />
      {total !== null && total > 0 && (
        <TrackTable
          label="Excluded"
          count={total}
          itemKey={(i) => {
            const row = list.at(i);
            return row ? trackKey(row.track) : null;
          }}
          trackAt={(i) => list.at(i)?.track}
          columns={EXCLUDED}
          onSpan={(from, to) => list.want(from, to)}
          wantAll={() => list.want(0, Math.min(total, MUSIC_LIMITS.selection))}
        >
          {(i, tab, tick) => {
            const row = list.at(i);
            if (!row) return <RowGap />;
            const { track, at } = row;
            return (
              <TrackRow
                track={track}
                tick={tick}
                playing={sameTrack(track, now)}
                dimmed={!track.available}
                tab={tab}
                extra={
                  <>
                    <span className="dim small truncate mus-c-date" title={track.available ? undefined : (track.why ?? "can't play now")}>
                      {[excludedWhen(at, new Date()), track.available ? null : (track.why ?? "can't play now")].filter(Boolean).join(" · ")}
                    </span>
                    <Button
                      label="Put back"
                      aria-label={`Put back ${track.title}`}
                      icon="refresh"
                      size="sm"
                      tabIndex={tab}
                      data-col="back"
                      onClick={() => void exclude(track, false)}
                    />
                  </>
                }
              />
            );
          }}
        </TrackTable>
      )}
      <ListFault store={list} />
    </>
  );
}
