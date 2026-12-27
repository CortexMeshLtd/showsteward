/**
 * S-A05's "Match my theme" (and S-A10's colours): every colour in the animation that is one of the
 * theme's becomes that theme colour, so it changes when the overlay's theme does. One undo step;
 * the toast says what happened.
 */
import { spell, spelt } from "@showsteward/ui";
import type { EditorApi } from "../use-editor.js";
import { THEME_NAME } from "./colour-picker.js";
import { matchTheme, matchThemeCommand, themeCount } from "./text-model.js";

export function matchMyTheme(editor: Pick<EditorApi, "run" | "store" | "toaster">): void {
  const doc = editor.store.getState().doc;
  const { changed } = matchTheme(doc);
  if (changed === 0) {
    const { theme } = themeCount(doc);
    editor.toaster.show(
      theme > 0
        ? {
            kind: "info",
            title: `Already matched to the ${THEME_NAME} theme`,
            text: spelt`${theme === 1 ? spell("Its theme colour follows") : spelt`Its ${theme} theme colours follow`} your theme. Colours of your own stay as they are.`,
          }
        : {
            kind: "info",
            title: spelt`No colours from the ${THEME_NAME} theme here`,
            text: spell("Choose a theme colour for the text in More text options, or for each part in the timeline."),
          },
    );
    return;
  }
  if (editor.run(matchThemeCommand())) {
    editor.toaster.show({
      kind: "done",
      title: spelt`Colours matched to the ${THEME_NAME} theme`,
      text: `${changed === 1 ? spell("1 colour now follows") : spelt`${changed} colours now follow`} your theme, so ${changed === 1 ? "it changes" : "they change"} when it does.`,
    });
  }
}
