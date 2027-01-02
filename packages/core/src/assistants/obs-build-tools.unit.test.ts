/** While the streamer is live, every one of the assistants' Build in OBS tools asks first, and a widget they took out comes back. The rest is in the scenarios. */
import { ASSISTANT_TOOLS, OBS_LIVE_WHY, type PlayerWidget } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { liveWhy } from "./obs-build-tools.js";
import { runTool, runUndo, type CallCore } from "./tools.js";

describe("the overlay's widgets", () => {
  it("one an assistant took out comes back as it was when that is undone", async () => {
    const text: PlayerWidget = { id: "w-text", type: "text-label", x: 10, y: 10, width: 400, height: 80, layer: 0, visible: true, props: { text: "Mine" } };
    let widgets = [text];
    const answers: Record<string, (p: { id?: string; widget?: PlayerWidget | null }) => unknown> = {
      "overlayLayouts.get": () => ({ layouts: [{ id: "main", name: "Main" }], defaultLayout: "main", scenes: [] }),
      "gameLayouts.get": () => ({ groups: [], games: [] }),
      "overlayWidgets.list": () => ({ widgets }),
      "overlayLayout.remove": () => void (widgets = []),
      "overlayLayouts.putWidget": (p) => void (widgets = p.widget ? [p.widget] : []),
    };
    const call = ((method: string, params: object) => Promise.resolve(answers[method]!(params))) as CallCore;
    const removed = await runTool("remove_overlay_widget", { layout: "Main", widget: "w-text" }, { call });
    expect(widgets).toEqual([]);
    await runUndo(removed.undo!, call);
    expect(widgets).toEqual([text]);
  });
});

describe("building in OBS", () => {
  it("while live, every Build in OBS tool that changes OBS asks first, and none asks when not live", () => {
    const asks = ASSISTANT_TOOLS.filter((t) => liveWhy(t, true) !== null).map((t) => t.name);
    expect(asks).toEqual(ASSISTANT_TOOLS.filter((t) => t.group === "obs" && !t.readOnly).map((t) => t.name));
    expect(asks).toEqual(expect.arrayContaining(["build_in_obs", "arrange_in_obs", "choose_obs_device", "set_obs_transition", "remove_made_in_obs"]));
    expect(
      liveWhy(
        ASSISTANT_TOOLS.find((t) => t.name === "build_in_obs")!,
        true,
      ),
    ).toBe(OBS_LIVE_WHY);
    expect(ASSISTANT_TOOLS.filter((t) => liveWhy(t, false) !== null)).toEqual([]);
  });
});
