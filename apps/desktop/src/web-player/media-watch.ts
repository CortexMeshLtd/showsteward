/** Tells session-holder.ts what every page of the window process plays. Nothing of a page is read but that. */
import { app, webContents, type WebContents } from "electron";
import { createSessionHolders, type SessionHolder } from "./session-holder.js";

export interface MediaWatch {
  holder(panel: WebContents): SessionHolder;
  stop(): void;
}

export function watchMedia(onChange: () => void): MediaWatch {
  const holders = createSessionHolders();
  const watched = new Set<WebContents>();
  let stopped = false;

  function watch(contents: WebContents): void {
    if (stopped || watched.has(contents)) return;
    watched.add(contents);
    const { id } = contents;
    const told = (run: () => void) => (): void => {
      if (stopped) return;
      run();
      onChange();
    };
    contents.on(
      "media-started-playing",
      told(() => holders.started(id, contents.isAudioMuted())),
    );
    contents.on(
      "media-paused",
      told(() => holders.stopped(id)),
    );
    contents.on("audio-state-changed", (event) => {
      if (event.audible) told(() => holders.heard(id))();
    });
    contents.on(
      "did-navigate",
      told(() => holders.left(id)),
    );
    contents.on(
      "render-process-gone",
      told(() => holders.left(id)),
    );
    contents.once("destroyed", () => {
      watched.delete(contents);
      told(() => holders.left(id))();
    });
  }
  const created = (_event: unknown, contents: WebContents): void => watch(contents);
  app.on("web-contents-created", created);
  webContents.getAllWebContents().forEach(watch);

  return {
    holder: (panel) => holders.holder(panel.id),
    stop() {
      stopped = true;
      app.off("web-contents-created", created);
    },
  };
}
