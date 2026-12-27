/**
 * Where the dashboard's empty panels send somebody (D-25): the wizard's page for it while setup is
 * unfinished, and the Studio's page once it is finished. app.tsx says which it is. The wizard is the dashboard's, so
 * from an extra window (D-61) it opens there.
 */
import { createContext, useCallback, useContext } from "react";
import { useBridge } from "../bridge.js";
import { setupHash, type SetupPage } from "./routes.js";

export const SetupUnfinished = createContext(false);
/** Whether the wizard opens in this window. */
export const WizardHere = createContext(true);

export function useSetupLink(): (page: SetupPage, studioRoute: string) => void {
  const bridge = useBridge();
  const unfinished = useContext(SetupUnfinished);
  const here = useContext(WizardHere);
  return useCallback(
    (page, studioRoute) => {
      if (unfinished && !here) void bridge.windows.open("dashboard", setupHash(page));
      else if (unfinished) location.hash = setupHash(page);
      else void bridge.windows.open("studio", studioRoute);
    },
    [bridge, unfinished, here],
  );
}
