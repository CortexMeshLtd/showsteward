/**
 * Decisions 72 and 76: a widget's own HTML and CSS (S-O31 to S-O38, S-O75 to S-O79, O-34). Keeps the looks (area.ts), makes
 * every change to one through the one checker (check.ts), says which look a widget's page is sent, and why one isn't showing.
 *
 * - A look belongs to one place in one of the streamer's own themes (its `home`), and the theme names those that were saved.
 *   One the theme doesn't name is only a draft of something new, and is never on stream. The theme's Save puts drafts to
 *   use (theme-html.ts): nothing a window asks for here does.
 * - A widget has the look the theme in use has for that very widget, or else for its kind, worked out here each time: so
 *   switching theme never writes to a widget.
 * - A sound's small alert (O-30) is no widget: the Alerts widgets that show it are told its kind's look, to have ready.
 * - The overlay page is told a look's id and hash, never its HTML (`withLooks`). A layout without looks goes out as it is.
 * - Only a version that passes today's checks, isn't held and wasn't too slow is named to the page. Anything else is the
 *   built-in one: never an empty box.
 * - The pages say how each look is doing in their status (`heard`). A look too slow in OBS is stopped here and kept so,
 *   also after a restart; one that couldn't be drawn is the page's to try again (the widget host).
 */
import {
  alertNoun,
  LOOK_LIMITS,
  lookPlaceType,
  OVERLAY_THEMES,
  standInTags,
  widgetLabel,
  withLive,
  withLookAt,
  type AlertCardReport,
  type AlertLookFrom,
  type AlertLookReport,
  type AnyAlertKey,
  type LookAuthor,
  type LookCheck,
  type LookContent,
  type LookDetail,
  type LookDocument,
  type LookFault,
  type LookFrame,
  type LookFrom,
  type LookHome,
  type LookListState,
  type LookOpened,
  type LookPlace,
  type LookRefusal,
  type LookOverReport,
  type LookReport,
  type LookResult,
  type LookSource,
  type LookSourceResult,
  type LookStartResult,
  type LookSummary,
  type LookType,
  type LookVersion,
  type OwnTheme,
  type PlayerState,
  type PlayerStateWidget,
  type PlayerWidget,
  type SavedLook,
} from "@showsteward/protocol";
import type { AssetUseOf } from "../assets/index.js";
import type { HealthStatus } from "../diagnostics/index.js";
import { everyLayout, overlayLayoutArea, overlayThemeArea, ownThemesArea, withThemeHtml, type Overlay } from "../overlay/index.js";
import { systemSchedule, type Clock, type Logger, type Schedule } from "../ports/index.js";
import { areaChange, setTogether, type Settings } from "../settings/index.js";
import { widgetLooksArea, type LookDraftPart } from "./area.js";
import { builtInLook, emptyLook } from "./built-in.js";
import { checkLook, checkLookHere, lookHash, type PictureSize } from "../look-files/index.js";
import { createNotShown, looksNotShownArea, stillHides, type LookToSee, type NotShown } from "./not-shown.js";
import {
  contentFor,
  currentVersion,
  freeLookId,
  FULL,
  isNamed,
  lookAt,
  lookDocument,
  lookKindName,
  lookTypeOf,
  namedLook,
  newLook,
  isStageLookType,
  type StageLookType,
  ON_STAGES,
  STAGE_LOOK_TYPES,
  versionOf,
  whatFor,
  withNextVersion,
} from "./looks.js";

export interface WidgetLooksDeps {
  /** Open, with `widgetLooksArea`, `overlayLayoutArea` and the two theme areas registered. */
  settings: Settings;
  overlay: Pick<Overlay, "saved" | "republish">;
  /** What the media library has under this name now, with its size; null for nothing. */
  library: (asset: string) => PictureSize | null;
  /** The alerts, which have looks too (../alert-looks). */
  alerts?: AlertsWithLooks;
  clock: Clock;
  logger: Logger;
  /** New looks' ids (tests pass their own). */
  newId?: () => string;
  schedule?: Schedule;
  /** There may be a look to look at out of sight (`toSee`). */
  toSeeChanged?: () => void;
}

export interface AlertsWithLooks {
  /** What has this look now, in words, "every alert but Cheer"; null when nothing does. */
  usedBy(id: string): string | null;
  /** "Cheer alert", "Cheer alert, 1,000 or more"; null when there is no such alert or variation any more. */
  nameOf(alert: string, variation: number | null): string | null;
  /** Every size the alerts have, for the looks to be looked at in. */
  sizes?(): readonly AlertSize[];
}

/** A size of one of the streamer's alerts. */
export interface AlertSize {
  readonly kind: AnyAlertKey;
  readonly alert: string;
  readonly variation: number;
  /** The sizes of this alert are its sub tiers. */
  readonly byTier: boolean;
}

/** The looks for alerts a page keeps ready, and the last alerts one of them didn't show all of. */
export interface AlertReports {
  readonly looks: readonly AlertLookReport[];
  readonly cards: readonly AlertCardReport[];
  /** Only on the previews' page: a look that is looked at out of sight. */
  readonly over?: LookOverReport | undefined;
}

/** What the Core knows of a page that says how its looks are doing (the overlay server's pages()). */
export interface LookPage {
  readonly obs: boolean;
  readonly lastStatus: { readonly looks?: readonly LookReport[] | undefined; readonly alertLooks?: AlertReports | undefined; readonly at: string } | null;
}

export const YOU: LookAuthor = { who: "you", name: null };

export interface WidgetLooks {
  state(): LookListState;
  subscribe(listener: (state: LookListState) => void): () => void;
  get(id: string): LookDetail | null;
  version(id: string, number: number): { version: LookVersion; check: LookCheck } | null;
  /** `saved`: it was saved before, so pictures larger than the limit since are only advice. */
  check(type: LookType, content: LookContent, saved?: boolean): LookCheck;
  /** What the editor opens on. Null: the theme has gone. */
  open(home: LookHome): LookOpened | null;
  /** The first change typed in a place with none of its own. Where there is one already, that one, as it is. */
  startAt(home: LookHome, content: LookContent, from?: LookFrom): Promise<LookStartResult>;
  source(home: LookHome, from: LookSource): LookSourceResult;
  saveDraft(id: string, revision: number, content: LookContent, from?: LookFrom): Promise<LookResult>;
  /** The place's draft, in place of any there, whatever it had: a file the streamer looked at. `from` in words. */
  draftAt(home: LookHome, content: LookContent, by: LookAuthor, from: string): Promise<LookResult>;
  /** The look of this very place, saved or only started; null for none. */
  at(home: LookHome): LookDetail | null;
  /** What the place has without one of its own. Null: the theme has gone. */
  under(home: LookHome): Pick<LookOpened, "builtIn" | "builtInFrom"> | null;
  /** The place and its theme by name; null when either isn't there any more. */
  named(home: LookHome): { readonly name: string; readonly themeName: string } | null;
  /** The widgets on the overlay now that would change with this place's HTML. */
  wouldHave(home: LookHome): LookSummary["usedBy"];
  /** The place is still there: the widget, the alert or the variation. Every kind always is. */
  isThere(place: LookPlace): boolean;
  /** "Goal bar", "Goal: Nether fund", "Cheer alert, 1,000 or more". Its kind where it has gone. */
  nameOf(place: LookPlace): string;
  /**
   * S-O36: what an assistant suggested, once the streamer said yes to exactly this. `revision`: of the look the place has, null
   * where it has none. As the next version the theme names it from now on, and the streamer's own draft is left alone; as a
   * draft it takes that draft's place, which the streamer was asked about.
   */
  takeSuggested(home: LookHome, revision: number | null, content: LookContent, by: LookAuthor, as: "version" | "draft"): Promise<LookResult>;
  /** The streamer's Undo of the above, while it is still the version used: version `before` again, or none of its own where that is null. */
  undoSuggested(id: string, hash: string, before: number | null): Promise<{ readonly ok: true } | LookRefusal>;
  dropDraft(id: string, revision: number): Promise<LookResult>;
  accept(id: string, revision: number, hash: string): Promise<LookResult>;
  tryAgain(id: string): Promise<LookResult>;
  /** What a page is told of a look for alerts, where it may be drawn now: null for one that has gone, waits to be looked at, was too slow or doesn't pass the checks. */
  alertFrame(id: string): LookFrame | null;
  /** The look the theme in use, or the one named, has for an alert, or for one of its variations; null for the built-in card. */
  alertLook(alert: string, variation: number | null, theme?: string): { readonly look: string | null; readonly from: AlertLookFrom | "built-in" };
  /** The theme in use. */
  theme(): LookListState["theme"];
  /** The look it has for every alert. */
  everyAlert(): string | null;
  /** Something a look's summary goes by has changed elsewhere (what alerts have). */
  retell(): void;
  /** The state as the pages are sent it: each widget's look by its address, where it may be drawn. `theme`: as they are in another than the one in use. */
  withLooks(state: PlayerState, theme?: string): PlayerState;
  /** How the looks are doing, from every overlay page connected. */
  heard(pages: readonly LookPage[]): void;
  /** These were drawing alerts when their whole overlay page fell silent. */
  froze(looks: readonly Pick<LookReport, "look" | "hash">[]): void;
  /** The Studio's preview found that it never finishes drawing, as this alert where it is one's. That version can't be used. */
  neverDrawn(hash: string, as: AnyAlertKey | null): void;
  /** Why this version can't be put to use, from what the preview found; null where nothing is known against it. */
  undrawable(hash: string): string | null;
  /** How long one change took to draw, ms, in the Studio's preview. A long time is told of, and keeps nothing from being used. */
  measured(hash: string, ms: number): void;
  /** The looks for alerts nobody has looked at yet, and what came of it (not-shown.ts). */
  toSee: Pick<NotShown, "next" | "heard">;
  /** The sizes there are to look at them in. */
  sizes(): readonly AlertSize[];
  /** What `measured` was last told of this version. */
  drawMs(hash: string): number | undefined;
  /** For the frame's own address: what it draws, and its files. Null for anything that isn't a version kept, or doesn't pass the checks. */
  document(id: string, hash: string): LookDocument | null;
  asset(id: string, hash: string, file: string): string | null;
  assetUses(): AssetUseOf[];
  health(): HealthStatus;
  start(): () => void;
}

const GONE = "That HTML isn't there any more. It may have been put back to the built-in one in another window.";
const THEME_GONE = "That theme isn't there any more. It may have been deleted in another window.";
const STALE = "This HTML has changed since you opened it. Look at it as it is now, then try again.";
const PROBLEMS = "It can't go on stream until what is wrong with it is put right.";
const NOT_LOOKED_AT = "ShowSteward couldn't look at your HTML just now. Try it again in a minute.";
const HELD = "This HTML came from a file or a backup. Look at it first, then use it.";

/** How many measurements are kept. */
const MEASURED_KEPT = 500;

export function createWidgetLooks(deps: WidgetLooksDeps): WidgetLooks {
  const { settings, overlay, library } = deps;
  const log = deps.logger.child("widget-looks");
  const now = (): number => deps.clock.now().getTime();
  const all = (): readonly SavedLook[] => settings.get(widgetLooksArea).looks;
  const find = (id: string): SavedLook | undefined => all().find((l) => l.id === id);
  const listeners = new Set<(state: LookListState) => void>();
  /** "Try it again now", by look: another number is another try to the page. */
  const turns = new Map<string, number>();
  /** Looks a page couldn't draw, by look id, from what the pages last said. */
  let undrawn = new Map<string, Extract<LookFault, { kind: "undrawn" }>>();
  /** Which version of each that was, and which try of the streamer's: "hash turn". */
  let undrawnAs = new Map<string, string>();
  let started = false;
  /** By hash, which is all that is in a look: how long the Studio's preview took over one change. */
  const drawTimes = new Map<string, number>();
  /** The same: which kind of alert it never finished drawing there; null for a widget's look, or where that isn't known. */
  const endless = new Map<string, AnyAlertKey | null>();
  const keep = <T>(map: Map<string, T>, hash: string, value: T): void => {
    map.delete(hash);
    map.set(hash, value);
    for (const old of [...map.keys()].slice(0, -MEASURED_KEPT)) map.delete(old);
  };

  /** Why a version can't be put to use, from how the preview drew it. */
  function undrawable(hash: string): string | null {
    const kind = endless.get(hash);
    return kind === undefined
      ? null
      : `It never finishes drawing${kind === null ? "" : ` a ${alertNoun(kind)}`}, so it can't be used. Look for columns or boxes inside each other in its CSS.`;
  }
  /** Never refused for being slow, or for want of a measurement: what protects the stream then is the page itself (O-34). */
  function unusable(look: SavedLook | undefined, hash: string): LookRefusal | null {
    const why = undrawable(hash);
    return why === null ? null : refuse("problems", why, look);
  }

  const sizes = (): readonly AlertSize[] => deps.alerts?.sizes?.() ?? [];
  const notShown = createNotShown({
    settings,
    looks: toLookAt,
    isKept: (hash) => all().some((l) => currentVersion(l).hash === hash),
    sizes: () => [...new Set(sizes().map(({ kind, variation }) => `${kind} ${variation}`))],
    schedule: deps.schedule ?? systemSchedule,
    changed: () => deps.toSeeChanged?.(),
    logger: log,
  });
  /** The theme in use first: a viewer may see one of those next. */
  function toLookAt(): LookToSee[] {
    const { theme } = settings.get(overlayThemeArea);
    const mine = all().filter((l) => (l.type === "alert" || l.type === "sound-alert") && isSaved(l) && !l.held && !stopped(l) && passes(l));
    return [...mine.filter((l) => l.home.theme === theme), ...mine.filter((l) => l.home.theme !== theme)].map((l) => ({
      id: l.id,
      hash: currentVersion(l).hash,
      type: l.type,
    }));
  }

  const passes = (look: SavedLook): boolean => checkLook(look.type, currentVersion(look)).ok;
  const stopped = (look: SavedLook) => (look.stopped?.hash === currentVersion(look).hash ? look.stopped : null);

  // ---------------------------------------------------------------- themes and places

  const themeBy = (id: string): OwnTheme | undefined => settings.get(ownThemesArea).themes.find((t) => t.id === id);
  /** Every widget, once each: it keeps its id in every layout and old view it is in. */
  function widgetBy(id: string, type: string): PlayerWidget | undefined {
    for (const { widgets } of [...everyLayout(overlay.saved()), ...(overlay.saved().oldViews?.views ?? [])]) {
      const widget = widgets.find((w) => w.id === id && w.type === type);
      if (widget) return widget;
    }
    return undefined;
  }
  const oneName = (place: LookPlace): string | null => {
    if (place.kind === "type") return lookKindName(place.type);
    if (place.kind === "alert") return deps.alerts?.nameOf(place.alert, place.variation) ?? null;
    const widget = widgetBy(place.widget, place.type);
    return widget ? widgetLabel(widget) : null;
  };
  const nameOf = (place: LookPlace): string => (oneName(place) ?? (place.kind === "alert" ? "An alert" : lookKindName(place.type))).slice(0, 200);
  const isThere = (place: LookPlace): boolean => oneName(place) !== null;
  /** "The HTML for the goal bar in Creeper Cosy", to begin a sentence. */
  function htmlOf({ home: { theme, place } }: SavedLook): string {
    const kind = place.kind === "type" ? (place.type === "alert" ? "alerts" : `the ${lookKindName(place.type).toLowerCase()}`) : nameOf(place);
    return `The HTML for ${kind} in ${themeBy(theme)?.name ?? "a theme"}`;
  }
  const isSaved = (look: SavedLook): boolean => {
    const theme = themeBy(look.home.theme);
    return theme !== undefined && isNamed(look, theme);
  };
  /** Neither saved nor waiting to be: as if it had never been started. One whose theme has gone is out of sight too. */
  const isIdle = (look: SavedLook): boolean => themeBy(look.home.theme) === undefined || (look.draft === null && !isSaved(look));
  const at = (home: LookHome): SavedLook | undefined => {
    const look = lookAt(all(), home);
    return look && !isIdle(look) ? look : undefined;
  };

  /** What a place has without any of its own. HTML nobody here has looked at isn't passed on from one place to another. */
  function under({ theme: id, place }: LookHome): Pick<LookOpened, "builtIn" | "builtInFrom"> | null {
    const theme = themeBy(id);
    if (!theme) return null;
    const type = lookPlaceType(place);
    const above: [LookPlace, "alert" | "kind"][] = place.kind === "type" ? [] : [[{ kind: "type", type }, "kind"]];
    if (place.kind === "alert" && place.variation !== null) above.unshift([{ ...place, variation: null }, "alert"]);
    for (const [from, builtInFrom] of above) {
      const look = namedLook(theme, from, all());
      if (look && !look.held && passes(look)) return { builtIn: contentFor(type, currentVersion(look)), builtInFrom };
    }
    return { builtIn: contentFor(type, themesOwn(theme, type)), builtInFrom: "built-in" };
  }
  /** What the theme it is a copy of draws it with. An alert is on the card of the alert set the theme brings. */
  const themesOwn = (theme: OwnTheme, type: LookType): LookContent => builtInLook(type, type === "alert" ? theme.alertSet : theme.look);

  // ---------------------------------------------------------------- what windows see

  function faultOf(look: SavedLook): LookFault | null {
    const slow = stopped(look);
    if (slow?.why) {
      const page = slow.why === "froze";
      return {
        kind: "stuck",
        since: slow.at,
        page,
        text: page
          ? `${htmlOf(look)} made the whole overlay stand still, so it is switched off and the built-in one is used. If the overlay in OBS still doesn't move, refresh its browser source.`
          : `${htmlOf(look)} stopped answering while it was being drawn, so it is switched off and the built-in one is showing.`,
      };
    }
    if (slow) {
      return {
        kind: "slow",
        since: slow.at,
        fps: slow.fps,
        smooth: slow.smooth,
        counts: slow.counts,
        likely: checkLook(look.type, currentVersion(look)).problems.find((p) => p.speed) ?? null,
        text: `${htmlOf(look)} was slowing your stream, so the built-in one is showing.`,
      };
    }
    return undrawn.get(look.id) ?? null;
  }

  // ---------------------------------------------------------------- which look a widget has

  /** The theme in use, where it is one of their own: a built-in one has no HTML of its own, and neither has one that has gone. */
  const ownNow = (theme = settings.get(overlayThemeArea).theme): OwnTheme | undefined => themeBy(theme);
  function themeNow(): LookListState["theme"] {
    const { theme: id } = settings.get(overlayThemeArea);
    const own = themeBy(id);
    return { id, name: own?.name ?? OVERLAY_THEMES.find((t) => t.id === id)?.name ?? id, own: own !== undefined };
  }
  /** The look a widget has in this theme, its own or its kind's; undefined for the built-in one. */
  function lookOf(widget: Pick<PlayerWidget, "id" | "type">, theme: OwnTheme | undefined): SavedLook | undefined {
    const type = lookTypeOf(widget.type);
    if (!theme || !type) return undefined;
    return namedLook(theme, { kind: "widget", type, widget: widget.id }, all()) ?? namedLook(theme, { kind: "type", type }, all());
  }
  function alertLook(alert: string, variation: number | null, themeId?: string): ReturnType<WidgetLooks["alertLook"]> {
    const theme = ownNow(themeId);
    const steps: [LookPlace, AlertLookFrom][] = [
      [{ kind: "alert", alert, variation: null }, "alert"],
      [{ kind: "type", type: "alert" }, "theme"],
    ];
    if (variation !== null) steps.unshift([{ kind: "alert", alert, variation }, "variation"]);
    for (const [place, from] of theme ? steps : []) {
      const look = namedLook(theme!, place, all());
      if (look) return { look: look.id, from };
    }
    return { look: null, from: "built-in" };
  }

  const usesWhere = (has: (widget: PlayerWidget) => boolean): LookSummary["usedBy"] =>
    everyLayout(overlay.saved())
      .flatMap((l) => l.widgets.filter(has).map((w) => ({ layout: l.id, layoutName: l.name, widget: w.id })))
      .slice(0, 1000);
  /** The stages that show this kind: a sound's small alert, a name tag, a replay. */
  const shows = (type: StageLookType) => (widget: Pick<PlayerWidget, "type" | "props">) => widget.type === "animation-stage" && ON_STAGES[type].on(widget);
  /** The look this theme has for it; undefined for the built-in one. */
  const stageLookOf = (theme: OwnTheme | undefined, type: StageLookType): SavedLook | undefined => theme && namedLook(theme, { kind: "type", type }, all());
  function usedBy(id: string): LookSummary["usedBy"] {
    const theme = ownNow();
    if (!theme) return [];
    const staged = STAGE_LOOK_TYPES.find((type) => stageLookOf(theme, type)?.id === id);
    return usesWhere(staged ? shows(staged) : (w) => lookOf(w, theme)?.id === id);
  }

  function summary(look: SavedLook): LookSummary {
    const version = currentVersion(look);
    const hides = [...notShown.of(version.hash)];
    return {
      id: look.id,
      home: look.home,
      type: look.type,
      name: nameOf(look.home.place),
      themeName: themeBy(look.home.theme)?.name ?? "",
      named: isSaved(look),
      revision: look.revision,
      version: version.number,
      hash: version.hash,
      at: version.at,
      by: version.by,
      draftAt: look.draft?.at ?? null,
      held: look.held,
      passes: passes(look),
      usedBy: usedBy(look.id),
      ...(look.type === "alert" ? { alerts: deps.alerts?.usedBy(look.id) ?? null } : {}),
      ...(hides.length > 0 ? { hides } : {}),
      fault: faultOf(look),
    };
  }
  const inUse = (look: SavedLook): boolean => usedBy(look.id).length > 0 || (look.type === "alert" && (deps.alerts?.usedBy(look.id) ?? null) !== null);
  const state = (): LookListState => ({
    looks: all()
      .filter((l) => !isIdle(l))
      .map(summary),
    theme: themeNow(),
  });

  function detail(look: SavedLook): LookDetail {
    return {
      ...summary(look),
      current: currentVersion(look),
      draft: look.draft,
      check: checkLookHere(look.type, look.draft ?? currentVersion(look), library, !look.draft),
      versions: [...look.versions].reverse().map(({ number, hash, by, from, at }) => ({ number, hash, by, from, at })),
    };
  }

  /** The theme names this look for the place, or none. */
  const naming = ({ theme, place }: LookHome, look: string | null) =>
    areaChange(ownThemesArea, (saved) => ({
      ...saved,
      themes: saved.themes.map((t) => (t.id === theme ? withThemeHtml(t, withLookAt(t, place, look)) : t)),
    }));

  const refuse = (why: LookRefusal["why"], reason: string, look?: SavedLook, problems: LookRefusal["problems"] = []): LookRefusal => ({
    ok: false,
    why,
    reason,
    problems,
    look: look ? detail(look) : null,
  });

  // ---------------------------------------------------------------- changes

  /**
   * One change to one look, asked and saved in one step, so nothing can come between: `change` gets the look as it is now,
   * already known to be the one the change was made from, and answers with the look changed or why not.
   */
  async function change(id: string, revision: number, how: (look: SavedLook) => SavedLook | LookRefusal): Promise<LookResult> {
    const look = find(id);
    if (!look) return refuse("gone", GONE);
    if (look.revision !== revision) return refuse("stale", STALE, look);
    const next = how(look);
    if ("ok" in next) return next;
    const changed = { ...next, revision: look.revision + 1 };
    // Typing changes the draft alone, which is saved alone.
    if ((Object.keys(changed) as (keyof SavedLook)[]).every((key) => key === "draft" || key === "revision" || changed[key] === look[key]))
      await settings.setPart(widgetLooksArea, id, { revision: changed.revision, draft: changed.draft } satisfies LookDraftPart);
    else await put(changed);
    return { ok: true, look: detail(find(id) ?? changed) };
  }
  /** With this look in place of the one with its id, or as the newest. */
  const withLook =
    (look: SavedLook) =>
    (saved: { looks: SavedLook[] }): { looks: SavedLook[] } => ({
      looks: saved.looks.some((l) => l.id === look.id) ? saved.looks.map((l) => (l.id === look.id ? look : l)) : [look, ...saved.looks],
    });
  const put = (look: SavedLook): Promise<void> => settings.update(widgetLooksArea, withLook(look));

  /** Where a draft was started from, in words. */
  function fromWords(from: LookFrom, type: LookType): string {
    if (from.kind === "version") return `From version ${from.number}`;
    if (from.kind === "theme") return `From ${themeBy(from.theme)?.name ?? "another theme"}`;
    if (from.kind === "empty") return type === "alert" ? "Just the words" : "From almost empty";
    return type === "alert" ? "From a built-in card" : "From the built-in HTML";
  }

  /** A place that can have HTML, or why not. */
  function noPlace({ theme, place }: LookHome): LookRefusal | null {
    if (!themeBy(theme)) return refuse("gone", THEME_GONE);
    if (isThere(place)) return null;
    return refuse("gone", `That ${place.kind === "alert" ? "alert" : "widget"} isn't there any more. It may have been deleted in another window.`);
  }

  /** A look for a place that has none, not kept yet. Its first version is what the place has now, so that is there to go back to. */
  function begun(home: LookHome): SavedLook | LookRefusal {
    const no = noPlace(home);
    if (no) return no;
    const idle = lookAt(all(), home);
    if (!idle && all().length >= LOOK_LIMITS.looks) return refuse("full", FULL);
    const { builtIn, builtInFrom } = under(home)!;
    const from = builtInFrom === "built-in" ? "The built-in HTML" : builtInFrom === "alert" ? "The same as its alert" : "The same as the others";
    // One there that counts for nothing gives up its id, and so its place.
    return newLook(idle?.id ?? freeLookId(all(), deps.newId), home, [versionOf(lookPlaceType(home.place), builtIn, { number: 1, by: YOU, from, at: now() })]);
  }

  const drafted = (look: SavedLook, content: LookContent, by: LookAuthor, from: string | null): SavedLook => ({
    ...look,
    // The same as what is saved: there is nothing to keep.
    draft:
      lookHash(look.type, content) === currentVersion(look).hash
        ? null
        : { ...contentFor(look.type, content), by, at: now(), basedOn: look.draft?.basedOn ?? currentVersion(look).number, from },
  });

  async function beginWith(home: LookHome, content: LookContent, by: LookAuthor, from: string | null): Promise<LookResult> {
    const look = begun(home);
    if ("ok" in look) return look;
    const made = drafted(look, content, by, from);
    await put(made);
    log.info("widget HTML started", { id: made.id, theme: home.theme, type: made.type });
    return { ok: true, look: detail(find(made.id) ?? made) };
  }

  // ---------------------------------------------------------------- to the page

  function frameFor(look: SavedLook): LookFrame | null {
    if (look.held || stopped(look) || !passes(look)) return null;
    const { hash, at, ownWay, html } = currentVersion(look);
    // An alert's effects and sounds are the page's to play: it is told them here, as it is never told what is in the HTML.
    const tags = look.type === "alert" ? standInTags(html) : "";
    const hides = [...notShown.of(hash)];
    return {
      ...{ look: look.id, hash, at, turn: turns.get(look.id) ?? 0 },
      ...(ownWay ? { ownWay } : {}),
      ...(tags === "" ? {} : { tags }),
      ...(hides.length > 0 ? { hides } : {}),
    };
  }
  function drawn(widget: PlayerStateWidget, theme: OwnTheme): PlayerStateWidget {
    const look = lookOf(widget, theme);
    const lookFrame = look && frameFor(look);
    return lookFrame ? { ...widget, lookFrame } : widget;
  }
  const drawnAll = (widgets: PlayerStateWidget[], theme: OwnTheme | undefined): PlayerStateWidget[] =>
    theme && widgets.some((w) => lookOf(w, theme) !== undefined) ? widgets.map((w) => drawn(w, theme)) : widgets;

  /** What a page would be told, in short: only a change of this sends every page its state again. */
  const sent = (): string =>
    JSON.stringify(
      all()
        .filter(isSaved)
        .map((l) => [l.id, currentVersion(l).hash, l.held, stopped(l) !== null, turns.get(l.id) ?? 0, notShown.of(currentVersion(l).hash)]),
    );

  let lastSaid = "";
  const tell = (): void => {
    const next = state();
    const said = JSON.stringify(next);
    if (said === lastSaid) return;
    lastSaid = said;
    for (const listener of [...listeners]) listener(next);
  };

  // ---------------------------------------------------------------- from the pages

  const undrawnWords = (look: SavedLook, report: Pick<LookReport, "why" | "file">): string => {
    const why =
      report.why === "file"
        ? `Its file ${report.file ?? ""} is missing or can't be read.`.replace("  ", " ")
        : report.why === "time"
          ? "It took too long to draw."
          : report.why === "beside"
            ? "The HTML of another widget stopped answering, and stopped this one with it."
            : report.why === "gone"
              ? "It left its own page."
              : "Something in it went wrong.";
    return `${htmlOf(look)} couldn't be drawn, so the built-in one is showing. ${why}`;
  };

  const stopAll = (
    stop: ReadonlyMap<string, { hash: string; fps: number; smooth: number; counts: readonly number[]; why?: "stuck" | "froze" }>,
  ): Promise<unknown> =>
    settings.update(widgetLooksArea, (saved) => ({
      looks: saved.looks.map((look) => {
        const counted = stop.get(look.id);
        return counted ? { ...look, stopped: { ...counted, counts: [...counted.counts], at: now() } } : look;
      }),
    }));

  /** Off until it is changed or tried again. `why`: it can't be drawn at all, and not only slowly. */
  function stopFor(why: "stuck" | "froze", reports: readonly Pick<LookReport, "look" | "hash">[]): void {
    const stop = new Map<string, { hash: string; fps: number; smooth: number; counts: readonly number[]; why: "stuck" | "froze" }>();
    for (const { look: id, hash } of reports) {
      const look = find(id);
      if (!look || currentVersion(look).hash !== hash || stopped(look)) continue;
      stop.set(id, { hash, fps: 0, smooth: 0, counts: [], why });
      log.warn("A look never finished drawing, so the built-in one is used", { look: id, why });
    }
    if (stop.size === 0) return;
    void stopAll(stop).catch((err: unknown) => log.error("could not keep a look off", { error: err instanceof Error ? err.message : String(err) }));
  }

  function heard(pages: readonly LookPage[]): void {
    const hung: Pick<LookReport, "look" | "hash">[] = [];
    const failing = new Map<string, Extract<LookFault, { kind: "undrawn" }>>();
    const failingAs = new Map<string, string>();
    const slow: { look: SavedLook; report: Pick<LookReport, "hash" | "fps" | "smooth" | "counts"> }[] = [];
    for (const page of pages) {
      if (!page.lastStatus) continue;
      const at = Date.parse(page.lastStatus.at);
      for (const report of [...(page.lastStatus.looks ?? []), ...(page.lastStatus.alertLooks?.looks ?? [])]) {
        const look = find(report.look);
        // What it says of a version changed since, or before "Try it again now", is no longer so.
        if (!look || currentVersion(look).hash !== report.hash || report.turn !== (turns.get(look.id) ?? 0)) continue;
        // On stream only: a tab of the streamer's own browser may have its own reasons.
        if (page.obs && "unseen" in report && report.unseen) notShown.seenOnStream(report.hash, report.unseen);
        const as = `${report.hash} ${report.turn}`;
        // The page is trying it again: until it has drawn it, it is still what couldn't be drawn.
        const before = undrawn.get(look.id);
        if (report.state === "loading" && before && undrawnAs.get(look.id) === as && !failing.has(look.id)) {
          failing.set(look.id, before);
          failingAs.set(look.id, as);
        }
        if (report.state === "undrawn") {
          failingAs.set(look.id, as);
          failing.set(look.id, {
            kind: "undrawn",
            since: undrawn.get(look.id)?.since ?? at,
            tries: report.tries ?? 0,
            nextAt: report.next === undefined ? null : at + report.next,
            text: undrawnWords(look, report),
          });
        }
        if (report.state === "stuck" && page.obs) hung.push(report);
        // Only OBS can say that a look slows the stream: the streamer's own browser tab may be slow for its own reasons.
        if (report.state === "slow" && page.obs && !stopped(look) && !slow.some((s) => s.look === look)) slow.push({ look, report });
      }
    }
    undrawn = failing;
    undrawnAs = failingAs;
    stopFor("stuck", hung);
    if (slow.length > 0) {
      for (const { look, report } of slow)
        log.warn("A widget's look was too slow, so the built-in one shows", { look: look.id, fps: report.fps, smooth: report.smooth });
      void stopAll(
        new Map(
          slow.map(({ look, report }) => [look.id, { hash: report.hash, fps: report.fps ?? 0, smooth: report.smooth ?? 0, counts: report.counts ?? [] }]),
        ),
      ).catch((err: unknown) => log.error("could not keep a slow look off", { error: err instanceof Error ? err.message : String(err) }));
    }
    tell();
  }

  const contentOf = (id: string, hash: string): { look: SavedLook; content: LookContent } | null => {
    const look = find(id);
    if (!look) return null;
    const content = look.versions.find((v) => v.hash === hash) ?? (look.draft && lookHash(look.type, look.draft) === hash ? look.draft : null);
    return content && checkLook(look.type, content).ok ? { look, content } : null;
  };

  return {
    state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    get(id) {
      const look = find(id);
      return look ? detail(look) : null;
    },

    version(id, number) {
      const look = find(id);
      const version = look?.versions.find((v) => v.number === number);
      return look && version ? { version, check: checkLookHere(look.type, version, library, true) } : null;
    },

    check: (type, content, saved) => checkLookHere(type, content, library, saved),

    open(home) {
      const has = under(home);
      if (!has) return null;
      const look = at(home);
      return { look: look ? detail(look) : null, ...has, check: checkLookHere(lookPlaceType(home.place), has.builtIn, library, true) };
    },

    async startAt(home, content, from) {
      const there = at(home);
      if (there) return { ok: true, made: false, look: detail(there) };
      const result = await beginWith(home, content, YOU, from ? fromWords(from, lookPlaceType(home.place)) : null);
      return result.ok ? { ...result, made: true } : result;
    },

    source(home, from) {
      const type = lookPlaceType(home.place);
      let content: LookContent;
      if (from.kind === "built-in") {
        const theme = themeBy(home.theme);
        if (!theme) return refuse("gone", THEME_GONE);
        content = from.set ? builtInLook(type, from.set) : themesOwn(theme, type);
      } else if (from.kind === "empty") content = emptyLook(type);
      else {
        const theme = themeBy(from.theme);
        if (!theme) return refuse("gone", THEME_GONE);
        const look = namedLook(theme, { kind: "type", type }, all());
        if (!look) return refuse("gone", `${theme.name} has no HTML of its own for ${whatFor(type)}.`);
        if (look.held) return refuse("held", `${theme.name}'s came from a file or a backup. Look at it there first.`);
        content = currentVersion(look);
      }
      const plain = contentFor(type, content);
      return { ok: true, content: plain, check: checkLookHere(type, plain, library, true) };
    },

    saveDraft: (id, revision, content, from) =>
      change(id, revision, (look) => {
        if (look.held) return refuse("held", HELD, look);
        return drafted(look, content, YOU, from ? fromWords(from, look.type) : (look.draft?.from ?? null));
      }),

    async draftAt(home, content, by, from) {
      const there = at(home);
      if (!there) return beginWith(home, content, by, from);
      return change(there.id, there.revision, (look) => (look.held ? refuse("held", HELD, look) : drafted({ ...look, draft: null }, content, by, from)));
    },

    at(home) {
      const look = at(home);
      return look ? detail(look) : null;
    },
    under,
    named(home) {
      const theme = themeBy(home.theme);
      const name = oneName(home.place);
      return theme && name !== null ? { name: name.slice(0, 200), themeName: theme.name } : null;
    },
    wouldHave({ theme: id, place }) {
      const theme = ownNow();
      if (theme?.id !== id || place.kind === "alert") return [];
      if (isStageLookType(place.type)) return usesWhere(shows(place.type));
      return usesWhere((w) =>
        place.kind === "widget" ? w.id === place.widget && w.type === place.type : w.type === place.type && lookOf(w, theme)?.home.place.kind !== "widget",
      );
    },
    isThere,
    nameOf,

    async takeSuggested(home, revision, content, by, as) {
      const no = noPlace(home);
      if (no) return no;
      const there = at(home);
      if ((there?.revision ?? null) !== revision) return refuse("stale", STALE, there);
      if (there?.held) return refuse("held", HELD, there);
      const type = lookPlaceType(home.place);
      const { ok, problems } = checkLookHere(type, content, library);
      if (!ok) return refuse("problems", PROBLEMS, there, problems);
      const look = there ?? begun(home);
      if ("ok" in look) return look;
      if (as === "draft") {
        const made = { ...drafted({ ...look, draft: null }, content, by, null), revision: there ? look.revision + 1 : 1 };
        await put(made);
        return { ok: true, look: detail(find(made.id) ?? made) };
      }
      const hash = lookHash(type, content);
      const slow = unusable(there, hash);
      if (slow) return slow;
      // The same as is used already, put there some other way: there is nothing to make a version of.
      const made = hash === currentVersion(look).hash ? look : withNextVersion(look, content, { by, from: null, at: now() });
      // Not a change to go stale over in the theme: its own Save changes only the places it names.
      await setTogether(settings, [areaChange(widgetLooksArea, withLook(made)), naming(home, made.id)]);
      log.info("a suggestion was put to use", { id: made.id, theme: home.theme, type });
      return { ok: true, look: detail(find(made.id) ?? made) };
    },

    async undoSuggested(id, hash, before) {
      const look = find(id);
      if (!look || !isSaved(look)) return refuse("gone", GONE);
      if (currentVersion(look).hash !== hash) return refuse("stale", "It has changed since, so it stays as it is.", look);
      if (before !== null) {
        const version = look.versions.find((v) => v.number === before);
        if (!version) return refuse("gone", "That version isn't kept any more.", look);
        const { ok, problems } = checkLookHere(look.type, version, library, true);
        if (!ok) return refuse("problems", `Version ${before} can't be put back until what is wrong with it is put right.`, look, problems);
        await put(withNextVersion(look, version, { by: YOU, from: `From version ${before}`, at: now() }));
        return { ok: true };
      }
      // It had none of its own. A draft the streamer has of it stays, as something started and not saved.
      const older = look.versions.slice(0, -1);
      const kept: SavedLook | null = look.draft && older.length > 0 ? { ...look, versions: older, revision: look.revision + 1 } : null;
      await setTogether(settings, [
        areaChange(widgetLooksArea, ({ looks }) => ({ looks: looks.flatMap((l) => (l.id !== id ? [l] : kept ? [kept] : [])) })),
        naming(look.home, null),
      ]);
      return { ok: true };
    },

    dropDraft: (id, revision) => change(id, revision, (look) => ({ ...look, draft: null })),

    accept: (id, revision, hash) =>
      change(id, revision, (look) => {
        if (currentVersion(look).hash !== hash) return refuse("stale", STALE, look);
        const { ok, problems } = checkLookHere(look.type, currentVersion(look), library);
        if (!ok) return refuse("problems", PROBLEMS, look, problems);
        return unusable(look, hash) ?? { ...look, held: false };
      }),

    async tryAgain(id) {
      const asked = find(id);
      if (!asked) return refuse("gone", GONE);
      const { hash } = currentVersion(asked);
      const before = notShown.of(hash);
      // What it shows nothing for keeps the built-in card until it has been looked at, and longer where that is still so.
      const looking = before.length > 0 && stopped(asked) === null && !undrawn.has(id);
      const hides = looking ? await notShown.again(hash) : [];
      const look = find(id);
      if (!look) return refuse("gone", GONE);
      if (hides === "late") return refuse("busy", NOT_LOOKED_AT, look);
      if (hides === "undrawn") return refuse("problems", `${htmlOf(look)} couldn't be drawn. Its Checks tab says why.`, look);
      const still = looking ? { hides: [...hides] } : {};
      if (looking && stillHides(before, hides)) return { ok: true, look: detail(look), ...still };
      turns.set(id, (turns.get(id) ?? 0) + 1);
      undrawn.delete(id);
      if (look.stopped) await settings.update(widgetLooksArea, (s) => ({ ...s, looks: s.looks.map((l) => (l.id === id ? { ...l, stopped: null } : l)) }));
      else {
        overlay.republish();
        tell();
      }
      return { ok: true, look: detail(find(id) ?? look), ...still };
    },

    alertFrame(id) {
      const look = find(id);
      return look?.type === "alert" ? frameFor(look) : null;
    },
    alertLook,
    theme: themeNow,
    everyAlert() {
      const theme = ownNow();
      return (theme && namedLook(theme, { kind: "type", type: "alert" }, all())?.id) ?? null;
    },
    retell: tell,

    withLooks(given, themeId) {
      const theme = ownNow(themeId);
      const staged = STAGE_LOOK_TYPES.flatMap((type) => {
        const look = stageLookOf(theme, type);
        const frame = look && frameFor(look);
        return frame ? [{ type, frame }] : [];
      });
      const state =
        staged.length === 0
          ? given
          : withLive(given, "animation-stage", (w) => {
              const here = staged.filter(({ type }) => shows(type)(w));
              return here.length === 0 ? null : Object.fromEntries(here.map(({ type, frame }) => [ON_STAGES[type].as, frame]));
            });
      const widgets = drawnAll(state.layout.widgets, theme);
      const views = Object.entries(state.oldViews ?? {}).map(([name, view]) => [name, view, drawnAll(view.widgets, theme)] as const);
      if (widgets === state.layout.widgets && views.every(([, view, list]) => list === view.widgets)) return state;
      return {
        ...state,
        layout: { ...state.layout, widgets },
        ...(state.oldViews ? { oldViews: Object.fromEntries(views.map(([name, view, list]) => [name, { ...view, widgets: list }])) } : {}),
      };
    },

    heard,
    froze: (looks) => stopFor("froze", looks),

    measured: (hash, ms) => keep(drawTimes, hash, ms),
    toSee: notShown,
    sizes,
    // Which alert it was is worth more than that it was one.
    neverDrawn: (hash, as) => keep(endless, hash, as ?? endless.get(hash) ?? null),
    undrawable,
    drawMs: (hash) => drawTimes.get(hash),

    document(id, hash) {
      const found = contentOf(id, hash);
      if (!found) return null;
      return lookDocument(found.look.type, found.content);
    },

    asset: (id, hash, file) => contentOf(id, hash)?.content.files.find((f) => f.name === file)?.asset ?? null,

    assetUses: () =>
      all().flatMap((look) => {
        // An older version's too: it may be put back.
        const assets = new Set([...look.versions, ...(look.draft ? [look.draft] : [])].flatMap((v) => v.files.map((f) => f.asset)));
        const name = `${themeBy(look.home.theme)?.name ?? "A theme"}: ${nameOf(look.home.place)}`;
        return [...assets].map((asset) => ({ asset, where: "look" as const, id: look.id, name }));
      }),

    health() {
      const using = all().filter(inUse);
      const failing = using.flatMap((l) => {
        const fault = faultOf(l);
        return fault ? [{ look: l, fault }] : [];
      });
      const first = failing[0];
      if (first) {
        const more = failing.length > 1 ? ` That of ${failing.length - 1} more ${failing.length === 2 ? "isn't" : "aren't"} showing either.` : "";
        return { state: "degraded", reason: `${first.fault.text}${more}` };
      }
      const held = using.filter((l) => l.held)[0];
      if (held)
        return { state: "degraded", reason: `${htmlOf(held)} came from a file or a backup and waits for you to look at it. The built-in one is showing.` };
      const broken = using.filter((l) => !passes(l))[0];
      if (broken) return { state: "degraded", reason: `${htmlOf(broken)} doesn't pass the checks, so the built-in one is showing.` };
      if (using.length === 0) return { state: "ok", reason: "Every widget and alert uses its built-in HTML" };
      return { state: "ok", reason: `HTML of your own is in use in ${using.length} ${using.length === 1 ? "place" : "places"}` };
    },

    start() {
      if (started) return () => undefined;
      started = true;
      let before = sent();
      lastSaid = JSON.stringify(state());
      const stops = [
        settings.subscribe(widgetLooksArea, () => {
          const next = sent();
          if (next !== before) {
            before = next;
            overlay.republish();
          }
          tell();
        }),
        settings.subscribe(looksNotShownArea, () => {
          const next = sent();
          if (next !== before) {
            before = next;
            overlay.republish();
          }
          tell();
        }),
        // Which widgets have each look, and what it is called. The Core sends the pages their state again for these itself.
        settings.subscribe(overlayLayoutArea, tell),
        settings.subscribe(overlayThemeArea, tell),
        settings.subscribe(ownThemesArea, () => {
          before = sent();
          tell();
        }),
      ];
      return () => {
        started = false;
        for (const stop of stops) stop();
      };
    },
  };
}
