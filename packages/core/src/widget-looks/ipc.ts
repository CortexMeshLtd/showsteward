/** `widgetLooks.*` and `lookSuggestions.*` in the app contract (decisions 72 and 76). A change that can't be made is an answer, not an error. */
import type { AppMethodHandlers } from "@showsteward/protocol";
import { IpcMethodError } from "../ipc/index.js";
import type { LookPreview } from "./preview.js";
import type { ArrivingLooks } from "./arriving.js";
import type { LookSuggestions } from "./suggestions.js";
import type { WidgetLooks } from "./widget-looks.js";

type LooksMethod = Extract<keyof AppMethodHandlers, `widgetLooks.${string}`>;

export function createWidgetLooksHandlers(looks: WidgetLooks, preview: Pick<LookPreview, "show">, files: ArrivingLooks): Pick<AppMethodHandlers, LooksMethod> {
  const found = <T>(value: T | null): T => {
    if (value === null) throw new IpcMethodError("bad_request", "That isn't there any more. It may have been deleted in another window.");
    return value;
  };
  return {
    "widgetLooks.list": () => looks.state(),
    "widgetLooks.get": ({ id }) => found(looks.get(id)),
    "widgetLooks.open": (home) => found(looks.open(home)),
    "widgetLooks.start": ({ theme, place, content, from }) => looks.startAt({ theme, place }, content, from),
    "widgetLooks.source": ({ theme, place, from }) => looks.source({ theme, place }, from),
    "widgetLooks.check": ({ type, content }) => looks.check(type, content),
    "widgetLooks.saveDraft": ({ id, revision, content, from }) => looks.saveDraft(id, revision, content, from),
    "widgetLooks.dropDraft": ({ id, revision }) => looks.dropDraft(id, revision),
    "widgetLooks.version": ({ id, number }) => found(looks.version(id, number)),
    "widgetLooks.accept": ({ id, revision, hash }) => looks.accept(id, revision, hash),
    "widgetLooks.tryAgain": ({ id }) => looks.tryAgain(id),
    "widgetLooks.showPreview": (params) => {
      preview.show(params);
      return {};
    },
    "widgetLooks.inspectFile": ({ path }) => files.inspectFile(path),
    "widgetLooks.importFile": (input) => files.importFile(input),
    "widgetLooks.exportCheck": ({ id }) => files.exportCheck(id),
    "widgetLooks.export": ({ id, path, replace }) => files.exportFile(id, path, replace),
  };
}

/** The streamer's answers to what assistants suggest (S-O36). */
export function createLookSuggestionsHandlers(
  suggestions: LookSuggestions,
): Pick<AppMethodHandlers, Extract<keyof AppMethodHandlers, `lookSuggestions.${string}`>> {
  return {
    "lookSuggestions.list": () => suggestions.state(),
    "lookSuggestions.get": ({ id }) => ({ suggestion: suggestions.get(id) }),
    "lookSuggestions.use": ({ id, hash, revision }) => suggestions.use(id, hash, revision),
    "lookSuggestions.keep": ({ id, hash, revision, replaceDraft }) => suggestions.keep(id, hash, revision, replaceDraft === true),
    "lookSuggestions.turnDown": ({ id, hash }) => suggestions.turnDown(id, hash),
  };
}
