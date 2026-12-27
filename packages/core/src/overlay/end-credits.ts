/**
 * End credits (O-26; decision record 58), Core side: this stream's people and the next stream on the
 * schedule, put into each End credits widget's props just before the overlay state is published, as
 * the tops and the next stream are. Names are covered for family friendly afterwards, with the rest of
 * the state (on-stream/widgets.ts).
 */
import { END_CREDITS_WIDGET, withLive, type EndCreditsOnStream, type NextStreamOnStream, type PlayerState } from "@showsteward/protocol";

/** A copy of the state with every End credits widget's `credits` and `next` filled in; the same state when there is none. */
export function withEndCredits(state: PlayerState, credits: EndCreditsOnStream, next: NextStreamOnStream | null): PlayerState {
  return withLive(state, END_CREDITS_WIDGET, () => ({ credits, next }));
}
