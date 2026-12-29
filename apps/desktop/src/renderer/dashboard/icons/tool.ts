/** What each icon's component gets from the window (main-icons.tsx), and what a panel that sleeps does when it goes back to sleep. */
import { useEffect } from "react";
import type { MusicRouting, MusicStateView } from "@showsteward/protocol";
import type { RailPanelControl } from "@showsteward/ui";
import { useBridge } from "../../bridge.js";
import type { PanelData } from "../panels.js";

export interface ToolProps {
  data: PanelData;
  /** What is playing and where it goes, which the window follows anyway for its warnings (D-18). */
  music: { state: MusicStateView | null; routing: MusicRouting | null };
  /** Live, or in a rehearsal: the running order and the giveaway are awake. */
  awake: boolean;
  /** The same panel is on the dashboard too, unfolded: it already says aloud what changes. */
  onBoard: boolean;
}

/** Opens a page of the Studio from a panel, which closes: the focus goes back to its icon for when the streamer comes back. */
export function useOpenStudio(panel: RailPanelControl): (route: string) => void {
  const bridge = useBridge();
  return (route) => {
    panel.close("done");
    void bridge.windows.open("studio", route);
  };
}

/** Closes the panel once what woke it up ends. */
export function useSleeps(panel: RailPanelControl, awake: boolean): void {
  const { open, close } = panel;
  useEffect(() => {
    if (open && !awake) close("done");
  }, [open, awake, close]);
}
