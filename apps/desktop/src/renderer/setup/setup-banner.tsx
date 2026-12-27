/** D-25 "Setup isn't finished": on the dashboard until setup is finished or this is closed. */
import { useState, type ReactElement } from "react";
import type { SetupState } from "@showsteward/protocol";
import { Banner, Button, useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { errorWords } from "../connections/twitch-shared.js";
import { countedSteps, doneCount } from "./setup-facts.js";

export function SetupBanner({ setup }: { setup: SetupState }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [busy, setBusy] = useState(false);
  const close = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    try {
      await bridge.request("setup.setStatus", { status: "finished" });
    } catch (err) {
      setBusy(false);
      toaster.show({ kind: "problem", title: "That could not be saved", text: errorWords(err) });
    }
  };
  return (
    <section className="setup-banner" aria-label="Setup">
      <Banner
        tone="info"
        icon="sparkle"
        title="Setup isn't finished"
        text={`${doneCount(setup.steps)} of ${countedSteps(setup.leftOut).length} steps done. It takes about five minutes.`}
        actions={
          <>
            <Button label="Continue setup" size="sm" variant="primary" onClick={() => (location.hash = "#setup")} />
            <Button label="Close, and don't ask again" title="Close" icon="x" iconOnly size="sm" variant="ghost" onClick={() => void close()} />
          </>
        }
      />
    </section>
  );
}
