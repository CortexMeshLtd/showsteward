/**
 * One widget's or alert's HTML while its theme is open in the editor (S-O75). The editor holds what is on the screen, with
 * its undo steps; this keeps the Core's draft of it the same, saved locally a moment after the last key. Nothing here reaches
 * the stream: the theme's Save does that, and names exactly what the Core has.
 *
 * With no HTML of its own yet, the first change makes it (`start`). Where it was changed somewhere else as well, what is typed
 * here is neither lost nor saved over the other: the person chooses (`clash`).
 */
import type { LookContent, LookDetail, LookFrom, LookResult, LookStartResult } from "@showsteward/protocol";

export interface PlaceState {
  /** The HTML there, saved or only started. Null: it has none. */
  readonly look: LookDetail | null;
  /** The Core has what is on the screen, and `look.check` is about exactly this. */
  readonly saved: boolean;
  /** Why the last save was refused or never answered, in words. */
  readonly failed: string | null;
  /** It as it was changed somewhere else, while it was changed here too. */
  readonly clash: LookDetail | null;
}

export interface PlaceDraftDeps {
  start(content: LookContent, from?: LookFrom): Promise<LookStartResult>;
  saveDraft(change: { id: string; revision: number; content: LookContent; from?: LookFrom }): Promise<LookResult>;
  dropDraft(look: { id: string; revision: number }): Promise<LookResult>;
  /** Null once it has gone. */
  read(id: string): Promise<LookDetail | null>;
  /** A failed call in plain words. */
  words(err: unknown): string;
  /** It was changed somewhere else, and not here: what the editor shows from now on. */
  arrived(content: LookContent | null): void;
  waitMs?: number;
}

export interface PlaceDraft {
  readonly state: () => PlaceState;
  readonly subscribe: (listener: () => void) => () => void;
  /** What the editor has now; null for none of its own. `from`: where it was put in from, when it wasn't typed. */
  set(content: LookContent | null, from?: LookFrom): void;
  /** Saves what waits. True once the Core has it, otherwise why not. */
  flush(): Promise<true | string>;
  /** The newest news of this place: the look there and its revision, or null for none. */
  heard(look: { readonly id: string; readonly revision: number } | null): void;
  /** Reads it again, after the theme's Save. */
  reread(): Promise<void>;
  keepMine(): void;
  takeTheirs(): void;
  /** `keep`: what waits is still saved. Not so after "Don't save". */
  stop(keep: boolean): void;
}

const WAIT_MS = 300;

const only = ({ html, css, files, ownWay }: LookContent): LookContent => ({ html, css, files, ...(ownWay ? { ownWay } : {}) });
/** What is being worked on: the draft, or the version without one. */
export const contentOf = (look: LookDetail | null): LookContent | null => look && only(look.draft ?? look.current);
/** What was saved with the theme last; null for none, and for one that was only started. */
export const savedOf = (look: LookDetail | null): LookContent | null => (look?.named ? only(look.current) : null);
export const sameContent = (a: LookContent | null, b: LookContent | null): boolean =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.html === b.html &&
    a.css === b.css &&
    JSON.stringify([a.files, a.ownWay ?? null]) === JSON.stringify([b.files, b.ownWay ?? null]));

const CLASH = "It was changed somewhere else after you opened it. Choose which version to keep.";

export function createPlaceDraft(first: LookDetail | null, deps: PlaceDraftDeps): PlaceDraft {
  const listeners = new Set<() => void>();
  let look = first;
  let content = contentOf(first);
  /** What the Core has, as far as is known here. */
  let kept = content;
  let from: LookFrom | undefined;
  let failed: string | null = null;
  let clash: LookDetail | null = null;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let queue: Promise<unknown> = Promise.resolve();
  let now: PlaceState;

  /** None of its own is nothing to save: the theme's Save says so to the Core. */
  const isSaved = (): boolean => content === null || sameContent(content, kept);
  const tell = (): void => {
    now = { look, saved: isSaved(), failed, clash };
    [...listeners].forEach((listener) => listener());
  };
  now = { look, saved: true, failed, clash };

  /** One at a time: each change is made from the revision the one before it left. */
  const turn = <T>(work: () => Promise<T>): Promise<T> => {
    const mine = queue.then(work);
    queue = mine.catch(() => undefined);
    return mine;
  };

  /** It as it now is, whoever changed it. False when both sides changed. */
  function take(next: LookDetail | null): boolean {
    const theirs = contentOf(next);
    const untouched = sameContent(content, kept);
    if (next !== null && !untouched && !sameContent(theirs, kept) && !sameContent(theirs, content)) {
      clash = next;
      return false;
    }
    look = next;
    kept = theirs;
    clash = null;
    if (untouched && !sameContent(content, theirs)) {
      content = theirs;
      deps.arrived(theirs);
    }
    return true;
  }

  async function send(want: LookContent): Promise<LookResult | LookStartResult> {
    const mark = from ? { from } : {};
    if (!look) return deps.start(want, from);
    const { id, revision } = look;
    return look.draft && sameContent(want, savedOf(look)) ? deps.dropDraft({ id, revision }) : deps.saveDraft({ id, revision, content: want, ...mark });
  }

  async function save(): Promise<true | string> {
    for (let tries = 0; ; tries++) {
      if (clash) return CLASH;
      if (content === null) {
        // A draft of what is taken out isn't offered again after a crash. One only started goes when the theme is left.
        if (!look?.named || !look.draft) return true;
        const back = await deps.dropDraft({ id: look.id, revision: look.revision }).catch(() => null);
        if (!back?.ok) return true;
        look = back.look;
        kept = contentOf(look);
        tell();
        continue;
      }
      if (sameContent(content, kept)) return true;
      const sent = content;
      const mark = from;
      let result: LookResult | LookStartResult;
      try {
        result = await send(sent);
      } catch (err) {
        failed = deps.words(err);
        tell();
        return failed;
      }
      if (result.ok && "made" in result && !result.made) {
        // Somebody else was first, an assistant's suggestion kept as a draft: it is theirs until the person says otherwise.
        if (take(result.look)) continue;
        tell();
        return CLASH;
      }
      if (result.ok) {
        kept = sent;
        look = result.look;
        failed = null;
        if (from === mark) from = undefined;
      } else if (result.why === "gone") {
        // Deleted somewhere else: what is on the screen starts it again.
        look = kept = null;
        if (tries < 3) continue;
        failed = result.reason;
        tell();
        return failed;
      } else if (result.why === "stale" && result.look && take(result.look) && tries < 3) {
        // Something about it had changed, but not its HTML, so this is still what it was typed over.
        continue;
      } else {
        failed = clash ? null : result.reason;
        tell();
        return clash ? CLASH : result.reason;
      }
      tell();
      // Typed meanwhile: that has a timer of its own, but whoever waits for this wants all of it.
    }
  }

  const flush = (): Promise<true | string> => {
    clearTimeout(timer);
    return turn(save);
  };
  const reread = (id: string): Promise<void> =>
    turn(async () => {
      const next = await deps.read(id).catch(() => undefined);
      // No answer: the next change is refused as out of date, and brings the look with it.
      if (next === undefined || stopped) return;
      take(next);
      tell();
    });

  return {
    state: () => now,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(next, mark) {
      if (stopped) return;
      if (mark) from = mark;
      if (sameContent(next, content)) return;
      content = next;
      clearTimeout(timer);
      timer = setTimeout(() => void flush(), deps.waitMs ?? WAIT_MS);
      tell();
    },
    flush,
    heard(news) {
      if (stopped) return;
      // What this has asked for itself is on its way: by its turn it is known.
      void turn(async () => {
        if (stopped) return;
        if (news === null) {
          const there = look && (await deps.read(look.id).catch(() => undefined));
          if (there !== null || look === null) return;
          take(null);
          return tell();
        }
        if (look?.id === news.id && news.revision <= look.revision) return;
        const next = await deps.read(news.id).catch(() => undefined);
        if (!next || stopped || (look?.id === next.id && next.revision <= look.revision)) return;
        take(next);
        tell();
      });
    },
    reread: async () => {
      if (look) await reread(look.id);
    },
    keepMine() {
      if (!clash) return;
      look = clash;
      kept = contentOf(clash);
      clash = null;
      tell();
      void flush();
    },
    takeTheirs() {
      if (!clash) return;
      look = clash;
      content = kept = contentOf(clash);
      clash = null;
      failed = null;
      clearTimeout(timer);
      deps.arrived(content);
      tell();
    },
    stop(keep) {
      stopped = true;
      listeners.clear();
      if (keep) void flush();
      else clearTimeout(timer);
    },
  };
}
