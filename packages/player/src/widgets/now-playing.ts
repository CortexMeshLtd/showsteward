/**
 * The now-playing widget (O-04, S-M11; milestone M9): the cover, the title, the artist and who asked,
 * on a card that comes in when a track changes and tucks away again, or stays. How it is drawn is the
 * theme's HTML (../themes/classic/now-playing.ts).
 *
 * - The Core puts the track into the `playing` prop (core now-playing) with the time it tucks away, so a
 *   page that loads or reconnects mid-track shows it at once, and not at all once its time is up. No
 *   `playing` (paused, stopped, not for stream): nothing shows.
 * - The same track with something new (the artist came a moment later, a setting changed) is the same card.
 *   Another track: the old card leaves as the new one comes in (0.4 s each).
 * - It sits against the side of the canvas its box is nearer, and comes in from there.
 * - `theme`: its card can be in another theme than the overlay (S-M11, host.ts).
 */
import { nowPlayingAt, parseNowPlayingWidgetProps, type NowPlayingAt, type NowPlayingWidgetProps, type Result } from "@showsteward/protocol";
import { nowPlayingNow } from "../looks/kinds/now-playing.js";
import { LIVE_CARD_MOVE_MS, mountLiveCard } from "./live-card.js";
import type { RawProps, WidgetContext, WidgetDefinition } from "./types.js";

/** How long the card takes to come in and to go. */
export const NOW_PLAYING_MOVE_MS = LIVE_CARD_MOVE_MS;
export const parseNowPlayingProps = (raw: RawProps): Result<NowPlayingWidgetProps> => parseNowPlayingWidgetProps(raw);

function mountNowPlaying(ctx: WidgetContext, initial: NowPlayingWidgetProps) {
  const root = ctx.element;
  root.classList.add("ss-np");
  let props = initial;
  let at: NowPlayingAt = { side: "right", edge: "bottom" };

  /** Which side and edge of the canvas the box is nearer, and the room it is drawn in. */
  const settle = (): void => {
    const parent = root.parentElement;
    const width = parent?.clientWidth ?? 0;
    const height = parent?.clientHeight ?? 0;
    const x = width > 0 ? (root.offsetLeft + root.offsetWidth / 2) / width : 1;
    const y = height > 0 ? (root.offsetTop + root.offsetHeight / 2) / height : 1;
    at = props.at ?? nowPlayingAt(x, y);
    root.dataset.side = at.side;
    root.dataset.edge = at.edge;
    const size = props.textSize / 100;
    // Bigger than usual, the card takes as much more room than its box, as far as the canvas goes (player.css). The
    // Studio's preview of it, which says where it is, has made its box as big as the card can be.
    if (props.at || size <= 1 || width <= 0) {
      for (const name of ["--ss-np-size", "--ss-np-room"]) root.style.removeProperty(name);
      return;
    }
    const space = x < 0.4 ? width - root.offsetLeft : x > 0.6 ? root.offsetLeft + root.offsetWidth : width;
    root.style.setProperty("--ss-np-size", String(size));
    root.style.setProperty("--ss-np-room", `${Math.round(Math.min(root.offsetWidth * size, space))}px`);
  };
  settle();

  const card = mountLiveCard<NowPlayingWidgetProps>(ctx, initial, {
    going: "leaving",
    key: ({ playing }, now) => (playing && (playing.until === null || playing.until > now) ? playing.id : null),
    nextTick: ({ playing }, now) => (playing!.until === null ? null : playing!.until - now),
    says: ({ playing, textSize }, now) => ({
      ...nowPlayingNow(playing!, textSize, at),
      comes: "new",
      ...(playing!.until === null ? {} : { staysMs: playing!.until - now }),
    }),
  });

  return {
    ...card,
    update(next: NowPlayingWidgetProps) {
      props = next;
      settle();
      card.update(next);
    },
    moved() {
      settle();
      ctx.listsChanged();
    },
  };
}

export const nowPlaying: WidgetDefinition<NowPlayingWidgetProps> = {
  type: "now-playing",
  props: parseNowPlayingProps,
  mount: mountNowPlaying,
};
