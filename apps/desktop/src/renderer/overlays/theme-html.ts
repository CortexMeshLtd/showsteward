/**
 * The HTML of a theme that is open in the theme editor (S-O75): what each widget and alert that has been opened has, with the
 * Core's draft of it kept the same (place-draft.ts). The editor's own draft of the theme says what is on the screen
 * (own-themes-format.ts ThemeDraft.html), so Undo goes back over the HTML as over everything else.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  lookPlaceKey,
  type LookCheck,
  type LookContent,
  type LookFrom,
  type LookListState,
  type LookOpened,
  type LookPlace,
  type LookSummary,
} from "@showsteward/protocol";
import type { ConnectionState, ShowStewardBridge } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import type { PlacesHtml } from "./own-themes-format.js";
import { contentOf, createPlaceDraft, sameContent, savedOf, type PlaceDraft, type PlaceState } from "./place-draft.js";
import { placesAbove } from "./theme-places.js";

/** What the editor is told. */
export interface HtmlEvents {
  /** A place that has just been read: what it has now, and what was saved. */
  opened(key: string, now: LookContent | null, saved: LookContent | null): void;
  /** What counts as saved has changed: by a Save, here or in another window, or a yes to an assistant. */
  savedNow(key: string, saved: LookContent | null): void;
  /** Changed somewhere else, and not here. */
  arrived(key: string, content: LookContent | null): void;
}

export interface OpenPlace extends PlaceState {
  readonly place: LookPlace;
  /** What it has without any of its own, as the Core had it when it was opened. */
  readonly builtIn: LookContent;
  readonly builtInCheck: LookCheck;
}

export interface ThemeHtml {
  readonly subscribe: (listener: () => void) => () => void;
  /** Another number after any change. */
  readonly version: () => number;
  /** Reads a place, and those it follows. Nothing for one that is open. */
  open(place: LookPlace): Promise<void>;
  at(key: string): OpenPlace | null;
  /** Why it couldn't be read. */
  failed(key: string): string | null;
  /** The editor's draft has changed. `from`: where the HTML of `key` was put in from. */
  follow(html: PlacesHtml): void;
  put(key: string, content: LookContent, from: LookFrom): void;
  /** Saves what waits. Null once the Core has all of these, else the first it hasn't. */
  flush(keys: readonly string[]): Promise<{ key: string; reason: string } | null>;
  /** The newest news of every look there is. */
  heard(state: LookListState): void;
  /** Reads these again, after a Save. */
  reread(keys: readonly string[]): Promise<void>;
  keepMine(key: string): void;
  takeTheirs(key: string): void;
  /** Whether the Core has something that isn't saved, though the editor has gone back to what was. */
  leftOver(): boolean;
  stop(keep: boolean): void;
}

interface Opened {
  readonly place: LookPlace;
  readonly answer: LookOpened;
  readonly draft: PlaceDraft;
  saved: LookContent | null;
}

type Bridge = Pick<ShowStewardBridge, "request">;

export function createThemeHtml(theme: string, bridge: Bridge, on: HtmlEvents): ThemeHtml {
  const listeners = new Set<() => void>();
  const places = new Map<string, Opened>();
  const reading = new Map<string, Promise<void>>();
  const failures = new Map<string, string>();
  let version = 0;
  let stopped = false;
  const tell = (): void => {
    version++;
    [...listeners].forEach((listener) => listener());
  };

  async function read(place: LookPlace, key: string): Promise<void> {
    try {
      const answer = await bridge.request("widgetLooks.open", { theme, place });
      if (stopped) return;
      failures.delete(key);
      const saved = savedOf(answer.look);
      const draft = createPlaceDraft(answer.look, {
        start: (content, from) => bridge.request("widgetLooks.start", { theme, place, content, ...(from ? { from } : {}) }),
        saveDraft: (change) => bridge.request("widgetLooks.saveDraft", change),
        dropDraft: (look) => bridge.request("widgetLooks.dropDraft", look),
        read: (id) =>
          bridge.request("widgetLooks.get", { id }).catch((err: unknown) => {
            if (typeof err === "object" && err !== null && "code" in err && err.code === "bad_request") return null;
            throw err;
          }),
        words: (err) => failureText(err, "save"),
        arrived: (content) => on.arrived(key, content),
      });
      const opened: Opened = { place, answer, draft, saved };
      places.set(key, opened);
      draft.subscribe(() => {
        const now = savedOf(draft.state().look);
        if (!sameContent(now, opened.saved)) {
          opened.saved = now;
          on.savedNow(key, now);
        }
        tell();
      });
      on.opened(key, contentOf(answer.look), saved);
    } catch (err) {
      if (stopped) return;
      failures.set(key, failureText(err, "change"));
    }
    tell();
  }
  const open = async (place: LookPlace): Promise<void> => {
    await Promise.all(
      [place, ...placesAbove(place)].map(async (p) => {
        const key = lookPlaceKey(p);
        if (places.has(key)) return;
        const mine = reading.get(key) ?? read(p, key).finally(() => reading.delete(key));
        reading.set(key, mine);
        await mine;
      }),
    );
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    version: () => version,
    open,
    at(key) {
      const found = places.get(key);
      return found ? { place: found.place, builtIn: found.answer.builtIn, builtInCheck: found.answer.check, ...found.draft.state() } : null;
    },
    failed: (key) => failures.get(key) ?? null,
    follow(html) {
      for (const [key, content] of Object.entries(html)) places.get(key)?.draft.set(content);
    },
    put: (key, content, from) => places.get(key)?.draft.set(content, from),
    async flush(keys) {
      for (const key of keys) {
        const kept = (await places.get(key)?.draft.flush()) ?? true;
        if (kept !== true) return { key, reason: kept };
      }
      return null;
    },
    heard({ looks }) {
      const mine = new Map<string, LookSummary>(looks.filter((l) => l.home.theme === theme).map((l) => [lookPlaceKey(l.home.place), l]));
      for (const [key, { draft }] of places) draft.heard(mine.get(key) ?? null);
      // Something that isn't saved: from before ShowSteward stopped, or an assistant's suggestion kept as a draft.
      for (const [key, look] of mine) if ((!look.named || look.draftAt !== null) && !places.has(key)) void open(look.home.place);
    },
    reread: async (keys) => {
      await Promise.all(keys.map(async (key) => places.get(key)?.draft.reread()));
    },
    keepMine: (key) => places.get(key)?.draft.keepMine(),
    takeTheirs: (key) => places.get(key)?.draft.takeTheirs(),
    leftOver: () => [...places.values()].some(({ draft }) => ((look) => look !== null && (!look.named || look.draft !== null))(draft.state().look)),
    stop(keep) {
      stopped = true;
      listeners.clear();
      for (const { draft } of places.values()) draft.stop(keep);
    },
  };
}

/** The theme's HTML while its editor is open. `events` may be new each time. */
export function useThemeHtml(theme: string, connection: ConnectionState | null, events: HtmlEvents): { html: ThemeHtml; looks: LookListState | null } {
  const bridge = useBridge();
  const on = useRef(events);
  on.current = events;
  const [html] = useState(() =>
    createThemeHtml(theme, bridge, {
      opened: (...is) => on.current.opened(...is),
      savedNow: (...is) => on.current.savedNow(...is),
      arrived: (...is) => on.current.arrived(...is),
    }),
  );
  useSyncExternalStore(html.subscribe, html.version);
  const looks = useTopic("widgetLooks.state");
  useEffect(() => {
    if (looks && connection === "connected") html.heard(looks);
  }, [html, looks, connection]);
  return { html, looks };
}
