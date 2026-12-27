/** The web player's panel from the page's side (S-M17): what it has open, and keeping it over its place on the page. */
import { useCallback, useEffect, useState, type RefObject } from "react";
import type { WebPanelState } from "../../bridge/web-player-api.js";
import type { Box } from "../../web-player/guards.js";
import { useBridge } from "../bridge.js";
import { panelPlacement } from "./panel-place.js";

export function useWebPanel(): { panel: WebPanelState | null; open: (site: string) => Promise<void> } {
  const bridge = useBridge();
  const [panel, setPanel] = useState<WebPanelState | null>(null);
  useEffect(() => {
    let live = true;
    let heard = false;
    const stop = bridge.webPlayer.onChange((state) => {
      heard = true;
      setPanel(state);
    });
    bridge.webPlayer.state().then(
      (state) => live && !heard && setPanel(state),
      () => undefined,
    );
    return () => {
      live = false;
      stop();
    };
  }, [bridge]);
  const open = useCallback(async (site: string) => setPanel(await bridge.webPlayer.open(site)), [bridge]);
  return { panel, open };
}

/** What can be in front of the page: dialogs, drawers, menus, tooltips and messages. */
const IN_FRONT = "dialog[open], [popover]:popover-open, .drawer, .menu, .toast";

const boxOf = (el: Element): Box => {
  const { x, y, width, height } = el.getBoundingClientRect();
  return { x, y, width, height };
};

/**
 * Keeps the panel over `place` while `on`: it follows as the page scrolls, resizes, folds its sidebar
 * or has something in front of it. Looked at every frame, told only when it changes. When the page
 * goes, the panel comes off it and plays on. Returns whether it can be seen now.
 */
export function usePanelPlace(place: RefObject<HTMLElement | null>, on: boolean): boolean {
  const bridge = useBridge();
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!on) return;
    let frame = 0;
    let told = "";
    const look = (): void => {
      frame = requestAnimationFrame(look);
      const el = place.current;
      if (!el) return;
      const clips: Box[] = [{ x: 0, y: 0, width: window.innerWidth, height: window.innerHeight }];
      for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
        if (getComputedStyle(up).overflowY !== "visible") clips.push(boxOf(up));
      }
      const covers = [...document.querySelectorAll(IN_FRONT)]
        // A dialog greys the whole page behind it.
        .map((front) => (front instanceof HTMLDialogElement ? clips[0]! : boxOf(front)))
        .filter((b) => b.width > 0 && b.height > 0);
      const next = panelPlacement(boxOf(el), clips, covers);
      const text = JSON.stringify(next);
      if (text === told) return;
      told = text;
      setSeen(next !== null);
      // Nothing to be seen of it, but still this page's: it stays here, out of sight.
      bridge.webPlayer.place(next ?? { panel: boxOf(el), seen: { x: 0, y: 0, width: 0, height: 0 } });
    };
    look();
    return () => {
      cancelAnimationFrame(frame);
      setSeen(false);
      bridge.webPlayer.place(null);
    };
  }, [bridge, on, place]);
  return seen;
}
