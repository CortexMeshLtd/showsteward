/**
 * Decisions 72 and 76: HTML that AI assistants suggest for a place in a theme (S-O36, S-O37), kept apart from the looks and
 * from the streamer's own drafts until the streamer answers. An assistant's side is `suggest` and `from` only; everything that
 * changes a look is the streamer's side, reached from the app's own windows (./ipc.ts).
 *
 * - Checked by the one checker when it comes and again when it is used. One with an error never gets here.
 * - Made from a revision, or from there being nothing yet: after any change to the place it is refused, with it as it is now.
 * - An answer names the suggestion's `hash` and the place's revision, so a yes covers exactly what was drawn.
 * - One whose theme or widget isn't here (another profile is in use) waits out of sight. Deleting it is the same to it.
 */
import { randomBytes } from "node:crypto";
import {
  LOOK_SUGGESTION_LIMITS,
  lookHomeKey,
  lookPlaceType,
  lookSuggestionsSettingsSchema,
  type AnsweredLookSuggestion,
  type LookAnswer,
  type LookAuthor,
  type LookCheck,
  type LookContent,
  type LookDetail,
  type LookDocument,
  type LookHome,
  type LookProblem,
  type LookSuggestionDetail,
  type LookSuggestionResult,
  type LookSuggestionsSettings,
  type LookSuggestionsState,
  type LookSuggestionSummary,
  type LookSuggestionTurnDownResult,
  type LookType,
  type SavedLookSuggestion,
} from "@showsteward/protocol";
import type { AssetUseOf } from "../assets/index.js";
import { lookHash } from "../look-files/index.js";
import { overlayLayoutArea, overlayThemeArea, ownThemesArea } from "../overlay/index.js";
import type { Clock, Logger } from "../ports/index.js";
import { defineArea, type Settings } from "../settings/index.js";
import { contentFor, lookDocument } from "./looks.js";
import type { WidgetLooks } from "./widget-looks.js";

/** Never in a set-up file or a backup, and the same for every profile: what waits here is for the streamer at this PC. */
export const lookSuggestionsArea = defineArea<LookSuggestionsSettings>({
  name: "look-suggestions",
  version: 1,
  defaults: { waiting: [], answered: [] },
  parse: (data) => lookSuggestionsSettingsSchema.parse(data),
});

export interface SuggestedLook {
  readonly home: LookHome;
  /** Of the look the place has, as it was read; null where it had none of its own. */
  readonly revision: number | null;
  readonly html: string;
  readonly css: string;
  /** Left out: the files the place has now. */
  readonly files?: LookContent["files"] | undefined;
  /** For alerts: its own way in and out. Left out: as it is now; null: with the animation. */
  readonly ownWay?: LookContent["ownWay"] | null;
  readonly note?: string | undefined;
}

export type SuggestResult =
  | {
      readonly ok: true;
      readonly id: string;
      readonly name: string;
      readonly themeName: string;
      readonly type: LookType;
      readonly replaced: boolean;
      readonly check: LookCheck;
    }
  | {
      readonly ok: false;
      readonly why: "gone" | "stale" | "held" | "problems" | "same" | "full" | "often";
      readonly reason: string;
      readonly problems: readonly LookProblem[];
      /** The place's own as it is now, where it has any. */
      readonly look: LookDetail | null;
    };

/** What the streamer did with one, for "What assistants have done" and its Undo. */
export interface AnsweredSuggestion {
  readonly suggestion: SavedLookSuggestion;
  readonly answer: LookAnswer;
  /** The look afterwards; null when it was turned down. */
  readonly look: LookDetail | null;
  /** The version used before, where one was used; null where the place had none of its own. */
  readonly before: number | null;
}

export interface LookSuggestionsDeps {
  /** Open, with `lookSuggestionsArea` and those of the looks registered. */
  settings: Settings;
  looks: WidgetLooks;
  /** When an alert is changed or deleted: one may be for it. */
  alertsChanged?: (listener: () => void) => () => void;
  /** After the streamer's answer. */
  answered: (done: AnsweredSuggestion) => void;
  clock: Clock;
  logger: Logger;
  /** New suggestions' ids (tests pass their own). */
  newId?: () => string;
}

export interface LookSuggestions {
  state(): LookSuggestionsState;
  subscribe(listener: (state: LookSuggestionsState) => void): () => void;
  get(id: string): LookSuggestionDetail | null;
  /** From an assistant. Everything is asked and saved in one step, before anything else can come between. */
  suggest(by: SavedLookSuggestion["assistant"], what: SuggestedLook): Promise<SuggestResult>;
  /** What one assistant sent: what still waits, and the last answers. */
  from(assistant: string): { waiting: LookSuggestionSummary[]; answered: AnsweredLookSuggestion[] };
  use(id: string, hash: string, revision: number | null): Promise<LookSuggestionResult>;
  keep(id: string, hash: string, revision: number | null, replaceDraft: boolean): Promise<LookSuggestionResult>;
  turnDown(id: string, hash: string): Promise<LookSuggestionTurnDownResult>;
  /** The assistant was removed: what it has waiting goes too. */
  forget(assistant: string): Promise<void>;
  /** For the closed frame's own address, so a suggestion is previewed the way every look is drawn. */
  document(id: string, hash: string): LookDocument | null;
  asset(id: string, hash: string, file: string): string | null;
  assetUses(): AssetUseOf[];
  start(): () => void;
}

const GONE = "That suggestion isn't waiting any more. It may have been answered in another window.";

export function createLookSuggestions(deps: LookSuggestionsDeps): LookSuggestions {
  const { settings, looks } = deps;
  const log = deps.logger.child("look-suggestions");
  const now = (): number => deps.clock.now().getTime();
  const listeners = new Set<(state: LookSuggestionsState) => void>();
  /** When each assistant sent its last ones. */
  const sent = new Map<string, number[]>();
  /** The streamer's answers, one after another: a second press finds the first one's answer. */
  let answering: Promise<unknown> = Promise.resolve();
  let lastSaid = "";

  const kept = (): LookSuggestionsSettings => settings.get(lookSuggestionsArea);
  /** Its theme is here, and the widget or alert it is for. */
  const waiting = (): SavedLookSuggestion[] => kept().waiting.filter((s) => looks.named(s.home) !== null);
  const find = (id: string): SavedLookSuggestion | undefined => waiting().find((s) => s.id === id);

  function summary(s: SavedLookSuggestion): LookSuggestionSummary {
    const { id, assistant, home, type, hash, at } = s;
    const look = looks.at(home);
    const { name, themeName } = looks.named(home) ?? { name: s.name, themeName: "" };
    return { id, assistant, home, type, hash, at, look: look?.id ?? null, name, themeName, usedBy: looks.wouldHave(home) };
  }
  const summaries = (list: readonly SavedLookSuggestion[]): LookSuggestionSummary[] => list.map(summary);
  const state = (): LookSuggestionsState => ({ waiting: summaries(waiting()) });

  function detail(s: SavedLookSuggestion): LookSuggestionDetail {
    const current = looks.at(s.home);
    const content = contentFor(s.type, s);
    return {
      ...summary(s),
      content,
      note: s.note,
      check: looks.check(s.type, s),
      current,
      now: current ? contentFor(s.type, current.current) : (looks.under(s.home)?.builtIn ?? content),
      changedSince: (current?.hash ?? null) !== (s.basedOn?.hash ?? null),
    };
  }

  const tell = (): void => {
    const next = state();
    const said = JSON.stringify(next);
    if (said === lastSaid) return;
    lastSaid = said;
    for (const listener of [...listeners]) listener(next);
  };

  // ---------------------------------------------------------------- the assistant's side

  function makeId(): string {
    const taken = new Set(kept().waiting.map((s) => s.id));
    for (;;) {
      const id = deps.newId?.() ?? `sug-${randomBytes(6).toString("hex")}`;
      if (!taken.has(id)) return id;
    }
  }

  async function suggest(assistant: SavedLookSuggestion["assistant"], what: SuggestedLook): Promise<SuggestResult> {
    const { home } = what;
    const look = looks.at(home);
    const no = (why: Extract<SuggestResult, { ok: false }>["why"], reason: string, problems: readonly LookProblem[] = []): SuggestResult => ({
      ok: false,
      why,
      reason,
      problems,
      look,
    });
    const called = looks.named(home);
    if (!called) return no("gone", "That theme, or that widget or alert, isn't there any more. Read list_widget_looks again.");
    const { name, themeName } = called;
    if (look?.held) return no("held", `The HTML for ${name} came from a file or a backup, and the streamer has to look at it before anybody can change it.`);
    if ((look?.revision ?? null) !== what.revision)
      return no(
        "stale",
        !look
          ? `${name} has no HTML of its own in this theme, so there is no revision to give. Send it again with revision left out.`
          : what.revision === null
            ? `${name} has HTML of its own in this theme already, so nothing was suggested. Make your change to it as it is now, and send that with its revision.`
            : `The HTML for ${name} has changed since you read it, so nothing was suggested. Make your change to it as it is now, and send that.`,
      );
    const type = lookPlaceType(home.place);
    const has = look?.current ?? looks.under(home)?.builtIn;
    const ownWay = what.ownWay === undefined ? has?.ownWay : (what.ownWay ?? undefined);
    const content = contentFor(type, { html: what.html, css: what.css, files: what.files ?? has?.files ?? [], ownWay });
    const check = looks.check(type, content);
    if (!check.ok) return no("problems", "It has errors, so it wasn't suggested. Put these right and send it again.", check.problems);
    if (has && check.hash === lookHash(type, has)) return no("same", `That is the HTML for ${name} as it is now: nothing would change.`);

    const { waiting: before, answered } = kept();
    const seen = waiting();
    const earlier = seen.find((s) => s.assistant.id === assistant.id && lookHomeKey(s.home) === lookHomeKey(home));
    if (earlier?.hash === check.hash) return no("same", "You have already suggested exactly this, and it is waiting for the streamer.");
    if (!earlier && seen.length >= LOOK_SUGGESTION_LIMITS.waiting)
      return no("full", `${LOOK_SUGGESTION_LIMITS.waiting} suggestions are waiting for the streamer already. Ask them to answer those first.`);
    const at = now();
    const lately = (sent.get(assistant.id) ?? []).filter((t) => t > at - LOOK_SUGGESTION_LIMITS.sentMs);
    if (lately.length >= LOOK_SUGGESTION_LIMITS.sent)
      return no(
        "often",
        `At most ${LOOK_SUGGESTION_LIMITS.sent} suggestions in ${LOOK_SUGGESTION_LIMITS.sentMs / 60_000} minutes. Use check_widget_look to try things out.`,
      );
    sent.set(assistant.id, [...lately, at]);

    const suggestion: SavedLookSuggestion = {
      ...content,
      id: earlier?.id ?? makeId(),
      assistant,
      home,
      name,
      type,
      hash: check.hash,
      basedOn: look ? { version: look.version, hash: look.hash } : null,
      note: what.note?.replace(/\r\n/g, "\n").trim() || null,
      at,
    };
    const rest = before.filter((s) => s !== earlier);
    // Those out of sight make room, the oldest first: none in sight does.
    const inView = new Set(seen);
    for (let i = rest.length - 1; i >= 0 && rest.length >= LOOK_SUGGESTION_LIMITS.waiting * 5; i--) if (!inView.has(rest[i]!)) rest.splice(i, 1);
    await settings.set(lookSuggestionsArea, { waiting: [suggestion, ...rest], answered });
    log.info("an assistant suggested HTML", { assistant: assistant.id, place: lookHomeKey(home), replaced: earlier !== undefined });
    return { ok: true, id: suggestion.id, name, themeName, type, replaced: earlier !== undefined, check };
  }

  // ---------------------------------------------------------------- the streamer's side

  const author = (s: SavedLookSuggestion): LookAuthor => ({ who: "assistant", name: s.assistant.name });

  /** Takes an answered one out. A newer one that came in its place meanwhile stays. */
  async function done(s: SavedLookSuggestion, answer: LookAnswer, look: LookDetail | null, before: number | null): Promise<void> {
    const { id, home, name, type, at } = s;
    const said: AnsweredLookSuggestion = { id, home, name, type, at, assistant: s.assistant.id, answer, answeredAt: now() };
    await settings.update(lookSuggestionsArea, (k) => ({
      waiting: k.waiting.filter((w) => w.id !== id || w.hash !== s.hash),
      answered: [said, ...k.answered].slice(0, LOOK_SUGGESTION_LIMITS.answered),
    }));
    log.info("the streamer answered suggested HTML", { assistant: s.assistant.id, place: lookHomeKey(home), answer });
    deps.answered({ suggestion: s, answer, look, before });
  }

  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const next = answering.then(work, work);
    answering = next.catch(() => undefined);
    return next;
  };

  type No = Extract<LookSuggestionResult, { ok: false }>;
  const refuse = (why: No["why"], reason: string, s?: SavedLookSuggestion): No => ({ ok: false, why, reason, suggestion: s ? detail(s) : null });
  const NEWER = "The assistant has sent a newer one. Look at that one before you decide.";
  const STALE = "This HTML has changed since you opened this. Look at it as it is now, then decide.";

  /** What the streamer was shown, if it is still so. */
  function shown(id: string, hash: string): SavedLookSuggestion | No {
    const s = find(id);
    if (!s) return refuse("gone", GONE);
    return s.hash === hash ? s : refuse("newer", NEWER, s);
  }

  function use(id: string, hash: string, revision: number | null): Promise<LookSuggestionResult> {
    return inTurn(async () => {
      const s = shown(id, hash);
      if ("ok" in s) return s;
      const was = looks.at(s.home);
      const result = await looks.takeSuggested(s.home, revision, s, author(s), "version");
      if (!result.ok) return refused(result, s);
      await done(s, "used", result.look, was?.named ? was.version : null);
      return result;
    });
  }

  function keep(id: string, hash: string, revision: number | null, replaceDraft: boolean): Promise<LookSuggestionResult> {
    return inTurn(async () => {
      const s = shown(id, hash);
      if ("ok" in s) return s;
      const look = looks.at(s.home);
      if ((look?.revision ?? null) !== revision) return refuse("stale", STALE, s);
      if (look?.draft && !replaceDraft) return refuse("draft", `You have changed the HTML for ${look.name} yourself, and not saved it yet.`, s);
      const result = await looks.takeSuggested(s.home, revision, s, author(s), "draft");
      if (!result.ok) return refused(result, s);
      await done(s, "kept", result.look, null);
      return result;
    });
  }

  function refused({ why, reason }: { why: string; reason: string }, s: SavedLookSuggestion): No {
    if (why === "stale") return refuse("stale", STALE, find(s.id));
    const kind = why === "problems" || why === "held" || why === "full" ? why : "gone";
    return refuse(kind, reason, find(s.id));
  }

  const contentOf = (id: string, hash: string): SavedLookSuggestion | null => {
    const s = kept().waiting.find((w) => w.id === id && w.hash === hash);
    return s && looks.check(s.type, s).ok ? s : null;
  };

  return {
    state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    get(id) {
      const s = find(id);
      return s ? detail(s) : null;
    },
    suggest,
    from: (assistant) => ({
      waiting: summaries(waiting().filter((s) => s.assistant.id === assistant)),
      answered: kept().answered.filter((a) => a.assistant === assistant),
    }),
    use,
    keep,
    turnDown: (id, hash) =>
      inTurn(async () => {
        const s = shown(id, hash);
        if ("ok" in s) return { ok: false, suggestion: s.suggestion };
        await done(s, "turned-down", null, null);
        return { ok: true, suggestion: null };
      }),
    async forget(assistant) {
      sent.delete(assistant);
      if (kept().waiting.some((s) => s.assistant.id === assistant) || kept().answered.some((a) => a.assistant === assistant))
        await settings.update(lookSuggestionsArea, (k) => ({
          waiting: k.waiting.filter((s) => s.assistant.id !== assistant),
          answered: k.answered.filter((a) => a.assistant !== assistant),
        }));
    },
    document(id, hash) {
      const s = contentOf(id, hash);
      return s ? lookDocument(s.type, s) : null;
    },
    asset: (id, hash, file) => contentOf(id, hash)?.files.find((f) => f.name === file)?.asset ?? null,
    assetUses: () =>
      waiting().flatMap((s) =>
        [...new Set(s.files.map((f) => f.asset))].map((asset) => ({
          asset,
          where: "look" as const,
          id: looks.at(s.home)?.id ?? s.id,
          name: `${looks.named(s.home)?.themeName ?? "A theme"}: ${looks.nameOf(s.home.place)}, suggested`,
        })),
      ),
    start() {
      lastSaid = JSON.stringify(state());
      const stops = [
        settings.subscribe(lookSuggestionsArea, tell),
        looks.subscribe(tell),
        // What each is for: its theme, its widget and what those are called.
        settings.subscribe(ownThemesArea, tell),
        settings.subscribe(overlayThemeArea, tell),
        settings.subscribe(overlayLayoutArea, tell),
        ...(deps.alertsChanged ? [deps.alertsChanged(tell)] : []),
      ];
      return () => {
        for (const stop of stops) stop();
      };
    },
  };
}
