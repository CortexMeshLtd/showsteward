/** Decisions 72 and 76: a widget's own HTML and CSS: the store, the one checker, what a theme's Save makes of it and what the overlay page is told. */
export { widgetLooksArea } from "./area.js";
export { createArrivingLooks, type ArrivingLooks, type ArrivingLooksDeps } from "./arriving.js";
export { builtInLook, emptyLook } from "./built-in.js";
export { checkLook, checkLookHere, lookHash } from "../look-files/index.js";
export { createLookSuggestionsHandlers, createWidgetLooksHandlers } from "./ipc.js";
export { createLookSilence } from "./silence.js";
export { createLookPreview, type LookPreview, type LookPreviewDeps } from "./preview.js";
export { createLookSuggestions, lookSuggestionsArea, type AnsweredSuggestion, type LookSuggestions, type SuggestedLook } from "./suggestions.js";
export { looksNotShownArea } from "./not-shown.js";
export { createThemeHtml, type ThemeHtmlDeps } from "./theme-html.js";
export { lookKindName, lookTypeOf, whatFor } from "./looks.js";
export { createWidgetLooks, type AlertsWithLooks, type LookPage, type WidgetLooks, type WidgetLooksDeps } from "./widget-looks.js";
