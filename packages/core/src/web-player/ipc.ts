/** The web player's methods (S-M10, S-M17), and the ones the window process and its sound use. */
import type { AppMethodHandlers } from "@showsteward/protocol";
import type { SoundReceiver } from "./sound-link.js";
import type { WebPlayer } from "./web-player.js";

type WebPlayerMethod =
  "webPlayer.get" | "webPlayer.setOn" | "webPlayer.addSite" | "webPlayer.removeSite" | "webPlayer.report" | "webPlayer.linkOffer" | "webPlayer.receiver";

export function createWebPlayerHandlers(player: WebPlayer): Pick<AppMethodHandlers, WebPlayerMethod> {
  const receivers = new Map<string, SoundReceiver>();
  return {
    "webPlayer.get": () => player.state(),
    "webPlayer.setOn": ({ on }) => player.setOn(on),
    "webPlayer.addSite": (site) => player.addSite(site),
    "webPlayer.removeSite": async ({ id }) => {
      await player.removeSite(id);
      return null;
    },
    "webPlayer.report": (report) => {
      player.report(report);
      return null;
    },
    "webPlayer.linkOffer": ({ id, key, sdp }) => {
      player.sound.offer(id, key, sdp);
      return null;
    },
    // The offer it answers is on `webPlayer.links`.
    "webPlayer.receiver": (said) => {
      const known = receivers.get(said.id);
      if (said.do === "say") known?.say(said.message);
      else {
        known?.leave();
        receivers.delete(said.id);
        if (said.do === "join")
          receivers.set(
            said.id,
            player.sound.join(said.output, () => undefined, said.id),
          );
      }
      return null;
    },
  };
}
