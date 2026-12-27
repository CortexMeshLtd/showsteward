/**
 * The Studio's menu and the setup wizard's progress (decisions 53 and 85): setup leaves out the steps whose page isn't in
 * the menu. What says a page is in use is here, as it is in the other parts' settings.
 */
import { isDeepStrictEqual } from "node:util";
import type { FeatureId } from "@showsteward/protocol";
import { assistantsArea } from "../../assistants/index.js";
import { chatFiltersArea, familyFriendlyArea } from "../../chat-filters/index.js";
import { countersArea } from "../../counters/index.js";
import { discordArea } from "../../discord/index.js";
import { charitiesArea, donationLogArea } from "../../donations/index.js";
import { rulesArea } from "../../engine/index.js";
import { createFeatures, type FeatureUse } from "../../features/index.js";
import { giveawaysArea } from "../../giveaways/index.js";
import { homeAssistantArea } from "../../home-assistant/index.js";
import { hotkeysArea } from "../../hotkeys/index.js";
import { hueArea } from "../../hue/index.js";
import { mixerArea } from "../../mixer/index.js";
import { modViewArea } from "../../modview/index.js";
import { musicLibraryArea } from "../../music-library/index.js";
import { otherAppsArea } from "../../other-apps/index.js";
import { overlayLayoutArea } from "../../overlay/index.js";
import { panicArea } from "../../panic/index.js";
import { gamesArea } from "../../points/index.js";
import { raidWelcomeArea } from "../../raid-welcome/index.js";
import { readAloudArea } from "../../read-aloud/index.js";
import { recapSettingsArea } from "../../recaps/index.js";
import { ownRolesArea, regularsArea } from "../../regulars/index.js";
import { remoteArea } from "../../remote-api/index.js";
import { scheduleArea } from "../../schedule/index.js";
import { schedulerArea } from "../../scheduler/index.js";
import { quotesArea, viewerPointsArea } from "../../settings-import/index.js";
import type { AreaDefinition } from "../../settings/index.js";
import { createSetup } from "../../setup/index.js";
import { showsArea } from "../../shows/index.js";
import { soundsArea } from "../../sounds/index.js";
import { warningsArea } from "../../warnings/index.js";
import { webPlayerArea } from "../../web-player/index.js";
import { wheelsArea } from "../../wheels/index.js";
import { partTopic } from "../state-topics.js";
import type { Shared } from "./shared.js";

/** What the streamer sets on Viewer points, without anybody's balance. */
const ownPoints = ({ nobodyEarns, lines, currencies }: (typeof viewerPointsArea)["defaults"]): unknown => [
  nobodyEarns,
  lines,
  currencies.map((c) => ({ ...c, balances: [] })),
];

export function assembleFeatures({ deps, settings, logger, steps, cleanups }: Pick<Shared, "deps" | "settings" | "logger" | "steps" | "cleanups">) {
  const use = <T>(area: AreaDefinition<T>, used: (value: T) => boolean): FeatureUse => ({ areas: [area.name], used: () => used(settings.get(area)) });
  /** For a page that works without being set up: somebody has changed something on it. */
  const changed = <T>(area: AreaDefinition<T>): FeatureUse => use(area, (value) => !isDeepStrictEqual(value, area.defaults));
  const any = (...uses: FeatureUse[]): FeatureUse => ({ areas: uses.flatMap((u) => u.areas), used: () => uses.some((u) => u.used()) });
  const rules = (kind: "reward" | "custom"): FeatureUse => use(rulesArea, (r) => r.rules.some((rule) => rule.kind === kind));

  const uses: Readonly<Record<FeatureId, FeatureUse>> = {
    music: any(
      // A music site is always a source of the library's: the one that comes with ShowSteward is there from the start.
      use(musicLibraryArea, (m) => m.sources.some((s) => s.provider !== "web")),
      use(webPlayerArea, (w) => w.sites.length > 0),
      use(otherAppsArea, (o) => o.on && o.follow.length > 0),
    ),
    mixer: use(mixerArea, (m) => m.on),
    sounds: use(soundsArea, (s) => s.sounds.length > 0),
    "read-aloud": changed(readAloudArea),
    "chat-filters": any(changed(chatFiltersArea), changed(familyFriendlyArea)),
    "mod-view": use(modViewArea, (m) => m.on || m.mods.length > 0),
    warnings: changed(warningsArea),
    "panic-button": changed(panicArea),
    rewards: rules("reward"),
    counters: use(countersArea, (c) => c.counters.length > 0),
    quotes: use(quotesArea, (q) => q.quotes.length > 0),
    wheels: use(wheelsArea, (w) => w.wheels.length > 0),
    games: use(gamesArea, (g) => Object.values(g).some((game) => typeof game === "object" && game !== null && "on" in game && game.on === true)),
    giveaways: use(giveawaysArea, (g) => g.saved.length > 0),
    // On from the start: it is in use once its settings are the streamer's own. What viewers have earned doesn't count.
    "viewer-points": use(viewerPointsArea, (p) => p.on && !isDeepStrictEqual(ownPoints(p), ownPoints(viewerPointsArea.defaults))),
    regulars: any(
      use(ownRolesArea, (r) => r.roles.length > 0),
      changed(regularsArea),
    ),
    "raid-welcome": changed(raidWelcomeArea),
    "running-order": use(showsArea, (s) => s.shows.length > 0),
    schedule: use(scheduleArea, (s) => s.links.length > 0),
    recaps: changed(recapSettingsArea),
    integrations: any(
      use(discordArea, (d) => d.hook !== null),
      use(hueArea, (h) => h.bridge !== null),
      use(homeAssistantArea, (h) => h.auth !== null),
      use(charitiesArea, (c) => c.tiltify.account !== null || c.donordrive !== null),
      // Twitch charity comes with the Twitch sign-in: nobody connected it.
      use(donationLogArea, (d) => Object.entries(d.services).some(([id, log]) => id !== "twitch-charity" && log.connectedAt !== null)),
    ),
    "game-layouts": use(overlayLayoutArea, (o) => (o.games?.length ?? 0) > 0),
    decks: use(remoteArea, (r) => r.clients.length > 0),
    hotkeys: changed(hotkeysArea),
    automation: rules("custom"),
    queues: changed(schedulerArea),
    assistants: use(assistantsArea, (a) => a.enabled || a.assistants.length > 0),
  };

  const features = createFeatures({ settings, uses, logger });
  // W-01 to W-29: how far setup has got.
  const setup = createSetup({ settings, features, logger, enabled: deps.setup });
  return {
    features,
    setup,
    handlers: { ...setup.handlers, ...features.handlers },
    topics: [partTopic("setup.state", setup), partTopic("features.state", features)],
    /** Before anything is added to this copy. `usedBefore`: see Setup.start. */
    async start(usedBefore: boolean): Promise<void> {
      await steps.start("Setup", () => setup.start(usedBefore));
      cleanups.push(() => features.stop());
      await steps.start("The Studio's menu", () => features.start(setup.state().status === "new"));
    },
  };
}
