/** "Test in OBS": plays an animation once on the overlay as it is now, saved or not, and says what came of it. */
import { useState } from "react";
import type { AnimationDocument } from "@showsteward/protocol";
import { useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { forgetHeldTest, markHeldTest } from "./held-test.js";

export function useSendTest(): { readonly sending: boolean; readonly send: (document: AnimationDocument) => Promise<void> } {
  const bridge = useBridge();
  const toaster = useToaster();
  const [sending, setSending] = useState(false);
  const send = async (document: AnimationDocument): Promise<void> => {
    if (sending) return;
    setSending(true);
    try {
      const { pages, holds } = await bridge.request("animations.test", { document });
      if (holds && pages > 0) markHeldTest(document.id);
      else if (holds) forgetHeldTest(document.id);
      if (pages === 0)
        toaster.show({
          kind: "warning",
          title: "Nothing played: no overlay is open",
          text: "Give the scene on air a layout in Overlay layouts, or check its overlay source is switched on in OBS, then test it again.",
        });
      else if (holds) toaster.show({ kind: "done", title: "Look at OBS: it stays until you hide it", text: "It goes by itself after an hour." });
      else toaster.show({ kind: "done", title: "Look at OBS: it plays once in the scene on air" });
    } catch (err) {
      toaster.show({ kind: "problem", title: "The test was not sent", text: failureText(err, "change") });
    } finally {
      setSending(false);
    }
  };
  return { sending, send };
}
