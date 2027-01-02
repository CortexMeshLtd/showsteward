/**
 * Decisions 72 and 76: a widget's own HTML and CSS (S-O31 to S-O38, S-O75 to S-O79, O-34): the looks kept, their one checker,
 * what a theme's Save makes of them, what the overlay page is told, the closed frames' files, looks in files (S-O38, S-O51
 * to S-O55), and what AI assistants suggest (S-O36, S-O37).
 */
import { resolveOverlayTheme, widgetLabel, type AlertLookAlert, type LookFrame, type PlayerState } from "@showsteward/protocol";
import { createAlertLooks, createAlertLooksHandlers } from "../../alert-looks/index.js";
import type { AlertCatalogue, Alerts } from "../../alerts/index.js";
import type { LookPlaceInfo } from "../../assistants/index.js";
import type { RuleStore } from "../../engine/index.js";
import {
  createLookPreview,
  createArrivingLooks,
  createLookSuggestions,
  createLookSuggestionsHandlers,
  createLookSilence,
  createThemeHtml,
  createWidgetLooks,
  createWidgetLooksHandlers,
  lookTypeOf,
  type AnsweredSuggestion,
  type LookPage,
  type LookPreviewDeps,
} from "../../widget-looks/index.js";
import { assetsArea, BUILT_IN_ASSETS, type createAssetStore } from "../../assets/index.js";
import { everyLayout, overlayThemeArea, ownThemesArea, type createOverlay } from "../../overlay/index.js";
import type { LookSource } from "../../overlay-server/index.js";
import { systemSchedule } from "../../ports/index.js";
import { soundsArea } from "../../sounds/index.js";
import { partTopic } from "../state-topics.js";
import type { Shared } from "./shared.js";

export interface WidgetLooksNeeds {
  rules: RuleStore;
  /** Made further down: only asked once the Core runs. */
  alerts: () => Alerts;
  /** Where alerts look up animations: which have a card a look can take the place of. */
  alertCatalogue: AlertCatalogue;
  overlayLayout: ReturnType<typeof createOverlay>;
  assets: ReturnType<typeof createAssetStore>;
  /** The overlay pages connected now. */
  pages: () => readonly LookPage[];
  /** The Studio's preview of looks, while it is open. */
  previews: () => readonly LookPage[];
  /** A state as the overlay is sent it: the theme and the live values filled in, without looks. */
  live: (state: PlayerState) => PlayerState;
  /** The now-playing card's settings, for the track made up in the preview. */
  card: LookPreviewDeps["card"];
  /** To the preview's own page. */
  publishPreview: LookPreviewDeps["publish"];
  /** What the streamer's channel is called, to warn of it in a look they share (S-O51). */
  channelNames: () => readonly string[];
  /** The streamer answered an assistant's suggestion. */
  answered: (done: AnsweredSuggestion) => void;
}

/** Every single widget and alert that can have HTML of its own, by name (for the assistants). One with a video, or without a card, has nothing to draw. */
function placesIn(layouts: ReturnType<WidgetLooksNeeds["overlayLayout"]["saved"]>["layouts"], alerts: readonly AlertLookAlert[]): LookPlaceInfo[] {
  const widgets = new Map<string, LookPlaceInfo>();
  for (const w of layouts.flatMap((l) => l.widgets)) {
    const type = lookTypeOf(w.type);
    if (type) widgets.set(w.id, { place: { kind: "widget", type, widget: w.id }, name: widgetLabel(w) });
  }
  return [
    ...widgets.values(),
    ...alerts.flatMap(({ id, name, hasCard, variations }): LookPlaceInfo[] => [
      ...(hasCard ? [{ place: { kind: "alert", alert: id, variation: null } as const, name }] : []),
      ...variations.flatMap((v) => (v.hasCard ? [{ place: { kind: "alert", alert: id, variation: v.number } as const, name: `${name}, ${v.words}` }] : [])),
    ]),
  ];
}

export function assembleWidgetLooks(
  { settings, clock, logger, diagnostics, steps, cleanups }: Shared,
  { rules, alerts, alertCatalogue, overlayLayout, assets, pages, previews, live, card, publishPreview, channelNames, answered }: WidgetLooksNeeds,
) {
  // Which look each alert has (S-O62 to S-O71). It and the looks know each other, so each is only asked of the other later.
  const alertLooks = createAlertLooks({
    settings,
    looks: () => looks,
    rules,
    catalogue: alertCatalogue,
    republish: () => overlayLayout.republish(),
    now: () => clock.now().getTime(),
    logger,
  });
  const looks = createWidgetLooks({
    settings,
    overlay: overlayLayout,
    library: (id) => {
      const own = settings.get(assetsArea).items.find((a) => a.id === id);
      if (own) return own;
      const builtIn = BUILT_IN_ASSETS.find((a) => a.id === id);
      return builtIn ? { format: builtIn.format, width: null, height: null } : null;
    },
    alerts: alertLooks.forLooks,
    toSeeChanged: () => preview.changed(),
    clock,
    logger,
  });
  const arriving = createArrivingLooks({ settings, looks, assets, clock, logger, channelNames });
  cleanups.push(() => arriving.stop());
  const themeHtml = createThemeHtml({ settings, looks, assets, clock, logger });
  const suggestions = createLookSuggestions({ settings, looks, alertsChanged: (listener) => rules.subscribe(listener), answered, clock, logger });
  // A look's pictures and fonts can't go from under it (S-A03 "Used in"), nor from under one that waits for an answer.
  assets.addUsageSource(() => [...looks.assetUses(), ...suggestions.assetUses()]);
  diagnostics.registerHealth("widget HTML", () => {
    const now = looks.health();
    const news = now.state === "ok" ? alertLooks.news() : null;
    return news === null ? now : { state: "degraded", reason: news };
  });
  /** A look there is, one an assistant suggests or one in a file being imported, by its id and the hash of the version: what a closed frame may ask for. */
  const shown = {
    document: (id: string, hash: string) => looks.document(id, hash) ?? suggestions.document(id, hash) ?? arriving.document(id, hash),
    asset: (id: string, hash: string, name: string) => looks.asset(id, hash, name) ?? suggestions.asset(id, hash, name),
  };
  const preview = createLookPreview({
    looks: { ...looks, ...shown },
    sampleCard: (...ask) => alerts().sampleCard(...ask),
    saved: () => overlayLayout.saved(),
    live,
    card,
    sound: () => settings.get(soundsArea).settings.alert,
    now: () => clock.now().getTime(),
    publish: publishPreview,
    schedule: systemSchedule,
    themeOf(id) {
      const theme = looks.get(id)?.home.theme;
      return theme === undefined ? null : resolveOverlayTheme({ ...settings.get(overlayThemeArea), theme }, settings.get(ownThemesArea).themes);
    },
  });
  const silence = createLookSilence({ pages, now: () => clock.now().getTime(), schedule: systemSchedule, froze: (reports) => looks.froze(reports) });
  cleanups.push(() => silence.stop());
  const source: LookSource = {
    document: (id, hash) => shown.document(id, hash) ?? preview.document(id, hash),
    async file(id, hash, name) {
      const asset = shown.asset(id, hash, name) ?? preview.asset(id, hash, name);
      // One being imported has its files with it, not in the media library.
      return asset === null ? arriving.file(id, hash, name) : assets.resolve(asset);
    },
  };
  return {
    withLooks: (state: PlayerState): PlayerState => alertLooks.withReady(looks.withLooks(state)),
    /** For the layout's drawing: the same in any theme, and one alert's own HTML there. */
    inTheme: {
      looks: (state: PlayerState, theme: string): PlayerState => looks.withLooks(state, theme),
      alert: (alert: string, theme: string): LookFrame | null => {
        const { look } = looks.alertLook(alert, null, theme);
        return look === null ? null : looks.alertFrame(look);
      },
    },
    /** For the action that plays an alert. */
    cardFor: (asked: Parameters<typeof alertLooks.cardFor>[0]) => alertLooks.cardFor(asked),
    /** The themes' own HTML, for the themes (decision 76). */
    themeLooks: { ...arriving, ...themeHtml },
    /** For the overlay server. */
    source,
    heard: () => {
      silence.heard();
      looks.heard(pages());
      alertLooks.heard(pages());
      preview.heard(previews());
    },
    /** Something the overlay shows has changed, so the preview may have too. */
    changed: () => preview.changed(),
    /** For the assistants' tools (assistants/widget-look-tools.ts): reading and suggesting, and nothing that changes any HTML. */
    forAssistants: {
      state: () => looks.state(),
      open: (...asked: Parameters<typeof looks.open>) => looks.open(...asked),
      named: (...asked: Parameters<typeof looks.named>) => looks.named(...asked),
      version: (id: string, number: number) => looks.version(id, number),
      check: (...asked: Parameters<typeof looks.check>) => looks.check(...asked),
      themes: () => settings.get(ownThemesArea).themes.map(({ id, name }) => ({ id, name })),
      places: () => placesIn(everyLayout(overlayLayout.saved()), alertLooks.state().alerts),
      suggest: (...asked: Parameters<typeof suggestions.suggest>) => suggestions.suggest(...asked),
      from: (assistant: string) => suggestions.from(assistant),
      forget: (assistant: string) => suggestions.forget(assistant),
    },
    /** The streamer's own Undo of a suggestion they put to use (assistants/tools.ts runUndo). No assistant reaches it. */
    undoSuggested: (...asked: Parameters<typeof looks.undoSuggested>) => looks.undoSuggested(...asked),
    handlers: {
      ...createWidgetLooksHandlers(looks, preview, arriving),
      ...createLookSuggestionsHandlers(suggestions),
      ...createAlertLooksHandlers(alertLooks),
    },
    topics: [
      partTopic("widgetLooks.state", looks),
      partTopic("widgetLooks.preview", preview),
      partTopic("lookSuggestions.state", suggestions),
      partTopic("alertLooks.state", alertLooks),
    ],
    start: () =>
      steps.start("Widgets' own looks", () => {
        cleanups.push(looks.start(), alertLooks.start(), suggestions.start());
        // The preview of a sound's small alert has its words and corner (S-58).
        cleanups.push(settings.subscribe(soundsArea, () => preview.changed()));
        // HTML from before this start, or that came with an update, may not have been looked at; nor an alert's new size.
        cleanups.push(rules.subscribe(() => preview.changed()));
        preview.changed();
      }),
  };
}
