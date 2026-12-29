/**
 * The rail's "Update ready" (D-01, X-09): a download icon with a dot, there only while an update
 * has downloaded. It opens X-09's panel (packages/ui rail-panel.tsx): Restart and update (after a check), "When I next quit" and
 * What's new; while live it says ShowSteward never restarts while you are live, with nothing to
 * press. Checking by hand and the update settings are in Studio, App, General (S-02).
 */
import { useEffect, type ReactElement } from "react";
import { Button, RailItem, RailPanel, useConfirm, useRailPanel, useToaster } from "@showsteward/ui";
import type { UpdateAction, UpdateSnapshot } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { updateLook } from "../status/format.js";

export function UpdateReady({ updates }: { updates: UpdateSnapshot | null }): ReactElement | null {
  const bridge = useBridge();
  const toaster = useToaster();
  const [confirm, confirmDialog] = useConfirm();
  const panel = useRailPanel("update-ready");
  const ready = updates?.state.kind === "ready" ? updates.state.version : null;

  const { open, close } = panel;
  useEffect(() => {
    if (!ready && open) close("moved");
  }, [ready, open, close]);

  if (!ready || !updates) return <>{confirmDialog}</>;
  const look = updateLook(updates);

  const run = async (kind: UpdateAction): Promise<void> => {
    if (kind === "install") {
      const sure = await confirm({
        title: `Restart ShowSteward to install version ${ready}?`,
        body: "ShowSteward closes, installs the update and opens again. Overlays, alerts and music stop for a few seconds.",
        confirmLabel: "Restart and update",
        icon: "refresh",
      });
      if (!sure) return;
    }
    close("done");
    bridge.updates.run(kind).catch(() => {
      toaster.show({ kind: "problem", title: "The updater did not answer", text: "Close this window and open ShowSteward again." });
    });
  };

  return (
    <>
      <RailItem label="Update ready" icon="download" pip panel={panel} />
      <RailPanel
        panel={panel}
        title={look.title}
        icon={updates.live ? "shield" : "sparkle"}
        width={360}
        className="update-pop"
        footer={
          <>
            <Button
              label="What's new"
              icon="external"
              variant="ghost"
              size="sm"
              onClick={() => void bridge.appPages.openLink("whatsNew").catch(() => toaster.show({ kind: "problem", title: "Could not open the page" }))}
            />
            <span className="spacer" />
            {look.secondary && <Button label={look.secondary.label} variant="ghost" size="sm" onClick={() => void run(look.secondary!.kind)} />}
            {look.action && <Button label={look.action.label} icon="refresh" variant="primary" size="sm" onClick={() => void run(look.action!.kind)} />}
          </>
        }
      >
        <p className="muted small update-pop-text">{look.text}</p>
      </RailPanel>
      {confirmDialog}
    </>
  );
}
