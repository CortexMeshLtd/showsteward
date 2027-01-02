/**
 * The web deck's pure helpers (roadmap 11.3; K-01 to K-05): which form a screen is, how times
 * read, which places of a grid are shown, what an ask-first key asks, and where a swipe goes.
 * No DOM here, so deck-format.unit.test.ts runs them alone.
 */
import {
  REMOTE_BEAT_MS,
  REMOTE_SILENT_MS,
  pressWords,
  remoteAction,
  remoteActionLit,
  type DeckButton,
  type DeckButtonLook,
  type DeckForm,
  type DeckPage,
  type DeckPress,
  type RemoteState,
} from "@showsteward/protocol";

/** Where the device key is kept (cleared when the device is removed). */
export const KEY_STORAGE = "showsteward.deck.key";
/** This device's name in ShowSteward, so "This device was removed" can name it. */
export const NAME_STORAGE = "showsteward.deck.name";

/** K-02 or K-03: a tablet when the shorter side is at least 600 px, a phone otherwise. */
export function deckForm(width: number, height: number): DeckForm {
  return Math.min(width, height) >= 600 ? "tablet" : "phone";
}

/** K-03's read-only chat and events strip: tablets in landscape with room for it. */
export function showSideStrip(form: DeckForm, width: number, height: number): boolean {
  return form === "tablet" && width > height && width >= 900;
}

/** A feed still opening after this long never will. */
const OPENING_MS = 10_000;

/**
 * Whether a feed that has not closed is dead all the same. `open`: it opened (it may still be opening);
 * `silentMs`: since it was opened or last said anything; `waking`: the page has just been looked at again
 * or the phone is back online, when a silence past the PC's regular beat is proof enough.
 */
export function feedIsDead(open: boolean, silentMs: number, waking: boolean): boolean {
  if (!open) return silentMs > OPENING_MS;
  return silentMs > (waking ? REMOTE_BEAT_MS + 2_000 : REMOTE_SILENT_MS);
}

/**
 * An iPhone or iPad: a page added to its home screen keeps its own storage, so it has to be paired
 * there once more. An iPad's browser says it is a Mac; only the touch screen gives it away.
 */
export const homeScreenPairsAgain = (userAgent: string, touchPoints: number): boolean =>
  /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1);

/** What a press on a button sends: its place, what it showed, and for a toggle the other way from what it showed. */
export function buttonPress(pageId: string, slot: number, button: DeckButton, state: RemoteState | null): Omit<DeckPress, "form"> {
  const lit = state && remoteAction(button.action)?.kind === "toggle" ? remoteActionLit(button.action, button.input, state) : null;
  return { page: pageId, slot, shown: { action: button.action, input: button.input }, ...(lit === null ? {} : { on: !lit }) };
}

/**
 * K-02: what a key says while its press is on its way and once it has worked ("Saving…", "Added"),
 * from what it sends. A toggle's words follow the way it goes; an overlay key set to always show or
 * always hide goes that way whatever it showed.
 */
export function pressedWords(body: Omit<DeckPress, "form">): { pressing: string; done: string } | null {
  const action = body.control ?? body.shown?.action;
  if (!action) return null;
  const show = body.shown?.input.show;
  const on = show === undefined ? (body.on ?? null) : action === "overlay.widget" ? show : action === "overlay.whole" ? !show : (body.on ?? null);
  return pressWords(action, on);
}

const two = (n: number): string => String(n).padStart(2, "0");

/** The LIVE chip's time since the stream started: h:mm:ss ("1:42:07", "0:05:09"). */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 3600)}:${two(Math.floor(total / 60) % 60)}:${two(total % 60)}`;
}

/** A countdown or a track time: m:ss ("12:40", "1:17"), h:mm:ss past an hour. Never below 0:00. */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  if (total >= 3600) return formatElapsed(total * 1000);
  return `${Math.floor(total / 60)}:${two(total % 60)}`;
}

/**
 * Decision 68 (S-22-giveaways, "What the buttons show"): a giveaway button's face from the running giveaway. A Run
 * button for the one that is open, and Close entries, show the count and the time left; Accept and Draw again show
 * the winner's claim countdown; Draw is lit once entries have closed. Null: not a giveaway button, or nothing to show
 * (the deck's usual look then).
 */
export function giveawayButtonLook(button: DeckButton, running: RemoteState["giveaway"] | null, now: number): DeckButtonLook | null {
  if (!button.action.startsWith("giveaways.") || !button.showState) return null;
  if (!running || running.phase === "done") return { lit: false, note: null };
  const entered = `${running.count.toLocaleString("en-GB")} in`;
  const open = running.phase === "open";
  const left = open && running.endsAt !== null ? `${formatCountdown(running.endsAt - now)} left` : null;
  const claim = running.phase === "winner" && running.claimUntil !== null ? `${formatCountdown(running.claimUntil - now)} to answer` : null;
  switch (button.action) {
    case "giveaways.run":
      return running.giveaway !== null && running.giveaway === button.input.target && open
        ? { lit: true, note: left ? `${entered} · ${left}` : entered }
        : { lit: false, note: null };
    case "giveaways.close":
      return open ? { lit: true, note: left ? `${entered} · ${left}` : entered } : { lit: false, note: null };
    case "giveaways.draw":
      return running.phase === "closed" ? { lit: true, note: entered } : { lit: false, note: running.phase === "winner" ? "Waiting for Accept" : null };
    case "giveaways.accept":
    case "giveaways.redraw":
      return claim ? { lit: true, note: claim } : { lit: false, note: null };
    default:
      return { lit: false, note: null };
  }
}

/** A track's position or length, in seconds: m:ss. */
export const formatTrackTime = (seconds: number): string => formatCountdown(Math.floor(Math.max(0, seconds)) * 1000);

/** What follows the viewer count: "1 viewer", "128 viewers". */
export const viewersWord = (count: number): string => (count === 1 ? "viewer" : "viewers");

/** A chat line's or an event's time: 20:43 (the device's own clock and zone). */
export function formatClock(at: number): string {
  const d = new Date(at);
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** A page's grid as it is shown: empty places stay as blank space, but trailing ones are dropped. */
export function trimEmpties(buttons: readonly (DeckButton | null)[]): (DeckButton | null)[] {
  let end = buttons.length;
  while (end > 0 && !buttons[end - 1]) end -= 1;
  return buttons.slice(0, end);
}

/** A slider button (Stream or Listen volume) spans a whole row as a `.tslider`. */
export const isSliderButton = (button: DeckButton): boolean => remoteAction(button.action)?.kind === "slider";
export const isHoldButton = (button: DeckButton): boolean => remoteAction(button.action)?.kind === "hold";

/** What an ask-first key asks in its sheet (K-02). */
export interface ConfirmWording {
  title: string;
  body: string | null;
  run: string;
}

export function confirmWording(button: DeckButton, state: RemoteState | null, pcNow: number): ConfirmWording {
  if (button.action === "twitch.ad") {
    const seconds = button.input.value ?? remoteAction("twitch.ad")?.value?.default ?? 90;
    const next = state?.stream.nextAdAt;
    const due = next && next > pcNow ? ` The next ad was due in ${formatCountdown(next - pcNow)}.` : "";
    return { title: `Run a ${seconds} second ad now?`, body: `Viewers see it straight away.${due}`, run: "Run ad" };
  }
  return { title: `Run "${button.label}" now?`, body: null, run: "Run" };
}

/**
 * K-02's Mod note goes under a page of moderation keys: one where most keys are chat modes or
 * shield mode (the Mod page), not a page that happens to hold Slow mode among others (Main).
 */
export function showModNote(page: DeckPage): boolean {
  if (page.kind !== "buttons") return false;
  const keys = page.buttons.filter((b): b is DeckButton => b !== null);
  const moderation = keys.filter((b) => b.action.startsWith("chat.") || b.action === "shield.toggle").length;
  return moderation > 0 && moderation * 2 > keys.length;
}

/** How far a finger must move sideways, and how much more sideways than up or down, to change page. */
export const SWIPE_MIN_PX = 60;

/** The page a swipe lands on: left goes to the next page, right to the one before; ends stay put. */
export function swipePage(index: number, count: number, dx: number, dy: number): number {
  if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return index;
  const next = dx < 0 ? index + 1 : index - 1;
  return Math.min(Math.max(next, 0), Math.max(count - 1, 0));
}

/** The page to show after the layout changed: the same page if it is still there, else the first. */
export function keepPage(pages: readonly DeckPage[], id: string | null): number {
  const found = id === null ? -1 : pages.findIndex((p) => p.id === id);
  return found < 0 ? 0 : found;
}

/** The key's small line for a failure: a short reason as it is, a long one as "Not done" (the banner says why). */
export function shortNote(reason: string): string {
  const trimmed = reason.trim().replace(/\.$/, "");
  return trimmed.length > 0 && trimmed.length <= 22 ? trimmed : "Not done";
}

/** The six typed digits, from whatever was typed or pasted. */
export const codeDigits = (typed: string): string => typed.replace(/\D/g, "").slice(0, 6);

/** The QR link's secret, from `/pair#<secret>`; null when there is none. */
export function pairSecret(pathname: string, hash: string): string | null {
  if (pathname !== "/pair") return null;
  const secret = hash.replace(/^#/, "").trim();
  return /^[A-Za-z0-9_-]{8,80}$/.test(secret) ? secret : null;
}

/** Where the track is now, in seconds: from the state's position, moved on while it plays. */
export function trackPosition(music: RemoteState["music"], stateAt: number, pcNow: number): number {
  const moved = music.playing ? Math.max(0, pcNow - stateAt) / 1000 : 0;
  const at = music.positionSec + moved;
  return music.durationSec > 0 ? Math.min(at, music.durationSec) : at;
}

/** An OBS scene key's icon, from its name (K-02's Scenes page); a screen otherwise. */
export function sceneIcon(name: string): "clock" | "pause" | "flag" | "chat" | "tv" {
  const n = name.toLowerCase();
  if (/start|soon|intro|wait/.test(n)) return "clock";
  if (/brb|right back|break|pause|away/.test(n)) return "pause";
  if (/end|outro|bye|thanks/.test(n)) return "flag";
  if (/chat|talk|camera|cam\b/.test(n)) return "chat";
  return "tv";
}

/** A level from where a finger is along a slider, 0 to 100. */
export function levelAt(x: number, left: number, width: number): number {
  if (width <= 0) return 0;
  return Math.round(Math.min(Math.max((x - left) / width, 0), 1) * 100);
}
