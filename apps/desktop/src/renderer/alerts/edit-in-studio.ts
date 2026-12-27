/**
 * "Edit in Animation Studio" under the animation an alert (S-10) or a command (S-13) plays.
 *
 * - The streamer's own animation opens in the Studio window at its editor (#animations/<id>); this
 *   window stays as it is.
 * - A built-in cannot be changed, so this does what the library's "Duplicate and edit" does: it
 *   makes the streamer's own copy (`animations.duplicate`), switches the alert or command to the
 *   copy, says so in one toast, and opens the copy in the editor. A built-in's sound is not one of
 *   its layers (it comes with it from the catalogue); when the alert or command plays the sound
 *   that comes with the animation, the copy gets that sound as a layer of its own, at the volume
 *   it played at, so nothing goes quiet and the sound can be changed in the Studio.
 *
 * The editors show the current animation: the dashboard reloads the catalogue whenever your own
 * animations change (the `animations.changed` topic) and when its window is focused again (app.tsx),
 * so a copy renamed in the Studio shows its new name.
 *
 * In the Studio window's own alert and command editors the editor opens in the same window, and its
 * Done comes back to the alert or command (studio-routes.ts editorReturnAfter); from the dashboard,
 * Done goes to the library.
 */
import { useRef } from "react";
import type { AnimationLane } from "@showsteward/protocol";
import { useToaster } from "@showsteward/ui";
import type { ShowStewardBridge } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { loadBuiltInDocument } from "./alert-preview.js";
import { withCatalogueSound, type AnimationOption } from "./alerts-format.js";

export interface EditInStudioRequest {
  /** The animation's id, and its catalogue entry (undefined when the catalogue does not have it). */
  id: string;
  option: AnimationOption | undefined;
  /** "alert" or "command", for the toast: "This alert now plays your copy". */
  what: string;
  /** The lane it plays in: the sound a copy is given counts as that lane's sounds. */
  lane: AnimationLane;
  /** The sound it plays with the animation is the one that comes with it, at this volume (0 to 1); null otherwise. */
  ownSoundVolume: number | null;
  /** Switches the alert or command to the copy. One that has to be saved first throws when it was not. */
  use: (copyId: string) => void | Promise<void>;
  /** Reads the catalogue again, so the copy is in it. */
  refresh: () => Promise<void>;
}

/**
 * Opens a Studio route (S-09 "Browse all animations" and "Queues", "Edit in Animation Studio").
 * Already in the Studio window: a route change here, so the editor knows where it was opened from.
 * From the dashboard: the Studio window, brought forward, at that route.
 */
export async function openInStudio(bridge: ShowStewardBridge, route: string): Promise<void> {
  if (location.pathname.endsWith("/studio.html")) location.hash = route;
  else await bridge.windows.open("studio", route);
}

/** Returns the button's action. A second press while a copy is being made does nothing. */
export function useEditInStudio(): (request: EditInStudioRequest) => Promise<void> {
  const bridge = useBridge();
  const toaster = useToaster();
  const busy = useRef(false);
  return async (request) => {
    const { id, option } = request;
    if (option && !option.builtIn) {
      await openInStudio(bridge, `#animations/${id}`);
      return;
    }
    if (busy.current) return;
    busy.current = true;
    try {
      const built = await loadBuiltInDocument(id);
      if (!built || !option) throw new Error("This animation is not in this copy of ShowSteward, so it cannot be copied.");
      const source = request.ownSoundVolume === null ? built : withCatalogueSound(built, option, request.lane, request.ownSoundVolume);
      const copy = await bridge.request("animations.duplicate", { id, source });
      await request.refresh();
      try {
        await request.use(copy.id);
      } catch (err) {
        toaster.show({
          kind: "problem",
          title: `This ${request.what} still plays the old animation`,
          text: `Your copy, "${copy.name}", is in your animations. ${failureText(err, "save")}`,
        });
        return;
      }
      toaster.show({ kind: "done", title: `Made your own copy, "${copy.name}"`, text: `This ${request.what} now plays it. It is open in Animation Studio.` });
      await openInStudio(bridge, `#animations/${copy.id}`);
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not copied", text: err instanceof Error && !("code" in err) ? err.message : failureText(err, "save") });
    } finally {
      busy.current = false;
    }
  };
}
