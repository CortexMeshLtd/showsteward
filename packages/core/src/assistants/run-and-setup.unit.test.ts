/**
 * Undo on a stream control or a settings change an assistant made: when the streamer has changed it since, the refusal
 * names the thing (not the button that changed it) and reads as a sentence, and nothing is put back.
 */
import type { RemoteActionCallInput, RemoteState } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { runTool, runUndo, ToolFailure, type CallCore } from "./tools.js";

const LOST = "so undoing this would lose that change.";
const noCall = (() => Promise.reject(new ToolFailure("not needed"))) as unknown as CallCore;

/** The stream controls over a state in memory, which `press` changes as the real ones would. */
function controls(state: Record<string, unknown>, press: (call: RemoteActionCallInput) => void) {
  const ran: RemoteActionCallInput[] = [];
  return {
    ran,
    actions: {
      state: () => Promise.resolve(structuredClone(state) as unknown as RemoteState),
      choices: () => Promise.reject(new Error("not needed")),
      run: (call: RemoteActionCallInput) => {
        ran.push(call);
        press(call);
        return Promise.resolve({ ok: true as const, done: "done" });
      },
    },
  };
}

describe("an assistant's Undo of a stream control the streamer has used since", () => {
  it("names the scene, and the music's volume on the side it changed", async () => {
    const state = { obs: { scene: "Live", mics: [] }, music: { streamVolume: 40, listenVolume: 70 } };
    const { actions } = controls(state, ({ action, input }) => {
      if (action === "obs.scene") state.obs.scene = input!.target!;
      else if (action === "music.listen-volume") state.music.listenVolume = input!.value!;
      else state.music.streamVolume += 5;
    });
    const deps = { call: noCall, actions };
    const scene = await runTool("run_action", { action: "obs.scene", target: "Be right back" }, deps);
    const louder = await runTool("run_action", { action: "music.volume-up" }, deps);
    const listen = await runTool("run_action", { action: "music.listen-volume", value: 20 }, deps);
    state.obs.scene = "Ending";
    state.music = { streamVolume: 10, listenVolume: 90 };
    await expect(runUndo(scene.undo!, noCall, actions)).rejects.toThrow(`The scene in OBS has changed since then, ${LOST}`);
    await expect(runUndo(louder.undo!, noCall, actions)).rejects.toThrow(`The music's stream volume has changed since then, ${LOST}`);
    await expect(runUndo(listen.undo!, noCall, actions)).rejects.toThrow(`The music's listen volume has changed since then, ${LOST}`);
  });
});

describe("an assistant's Undo of a settings part", () => {
  it("says a viewer's roles have changed", async () => {
    const person = { id: "42", login: "kettle_kat", name: "Kettle_Kat", note: "", roles: ["r1"] };
    const call = ((method: string, params: { role: string; has: boolean }) => {
      if (method === "regulars.list") return Promise.resolve({ people: [person] });
      if (method === "regulars.get") return Promise.resolve({ roles: [{ id: "r1", name: "Friend" }] });
      if (method !== "regulars.giveRole") return Promise.reject(new ToolFailure(`no ${method} here`));
      person.roles = params.has ? [params.role] : [];
      return Promise.resolve({ ok: true });
    }) as unknown as CallCore;
    const changed = await runTool("set_viewer", { user: "kettle_kat", roles: [{ role: "r1", has: false }] }, { call });
    person.roles = ["r1"];
    await expect(runUndo(changed.undo!, call)).rejects.toThrow(`Kettle_Kat's roles have changed since then, ${LOST}`);
  });
});
