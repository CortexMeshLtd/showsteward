/** S-O02 "Demo in OBS" (decision 90): what the button's tip says, pure. */
import type { LayoutDemoState, LayoutDemoWait } from "@showsteward/protocol";

const WAITS: Readonly<Record<LayoutDemoWait, string>> = {
  live: "Not playing: you're streaming.",
  recording: "Not playing: OBS is recording.",
  panic: "Not playing: the panic button is on.",
  rehearsal: "Not playing: a rehearsal is running.",
  hidden: "Not playing: a rule has hidden the overlay.",
  "obs-closed": "Not playing: OBS isn't connected.",
  unknown: "Waiting for OBS to say whether you're streaming.",
  "no-scene": "It's playing, but no scene in OBS has this layout. Choose scenes for it to see it there.",
};
const WHAT = "Plays this layout in OBS with made-up alerts and chat, without sound, while you aren't streaming or recording.";

export function layoutDemoTip(demo: LayoutDemoState | null): string {
  if (!demo?.on) return `${WHAT} OBS goes to a scene that has it, and back when you leave.`;
  if (demo.why !== null) return `${WHAT} ${WAITS[demo.why]}`;
  if (demo.playing === null) return WHAT;
  const where = demo.scene === null ? "Playing now, but the scene OBS is on doesn't have this layout." : `Playing in OBS now, in "${demo.scene}".`;
  return `${where} Made-up alerts and chat, without sound. It stops when you leave this page, stream or record.`;
}
