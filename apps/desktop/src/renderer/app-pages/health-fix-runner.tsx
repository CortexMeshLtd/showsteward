/**
 * S-23's Fix actions, shared with the dashboard's status pop-over (D-04): connect to OBS again,
 * sign in to Twitch again, put the overlay right in the scene on air, try a donation service again, open
 * the page that puts a service right, or bring up the Plex card on the dashboard (X-04), each with
 * the same messages wherever the Fix button is. Restarting OBS asks first, and so does the overlay with a source for each
 * layout (decision 61: X-20's own question, never the shared source added without asking), in `dialog`, which each of them
 * draws. Which check gets one is healthFix (app-pages-format.ts).
 */
import { useRef, useState, type ReactElement, type ReactNode } from "react";
import { useConfirm, useToaster } from "@showsteward/ui";
import { DONATION_PROVIDER_WORDS, type OverlayLayoutsState } from "@showsteward/protocol";
import { useBridge } from "../bridge.js";
import { PLEX_CARD_ROUTE } from "../connections/provider-cards-format.js";
import { useConnection } from "../connections/use-connection.js";
import { useLayouts } from "../overlays/overlay-frame.js";
import { LayoutProblemDialog } from "../states/layout-overlay.js";
import { goneWords, overlayFix, type LayoutProblem } from "../states/layout-overlay-format.js";
import { ADD_OVERLAY_FAILED, addOverlayOutcome } from "../status/obs-format.js";
import { isActivationLink } from "../status/twitch-format.js";
import { errorText } from "./app-pages-data.js";
import type { HealthFix } from "./app-pages-format.js";

const RESTART_OBS = {
  title: "Restart OBS?",
  body: "ShowSteward asks OBS to close, then opens it again. Your scenes and settings stay as they are. It won't do this while you are live, or while OBS is streaming or recording.",
  confirmLabel: "Restart OBS",
  cancelLabel: "Not now",
};
const FAILED: Partial<Record<HealthFix["kind"], string>> = { "add-overlay": ADD_OVERLAY_FAILED, "obs-restart": "OBS was not restarted" };

export interface HealthFixRunner {
  /** The check being fixed now, if any (its button shows busy). */
  fixing: string | null;
  run: (name: string, what: HealthFix) => Promise<void>;
  /** The question a fix asks first. */
  dialog: ReactNode;
}

export function useHealthFixRunner(): HealthFixRunner {
  const bridge = useBridge();
  const toaster = useToaster();
  const [fixing, setFixing] = useState<string | null>(null);
  const retrying = useRef<number | null>(null);

  const [confirm, confirmDialog] = useConfirm();
  const [layoutAsk, setLayoutAsk] = useState<{ problem: LayoutProblem; state: OverlayLayoutsState } | null>(null);

  /** With a source for each layout, X-20's question for what is wrong. False before the swap, when the shared source is added. */
  const askForLayout = async (): Promise<boolean> => {
    const state = await bridge.request("overlayLayouts.get", {});
    if (!state.perLayout) return false;
    const problem = overlayFix(state);
    if (problem) setLayoutAsk({ problem, state });
    else toaster.show({ kind: "info", title: "Nothing to put right", text: goneWords(state) });
    return true;
  };

  const run = async (name: string, what: HealthFix): Promise<void> => {
    if (what.kind === "obs-restart" && !(await confirm(RESTART_OBS))) return;
    setFixing(name);
    try {
      if (what.kind === "obs-retry") {
        await bridge.request("obs.retry", {});
        // Pressed twice, it is still said once.
        if (retrying.current !== null) toaster.dismiss(retrying.current);
        retrying.current = toaster.show({ kind: "info", title: "Connecting to OBS again", text: "The check updates when it has tried." });
      } else if (what.kind === "add-overlay") {
        if (await askForLayout()) return;
        // The same request and messages as the OBS panel; the check updates from OBS's events.
        const result = await bridge.request("obs.ensureSources", { scenes: [{ sceneUuid: what.scene.uuid }] });
        const outcome = addOverlayOutcome(result, what.scene.name);
        if (outcome.ok) toaster.show({ kind: "done", title: outcome.title });
        else toaster.show({ kind: "problem", title: ADD_OVERLAY_FAILED, text: outcome.problem });
      } else if (what.kind === "obs-restart") {
        const { ok, message } = await bridge.request("obs.restart", {});
        if (ok) toaster.show({ kind: "done", title: "OBS is opening again", text: "The check updates when the overlay has loaded." });
        else toaster.show({ kind: "problem", title: "OBS was not restarted", text: message ?? "" });
      } else if (what.kind === "donation-retry") {
        await bridge.request("donations.retry", { provider: what.provider });
        toaster.show({ kind: "info", title: `Trying ${DONATION_PROVIDER_WORDS[what.provider]} again`, text: "It updates when it has an answer." });
      } else if (what.kind === "open-studio") {
        await bridge.windows.open("studio", what.route);
      } else if (what.kind === "plex-card") {
        await bridge.windows.open("dashboard", PLEX_CARD_ROUTE);
      } else {
        const signIn = await bridge.request("twitch.signIn", { slot: what.slot });
        // Twitch's page opens in the browser, as it does from the dashboard; only its activation link.
        if (isActivationLink(signIn.verificationUri)) window.open(signIn.verificationUri, "_blank", "noopener");
        toaster.show({ kind: "info", title: "Finish signing in in your browser", text: `Twitch asks for the code ${signIn.userCode}.` });
      }
    } catch (err) {
      toaster.show({ kind: "problem", title: FAILED[what.kind] ?? "That did not fix it", text: errorText(err) });
    } finally {
      setFixing(null);
    }
  };

  const dialog = (
    <>
      {confirmDialog}
      {layoutAsk && <LayoutAsk {...layoutAsk} onClose={() => setLayoutAsk(null)} />}
    </>
  );
  return { fixing, run, dialog };
}

/** X-20's dialog, following the layouts while it is open: `state` is what they were when it was asked for. */
function LayoutAsk({ problem, state, onClose }: { problem: LayoutProblem; state: OverlayLayoutsState; onClose: () => void }): ReactElement {
  const layouts = useLayouts(useConnection());
  return <LayoutProblemDialog problem={problem} state={layouts.state ?? state} settle={layouts.settle} onClose={onClose} />;
}
