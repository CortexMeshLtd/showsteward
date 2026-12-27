/**
 * The rail's "Update ready" (D-01, X-09): a download icon with a dot, there only while an update
 * has downloaded. It opens X-09's card: Restart and update (after a check), "When I next quit" and
 * What's new; while live it says ShowSteward never restarts while you are live, with nothing to
 * press. Checking by hand and the update settings are in Studio, App, General (S-02).
 */
import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import { Button, Icon, RailItem, useConfirm, useFloating, useToaster, type AnchorBox } from "@showsteward/ui";
import type { UpdateAction, UpdateSnapshot } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { usePopoverClose } from "../shell/popover-focus.js";
import { updateLook } from "../status/format.js";

export function UpdateReady({ updates }: { updates: UpdateSnapshot | null }): ReactElement | null {
  const bridge = useBridge();
  const toaster = useToaster();
  const [confirm, confirmDialog] = useConfirm();
  const [open, setOpen] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  const titleId = `update-ready-${useId()}`;
  const ready = updates?.state.kind === "ready" ? updates.state.version : null;

  useEffect(() => {
    if (!ready) setOpen(false);
  }, [ready]);
  const close = usePopoverClose({ open, inside: card, opener: railButton, onClose: () => setOpen(false) });
  // The shared placing (UX-004), beside the rail: in the window's top layer and inside the window.
  useFloating(open, besideRail, card, "left");
  useEffect(() => {
    if (open) card.current?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
  }, [open]);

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
      <RailItem label="Update ready" icon="download" pip onSelect={() => setOpen((o) => !o)} />
      {open && (
        <div
          ref={card}
          popover="manual"
          className="menu pop update-pop"
          role="dialog"
          aria-labelledby={titleId}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              close("escape");
            }
          }}
        >
          <div className="row top update-pop-body">
            <Icon name={updates.live ? "shield" : "sparkle"} size="lg" className="update-pop-icon" />
            <div className="grow col">
              <h2 id={titleId}>{look.title}</h2>
              <p className="muted small">{look.text}</p>
              <div className="row wrap">
                {look.action && <Button label={look.action.label} icon="refresh" variant="primary" size="sm" onClick={() => void run(look.action!.kind)} />}
                {look.secondary && <Button label={look.secondary.label} variant="ghost" size="sm" onClick={() => void run(look.secondary!.kind)} />}
                <span className="spacer" />
                <Button
                  label="What's new"
                  icon="external"
                  variant="ghost"
                  size="sm"
                  onClick={() => void bridge.appPages.openLink("whatsNew").catch(() => toaster.show({ kind: "problem", title: "Could not open the page" }))}
                />
                <Button label="Close" variant="ghost" size="sm" onClick={() => close("done")} />
              </div>
            </div>
          </div>
        </div>
      )}
      {confirmDialog}
    </>
  );
}

const railButton = (): HTMLElement | null => document.querySelector<HTMLElement>('#rail [aria-label="Update ready"]');

/**
 * What X-09's card is placed against: just right of the rail, level with Update ready. The box is
 * upside down on purpose (its top is the button's foot, its foot the button's top), so placed above
 * it the card's foot is level with the button's foot, and placed below it the card's top is level
 * with the button's top: beside the button either way.
 */
const besideRail = {
  current: {
    getBoundingClientRect: (): AnchorBox => {
      const button = railButton()?.getBoundingClientRect();
      const rail = document.getElementById("rail")?.getBoundingClientRect();
      if (!button) return { left: 0, right: 0, top: 0, bottom: 0 };
      const left = (rail?.right ?? button.right) + 8;
      // Not a DOMRect: that would put its top above its foot again.
      return { left, right: left, top: button.bottom, bottom: button.top };
    },
  },
};
