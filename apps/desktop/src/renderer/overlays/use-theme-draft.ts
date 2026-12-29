/**
 * One of the streamer's own themes while it is open (S-O06, S-O75): its name, its parts, its files and the HTML of every widget
 * and alert, with one list of undo steps over all of it. A change to its look is saved by itself a moment later. A change to
 * HTML waits for Save, which puts all of it on stream or nothing (`overlayThemes.save` does both).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { lookPlaceKey, lookPlaceOf, lookPlaceType, type LookCheck, type LookContent, type LookPlace, type OwnTheme } from "@showsteward/protocol";
import { useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { clashReason, nextStep } from "../shell/newer-version.js";
import { useDelayedSave } from "../shell/delayed-save.js";
import { useLeaveGuard } from "../shell/leave-guard.js";
import { createDrawnBook, useDrawnBook, whyNotSaved, type DrawnBook } from "./drawn-book.js";
import type { PreviewedLook } from "./look-preview.js";
import { themeRouteOf } from "./look-routes.js";
import { changedHtml, draftOf, leaveBody, lookChanged, nameProblem, swapHtml, withHtml, type PlacesHtml, type ThemeDraft } from "./own-themes-format.js";
import { keepSavedToast } from "./own-themes-data.js";
import { sameContent } from "./place-draft.js";
import { useThemeHtml, type OpenPlace } from "./theme-html.js";
import { placesAbove, typePlace } from "./theme-places.js";

/** Quick repeats of one setting (a slider dragged, a colour picked, a line typed) undo as one step. */
const MERGE_MS = 1000;
const STEPS = 200;
/** How long a look waits after the last change before it is saved. */
const LOOK_SAVE_MS = 400;
/** How long Save waits for the previews to have drawn what changed. */
const DRAWN_WAIT_MS = 8_000;

interface Step {
  label: string;
  before: ThemeDraft;
  after: ThemeDraft;
  key?: string;
  /** The place whose HTML it changed. */
  html?: string;
  at: number;
}

/** One change, with how to undo it. `key` merges quick repeats of one setting; `html`: the place whose HTML it changes. */
export type ChangeTheme = (label: string, next: (d: ThemeDraft) => ThemeDraft, key?: string, html?: string) => void;

/** What a place shows: its own HTML, or that of the place it follows. */
export interface ShownHtml {
  readonly key: string;
  readonly content: LookContent;
  /** What the checks say of it, or of it as it was a moment ago. */
  readonly check: LookCheck;
  /** What a preview draws: the last that passed the checks. */
  readonly drawn: PreviewedLook;
  /** It has HTML of its own. */
  readonly own: boolean;
}

/** Resolves with what `look` finds, or null when there is still nothing after `ms`. */
async function waitFor<T>(look: () => T | null, ms: number): Promise<T | null> {
  const end = Date.now() + ms;
  for (;;) {
    const found = look();
    if (found !== null || Date.now() > end) return found;
    await new Promise((resolve) => setTimeout(resolve, 80));
  }
}

/** A theme's look, as `overlayThemes.save` takes it. */
const lookToSave = (id: string, d: ThemeDraft) => ({ id, name: d.name.trim(), parts: d.parts, knobs: d.knobs, picture: d.picture, font: d.font });

export function useThemeDraft({
  theme,
  own,
  inUse,
  connection,
  named,
  openAt,
  puttingIn,
}: {
  theme: OwnTheme;
  own: readonly OwnTheme[];
  inUse: boolean;
  connection: ConnectionState | null;
  /** What a place is called: "Goal bar", "Goal bar: Nether fund". */
  named: (place: LookPlace) => string;
  /** Shows a place's HTML: what a Save that was refused is about. */
  openAt: (place: LookPlace) => void;
  /** The place a file is being put in now, so what comes for it is a step to undo; null for none. */
  puttingIn: { readonly current: { readonly key: string; readonly label: string } | null };
}) {
  const bridge = useBridge();
  const toaster = useToaster();
  const [saved, setSaved] = useState<ThemeDraft>(() => draftOf(theme));
  /** As it was when it was opened, for "Back to how it was when you opened it". */
  const [opened] = useState(saved);
  const [draft, setDraft] = useState<ThemeDraft>(saved);
  const [saving, setSaving] = useState(false);
  const [, setHistoryVersion] = useState(0);
  const undoStack = useRef<Step[]>([]);
  const redoStack = useRef<Step[]>([]);
  const draftRef = useRef(draft);
  const savedRef = useRef(saved);
  const [book] = useState<DrawnBook>(createDrawnBook);
  useDrawnBook(book);

  const keepLookNow = useRef<() => Promise<string | null>>(() => Promise.resolve(null));
  const saver = useDelayedSave<"look", null>(LOOK_SAVE_MS, () => void keepLookNow.current());
  const show = useCallback((next: ThemeDraft): void => {
    draftRef.current = next;
    setDraft(next);
  }, []);
  /** Shows what the person did, and has the look saved with it. */
  const showNew = useCallback(
    (next: ThemeDraft): void => {
      show(next);
      if (lookChanged(next, savedRef.current)) saver.later("look", null);
      else saver.drop("look");
    },
    [show, saver],
  );
  const keepAs = useCallback((next: ThemeDraft): void => {
    savedRef.current = next;
    setSaved(next);
  }, []);

  /** One change, with how to undo it. */
  const change = useCallback<ChangeTheme>(
    (label, next, key, html) => {
      const before = draftRef.current;
      const after = next(before);
      if (after === before) return;
      const last = undoStack.current.at(-1);
      const now = Date.now();
      if (key && last?.key === key && now - last.at < MERGE_MS) {
        last.after = after;
        last.at = now;
      } else {
        undoStack.current.push({ label, before, after, at: now, ...(key ? { key } : {}), ...(html ? { html } : {}) });
        if (undoStack.current.length > STEPS) undoStack.current.shift();
      }
      redoStack.current = [];
      showNew(after);
      setHistoryVersion((v) => v + 1);
    },
    [showNew],
  );
  /** The same in every step, for what the person didn't do here: Undo of something else must leave it as it is. */
  const inEveryStep = useCallback((fix: (d: ThemeDraft) => ThemeDraft): void => {
    for (const stack of [undoStack, redoStack]) stack.current = stack.current.map((s) => ({ ...s, before: fix(s.before), after: fix(s.after) }));
  }, []);

  // ---------- the HTML

  const kept = useRef(false);
  const { html, looks } = useThemeHtml(theme.id, connection, {
    opened(key, now, was) {
      const give = (d: ThemeDraft, content: LookContent | null): ThemeDraft => (key in d.html ? d : withHtml(d, key, content));
      keepAs(give(savedRef.current, was));
      inEveryStep((d) => give(d, now));
      show(give(draftRef.current, now));
      if (kept.current || sameContent(now, was)) return;
      kept.current = true;
      toaster.show({
        kind: "info",
        title: "Your unsaved changes are still here",
        text: `In the HTML of ${named(lookPlaceOf(key)!)}, from before. Nothing of it is on your stream until you save.`,
      });
    },
    savedNow: (key, was) => keepAs(withHtml(savedRef.current, key, was)),
    arrived(key, content) {
      if (puttingIn.current?.key === key) return change(puttingIn.current.label, (d) => withHtml(d, key, content), undefined, key);
      const was = draftRef.current.html[key] ?? null;
      inEveryStep((d) => swapHtml(d, key, was, content));
      show(withHtml(draftRef.current, key, content));
    },
  });
  useEffect(() => html.follow(draft.html), [html, draft.html]);

  /** The last version of each look that passed the checks: what its preview shows while something is marked red. */
  const good = useRef(new Map<string, string>());
  const lookOf = ({ look }: OpenPlace): PreviewedLook | null => {
    if (!look) return null;
    if (look.check.ok) good.current.set(look.id, look.check.hash);
    const hash = good.current.get(look.id) ?? (look.named ? look.current.hash : null);
    return hash === null || look.held ? null : { id: look.id, hash };
  };
  /** Null until it has been read. */
  const shownAt = (place: LookPlace): ShownHtml | null => {
    const key = lookPlaceKey(place);
    const here = html.at(key);
    if (!here) return null;
    const above = (): Omit<ShownHtml, "key" | "own"> | null => {
      const next = placesAbove(place).find((p) => draft.html[lookPlaceKey(p)]);
      if (next) return shownAt(next);
      const kind = html.at(lookPlaceKey(typePlace(lookPlaceType(place))));
      return kind && { content: kind.builtIn, check: kind.builtInCheck, drawn: "built-in" };
    };
    const mine = draft.html[key];
    const follows = above();
    if (!mine) return follows && { key, own: false, content: follows.content, check: follows.check, drawn: follows.drawn };
    return {
      key,
      own: true,
      content: mine,
      check: here.look?.check ?? follows?.check ?? here.builtInCheck,
      drawn: lookOf(here) ?? follows?.drawn ?? "built-in",
    };
  };

  // ---------- what stops a Save

  const changedKeys = useMemo(() => changedHtml(draft, saved), [draft, saved]);
  /** HTML that waits for Save. */
  const unsaved = changedKeys.length > 0;
  const problem = nameProblem(draft.name, own, theme.id);
  /** Why these can't be saved, and where to look; null when nothing is known that stops it. */
  const stopped = (keys: readonly string[]): { place: LookPlace; reason: string } | null => {
    for (const key of keys) {
      const at = html.at(key);
      if (!at) continue;
      const name = named(at.place);
      if (at.clash) return { place: at.place, reason: `Choose which version of ${name} to keep first` };
      if (!draftRef.current.html[key]) continue;
      const reason = at.look && whyNotSaved(name, at.look.check, book.of(at.look.check.hash));
      if (reason) return { place: at.place, reason };
    }
    return null;
  };

  // ---------- the theme, changed somewhere else

  /** The stamp of the version this editor works from, which a save sends as `readAt`. */
  const from = useRef(theme.updated);
  /** The newer one, while the person has still to choose between it and their changes here. */
  const [clash, setClash] = useState<OwnTheme | null>(null);
  const clashRef = useRef(clash);
  clashRef.current = clash;

  /** Pictures and fonts a save took out. They stay in the media library while the theme is open, so an Undo can put one back. */
  const replaced = useRef(new Set<string>());
  /** `newer` is now the saved version this editor works from. */
  const adopt = useCallback(
    (newer: OwnTheme, savedHtml: PlacesHtml = savedRef.current.html): void => {
      const { picture, font } = savedRef.current;
      for (const file of [picture, font]) if (file) replaced.current.add(file.asset);
      from.current = newer.updated;
      keepAs(draftOf(newer, savedHtml));
      clashRef.current = null;
      setClash(null);
    },
    [keepAs],
  );
  /** Shows `newer` in place of what is here, and leaves the HTML, which has news of its own. The undo steps go: each would bring back the older one whole. */
  const take = useCallback(
    (newer: OwnTheme): void => {
      undoStack.current = [];
      redoStack.current = [];
      setHistoryVersion((v) => v + 1);
      saver.drop("look");
      adopt(newer);
      show(draftOf(newer, draftRef.current.html));
    },
    [adopt, show, saver],
  );
  // What comes while a save is on its way waits for its answer.
  const [keeping, setKeeping] = useState(false);
  const seen = useRef(theme);
  useEffect(() => {
    if (saving || keeping || seen.current === theme) return;
    seen.current = theme;
    const is = savedRef.current;
    const step = nextStep({
      from: from.current,
      saved: theme.updated,
      same: !lookChanged(draftOf(theme), is),
      dirty: lookChanged(draftRef.current, is),
    });
    if (step === "take") take(theme);
    else if (step === "clash") setClash(theme);
    else {
      from.current = theme.updated;
      setClash(null);
    }
  }, [theme, saving, keeping, take]);
  // "Choose which version to keep" goes once one is chosen, or with the page.
  const clashToast = useRef<number | null>(null);
  const clashing = clash !== null;
  useEffect(() => {
    if (!clashing) return;
    return () => {
      if (clashToast.current !== null) toaster.dismiss(clashToast.current);
      clashToast.current = null;
    };
  }, [clashing, toaster]);

  // ---------- the look, saved as it goes

  /** One save at a time: each works from the stamp of the one before it. */
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const lookProblem = useRef<number | null>(null);
  const keepLook = async (): Promise<string | null> => {
    saver.drop("look");
    const d = draftRef.current;
    if (!lookChanged(d, savedRef.current)) return null;
    if (lookProblem.current !== null) toaster.dismiss(lookProblem.current);
    lookProblem.current = null;
    const refuse = (reason: string): string => {
      const text = /[.!?]$/.test(reason) ? reason : `${reason}.`;
      lookProblem.current = toaster.show({ kind: "problem", title: "Not saved", text });
      return text;
    };
    if (clashRef.current) return refuse(clashReason("theme"));
    setKeeping(true);
    try {
      const result = await bridge.request("overlayThemes.save", { ...lookToSave(theme.id, d), html: [], keepFiles: true, readAt: from.current });
      if (!result.ok) return refuse(result.reason);
      adopt(result.theme);
      if (result.used) toaster.show({ kind: "done", title: `${result.theme.name} is on your stream`, text: "All your alerts changed with it." });
      return null;
    } catch (err) {
      return refuse(failureText(err, "save"));
    } finally {
      setKeeping(false);
    }
  };
  keepLookNow.current = () => {
    const kept = queue.current.then(keepLook);
    queue.current = kept;
    return kept;
  };

  // ---------- Save, for the HTML

  const busy = useRef(false);
  /** "Not saved" and why: it goes when Save is pressed again. */
  const notSaved = useRef<number | null>(null);
  /** Saves what is on screen; null once it is saved, else why not. */
  const save = async (): Promise<string | null> => {
    if (busy.current) return "It is still being saved.";
    if (notSaved.current !== null) toaster.dismiss(notSaved.current);
    notSaved.current = null;
    const refuse = (reason: string, place: LookPlace | null = null): string => {
      const text = /[.!?]$/.test(reason) ? reason : `${reason}.`;
      const shown = toaster.show({ kind: "problem", title: "Not saved", text });
      if (clashRef.current) clashToast.current = shown;
      else notSaved.current = shown;
      if (place) openAt(place);
      return text;
    };
    if (clashRef.current) {
      if (clashToast.current !== null) toaster.dismiss(clashToast.current);
      return refuse(clashReason("theme"));
    }
    if (problem) return refuse(problem);
    const d = draftRef.current;
    const keys = changedHtml(d, savedRef.current);
    // Only a clash stops it here: what the checks say may be of the HTML as it was before the last key.
    const before = stopped(keys.filter((key) => html.at(key)?.clash));
    if (before) return refuse(before.reason, before.place);
    busy.current = true;
    setSaving(true);
    saver.drop("look");
    await queue.current;
    try {
      const unsent = await html.flush(keys);
      if (unsent) return refuse(unsent.reason, lookPlaceOf(unsent.key));
      // What goes on stream has been drawn here first, so its speed is known.
      const wanted = keys.filter((key) => d.html[key]);
      const waiting = (): string | undefined => wanted.find((key) => ((look) => look && !stopped([key]) && !book.of(look.check.hash))(html.at(key)?.look));
      await waitFor(() => (waiting() === undefined ? true : null), DRAWN_WAIT_MS);
      const after = stopped(keys);
      if (after) return refuse(after.reason, after.place);
      const undrawn = waiting();
      if (undrawn !== undefined)
        return refuse(`The preview hasn't finished drawing ${named(lookPlaceOf(undrawn)!)}, so nobody knows yet how it does on stream. Try again in a moment`);
      const result = await bridge.request("overlayThemes.save", {
        ...lookToSave(theme.id, d),
        keepFiles: true,
        html: keys.map((key) => {
          const { place, look } = html.at(key)!;
          return look && d.html[key]
            ? { place, look: look.id, revision: look.revision, hash: look.check.hash }
            : { place, look: null, revision: look?.revision ?? null };
        }),
        readAt: from.current,
      });
      if (!result.ok) {
        if (result.place) void html.reread([lookPlaceKey(result.place)]);
        return refuse(result.reason, result.place);
      }
      const same = draftRef.current === d;
      adopt(result.theme, { ...savedRef.current.html, ...Object.fromEntries(keys.map((key) => [key, d.html[key] ?? null])) });
      if (same) show(draftOf(result.theme, draftRef.current.html));
      await html.reread(keys);
      const { name } = result.theme;
      keepSavedToast(
        toaster.show({ kind: "done", title: result.used ? `Saved. ${name} is now on your stream.` : inUse ? `Saved. ${name} is updated in OBS.` : "Saved" }),
      );
      return null;
    } catch (err) {
      return refuse(failureText(err, "save"));
    } finally {
      busy.current = false;
      setSaving(false);
      // What changed in its look meanwhile.
      if (lookChanged(draftRef.current, savedRef.current)) saver.later("look", null);
    }
  };
  const latestSave = useRef(save);
  latestSave.current = save;
  const saveNow = useCallback((): Promise<string | null> => latestSave.current(), []);

  // ---------- undo

  /** What it undid, for whoever says so. */
  const step = useCallback(
    (back: boolean): { label: string; html: string | null } | null => {
      const [out, into] = back ? [undoStack, redoStack] : [redoStack, undoStack];
      const last = out.current.pop();
      if (!last) return null;
      into.current.push(last);
      showNew(back ? last.before : last.after);
      setHistoryVersion((v) => v + 1);
      return { label: last.label, html: last.html ?? null };
    },
    [showNew],
  );

  // ---------- leaving

  const dropped = useRef(false);
  const discard = useCallback((): void => {
    void bridge.request("overlayThemes.discard", { id: theme.id }).catch(() => undefined);
  }, [bridge, theme.id]);
  const within = (route: string): boolean => themeRouteOf(route)?.id === theme.id;
  // Every way out waits for the look, and asks first when HTML is unsaved (shell/leave-guard.tsx).
  useLeaveGuard({
    name: () => savedRef.current.name,
    quiet: true,
    dirty: () => lookChanged(draftRef.current, savedRef.current),
    save: async () => (await keepLookNow.current()) ?? true,
    discard: () => saver.drop("look"),
    within,
  });
  useLeaveGuard({
    name: () => savedRef.current.name,
    about: () => leaveBody(changedHtml(draftRef.current, savedRef.current).map((key) => named(lookPlaceOf(key)!))),
    dirty: () => changedHtml(draftRef.current, savedRef.current).length > 0,
    save: async () => (await saveNow()) ?? true,
    discard() {
      dropped.current = true;
      html.stop(false);
      discard();
    },
    within,
  });
  useEffect(() => {
    const files = replaced.current;
    return () => {
      // The last look is on its way: what it no longer has goes after it. One that another theme uses stays.
      void queue.current.then(() => {
        const { picture, font } = savedRef.current;
        for (const id of files) if (id !== picture?.asset && id !== font?.asset) void bridge.request("assets.remove", { id }).catch(() => undefined);
      });
    };
  }, [bridge]);
  useEffect(
    () => () => {
      if (dropped.current) return;
      // Started, and undone again: nothing of it is left behind to be offered next time.
      const nothing = changedHtml(draftRef.current, savedRef.current).length === 0 && html.leftOver();
      html.stop(true);
      if (nothing) discard();
    },
    [html, discard],
  );

  /** The theme has been deleted: nothing here is saved or asked about. */
  const gone = useCallback((): void => {
    dropped.current = true;
    saver.drop("look");
    html.stop(false);
    keepAs(draftRef.current);
  }, [saver, html, keepAs]);

  return {
    id: theme.id,
    draft,
    saved,
    opened,
    gone,
    unsaved,
    saving,
    problem,
    changedKeys,
    change,
    step,
    canUndo: undoStack.current.length > 0,
    canRedo: redoStack.current.length > 0,
    html,
    looks,
    book,
    shownAt,
    /** Why Save can't be pressed, as far as is known. */
    stopped: stopped(changedKeys)?.reason ?? null,
    clash,
    take,
    keepMine(newer: OwnTheme): void {
      adopt(newer);
      if (changedHtml(draftRef.current, savedRef.current).length > 0) void saveNow();
      else void keepLookNow.current();
    },
    save: saveNow,
  };
}
export type ThemeDesk = ReturnType<typeof useThemeDraft>;
