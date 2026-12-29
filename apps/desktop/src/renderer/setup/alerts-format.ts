/** W-09's toast after pressing play: it is on, or why it did not show. */
import type { ObsSourceCheck, ObsWindowState } from "@showsteward/protocol";

/** `open`: the overlay's page was open somewhere to get it. If not, nothing was sent. */
export function playedWords(
  alert: string,
  open: boolean,
  obs: Pick<ObsWindowState, "status" | "currentScene"> | null,
  check: Pick<ObsSourceCheck, "connected" | "overlay" | "inScenes"> | null,
): { kind: "done" | "warning"; title: string; text: string } {
  const connected = obs?.status === "connected";
  if (open) {
    const scene = connected ? obs.currentScene : null;
    const there = !scene || !check?.connected || check.overlay === null || check.inScenes.some((s) => s.sceneUuid === scene.uuid);
    return {
      kind: "done",
      title: `Playing the ${alert} alert in OBS`,
      text: there ? "It is a test: nothing is sent to Twitch." : `"${scene.name}" does not have ShowSteward Overlay, so switch to a scene that does to see it.`,
    };
  }
  if (!connected)
    return { kind: "warning", title: "Nothing played: OBS is not connected", text: "Open OBS, or go back to the OBS step, then press play again." };
  if (check?.overlay?.status === "missing")
    return {
      kind: "warning",
      title: "Nothing played: ShowSteward Overlay is not in OBS yet",
      text: "Go back to the OBS step to add it, then press play again.",
    };
  return {
    kind: "warning",
    title: "Nothing played: the overlay is not open in OBS",
    text: "Check that the ShowSteward Overlay source is in a scene and switched on, then press play again.",
  };
}
