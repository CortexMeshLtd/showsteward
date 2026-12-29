/**
 * Opening one of the Studio's pages from another window, and "Edit" beside the animation a channel reward or a rule plays: the
 * streamer's own opens on its page (S-O87, S-O88). One that comes with ShowSteward is copied first, with the sound that comes
 * with it when that is the one that plays, and what played it plays the copy from then on.
 */
import { useRef } from "react";
import { useToaster } from "@showsteward/ui";
import type { ShowStewardBridge } from "../../bridge/api.js";
import { animationRoute, animationRouteById } from "../animations/animation-routes.js";
import { copyAnimation } from "../animations/copy-animation.js";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import type { AnimationOption } from "./alerts-format.js";

export interface EditAnimationRequest {
  option: Pick<AnimationOption, "id" | "builtIn">;
  /** "reward" or "step", for the toast: "This reward now plays your copy". */
  what: string;
  /** The sound it plays with the animation is the one that comes with it, at this volume (0 to 1); null otherwise. */
  ownSoundVolume: number | null;
  /** Switches the reward or rule to the copy. One that has to be saved first throws when it was not. */
  use: (copyId: string) => void | Promise<void>;
  /** Reads the catalogue again, so the copy is in it. */
  refresh: () => Promise<void>;
}

/** Already in the Studio window: a route change here. From the dashboard: the Studio window, brought forward, at that route. */
export async function openInStudio(bridge: ShowStewardBridge, route: string): Promise<void> {
  if (location.pathname.endsWith("/studio.html")) location.hash = route;
  else await bridge.windows.open("studio", route);
}

/** Returns the button's action. A second press while a copy is being made does nothing. */
export function useEditAnimation(): (request: EditAnimationRequest) => Promise<void> {
  const bridge = useBridge();
  const toaster = useToaster();
  const busy = useRef(false);
  return async ({ option, what, ownSoundVolume, use: playInstead, refresh }) => {
    if (!option.builtIn) {
      await openInStudio(bridge, animationRouteById(option.id));
      return;
    }
    if (busy.current) return;
    busy.current = true;
    try {
      const copy = await copyAnimation(bridge, { ...option, updatedAt: null }, { volume: ownSoundVolume });
      await refresh();
      try {
        await playInstead(copy.id);
      } catch (err) {
        toaster.show({
          kind: "problem",
          title: `This ${what} still plays the old animation`,
          text: `Your copy, "${copy.name}", is in your animations. ${failureText(err, "save")}`,
        });
        return;
      }
      toaster.show({ kind: "done", title: `Made your own copy, "${copy.name}"`, text: `This ${what} now plays it.` });
      await openInStudio(bridge, animationRoute(copy));
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not copied", text: err instanceof Error && !("code" in err) ? err.message : failureText(err, "save") });
    } finally {
      busy.current = false;
    }
  };
}
