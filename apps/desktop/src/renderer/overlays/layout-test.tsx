/**
 * "Test" on Overlay layouts (S-O02, decision 93): sends a sample to the overlay in OBS once it is confirmed. An alert goes
 * through alerts.test, the chat lines through overlayPreview.sendChat, the name tag through animations.test, and
 * "Counter +1" through counters.change on the first counter in the layout: a real change, with Undo.
 */
import { useCallback, type ReactElement } from "react";
import type { AlertRow, AlertSample, CounterView, OverlayLayoutsState, PlayerLayout } from "@showsteward/protocol";
import { Icon, MenuButton, useConfirm, useToaster, type MenuItem } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { testTarget } from "./layout-obs-format.js";
import { CHAT_BURST, counterTarget, NAME_TAG, SAMPLES, sendWords, sentToast, type Sample } from "./layout-test-format.js";
import { layoutName, showingNow } from "./layouts-format.js";
import { useOverlayLayout } from "./overlay-frame.js";

/** The streamer's alert a sample plays: one that is on, of the first kind they have. */
function rowFor(sample: Sample, alerts: readonly AlertRow[]): AlertRow | null {
  for (const type of sample.alert?.types ?? []) {
    const rows = alerts.filter((a) => a.type === type);
    const row = rows.find((a) => a.enabled) ?? rows[0];
    if (row) return row;
  }
  return null;
}

export function LayoutTest({
  connection,
  layout,
  inUse,
  counters,
  onCounter,
}: {
  connection: ConnectionState | null;
  /** The layout being edited: whose counter "Counter +1" changes. */
  layout: PlayerLayout | null;
  /** The layouts on stream: where a test goes. */
  inUse: OverlayLayoutsState | null;
  counters: readonly CounterView[] | null;
  /** A counter as it is after a change made here. */
  onCounter: (counter: CounterView) => void;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [confirm, confirmDialog] = useConfirm();
  const onAir = inUse && showingNow(inUse);
  const { layout: airLayout } = useOverlayLayout(connection, onAir);
  const counter = layout && counterTarget(layout, counters);

  const addOne = useCallback(
    async (id: string): Promise<void> => {
      const changed = await bridge.request("counters.change", { id, op: "add", amount: 1 });
      onCounter(changed);
      toaster.show({
        kind: "done",
        title: `${changed.name} is now ${changed.value.toLocaleString("en-GB")}`,
        text: "Look at the overlay in OBS.",
        action: {
          label: "Undo",
          run: () =>
            void bridge
              .request("counters.change", { id, op: "subtract", amount: 1 })
              .then(onCounter, (err: unknown) => toaster.show({ kind: "problem", title: "That was not undone", text: failureText(err, "change") })),
        },
      });
    },
    [bridge, toaster, onCounter],
  );

  const send = async (sample: Sample): Promise<void> => {
    try {
      const alert = sample.alert ? rowFor(sample, (await bridge.request("alerts.list", {})).alerts) : null;
      if (sample.alert && !alert) {
        toaster.show({ kind: "info", title: `There is no ${sample.label.toLowerCase()} alert to send`, text: "Add one in Alerts, then try again." });
        return;
      }
      const sent = await confirm({
        title: "Send this test to OBS?",
        body: sendWords(
          sample,
          counter,
          inUse && onAir !== null && airLayout ? { name: layoutName(inUse, onAir), layout: airLayout } : null,
          inUse && testTarget(inUse),
        ),
        confirmLabel: sample.id === "counter" ? "Add one" : "Send test",
        cancelLabel: "Not now",
        tone: "primary",
        icon: "obs",
      });
      if (!sent) return;
      if (alert) {
        const result = await bridge.request("alerts.test", { id: alert.id, sample: sample.alert?.sample as AlertSample });
        toaster.show(
          result.played.length > 0 ? sentToast(null) : { kind: "warning", title: "The test did not play", text: result.skipped[0]?.reason ?? result.message },
        );
      } else if (sample.id === "counter") {
        if (counter) await addOne(counter.id);
      } else if (sample.id === "burst") {
        const { pages } = await bridge.request("overlayPreview.sendChat", { lines: CHAT_BURST.map((l) => ({ ...l, badges: l.badges ?? [] })) });
        toaster.show(sentToast(pages));
      } else {
        const { builtInDocument } = await import("./preview-player.js");
        const { pages } = await bridge.request("animations.test", {
          document: builtInDocument(NAME_TAG.animation),
          lane: "effects",
          variables: { user: NAME_TAG.tag.name },
          tag: NAME_TAG.tag,
        });
        toaster.show(sentToast(pages));
      }
    } catch (err) {
      toaster.show({ kind: "problem", title: "The test was not sent", text: failureText(err, "change").replace("Nothing was changed", "Nothing was sent") });
    }
  };

  return (
    <>
      <MenuButton
        label="Send a test to OBS"
        heading="Send a test to OBS"
        align="left"
        trigger={
          <button type="button" className="btn sm" disabled={connection !== "connected" || !layout}>
            <Icon name="obs" size="sm" /> Test <Icon name="down" size="sm" />
          </button>
        }
        items={() =>
          SAMPLES.map((sample): MenuItem => ({
            label: sample.label,
            icon: sample.icon,
            divider: sample.id === "long",
            ...(sample.id === "counter" && !counter ? { later: "no counter in this layout" } : {}),
            onSelect: () => void send(sample),
          }))
        }
      />
      {confirmDialog}
    </>
  );
}
