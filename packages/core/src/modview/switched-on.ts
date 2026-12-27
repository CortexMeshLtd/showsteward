/**
 * What of ShowSteward is on, for the mods' pages (decision 88; owner, 2026-12-27). A tick whose page isn't in the Studio's menu (S-65), or whose own
 * switch is off, is left out of what a mod's page is told it has, so the page draws nothing for it. It is given back at
 * once when it is switched on. What the streamer ticked in S-55 stays as it is.
 */
import { MOD_TICKS, type FeatureId, type ModTick } from "@showsteward/protocol";
import { chatFiltersArea, familyFriendlyArea } from "../chat-filters/index.js";
import { countersArea } from "../counters/index.js";
import { deckArea } from "../deck/index.js";
import type { Features } from "../features/index.js";
import { mixerArea } from "../mixer/index.js";
import { gamesArea } from "../points/index.js";
import type { Settings } from "../settings/index.js";
import { viewerPointsArea } from "../settings-import/index.js";
import { showsArea } from "../shows/index.js";
import { wheelsArea } from "../wheels/index.js";

/** The page of the Studio each tick is about; null for what every copy has (a Record, so a new tick can't be left out: lesson 27). */
const PAGE: Readonly<Record<ModTick, FeatureId | null>> = {
  "chat.watch": null,
  "chat.moderate": null,
  "chat.shoutouts": null,
  "chat.shield": null,
  "chat.filters": "chat-filters",
  "chat.blockedWords": "chat-filters",
  "viewers.look": null,
  "viewers.roles": "regulars",
  "viewers.yourNotes": null,
  "viewers.ownNotes": null,
  "quotes.add": "quotes",
  "quotes.change": "quotes",
  "wheels.spin": "wheels",
  "wheels.change": "wheels",
  "games.change": "games",
  "points.change": "viewer-points",
  "giveaways.see": "giveaways",
  "giveaways.run": "giveaways",
  "giveaways.change": "giveaways",
  "rewards.redemptions": "rewards",
  "rewards.change": "rewards",
  "stream.info": null,
  "stream.polls": null,
  "stream.clips": null,
  "stream.raids": null,
  "live.alerts": null,
  "live.activity": null,
  "live.counters": "counters",
  "live.readAloud": "read-aloud",
  "live.music": "music",
  "live.mixer": "mixer",
  "live.runningOrder": "running-order",
  "live.deck": "decks",
  // It works whether or not its page is in the menu, and the streamer let this mod press it by name.
  "live.panic": null,
};

export interface SwitchedOn {
  /** Whether what this tick is about is on now. */
  has(tick: ModTick): boolean;
  /** Something was switched on or off. */
  subscribe(listener: () => void): () => void;
}

export function createSwitchedOn({
  settings,
  features,
  twitch,
}: {
  settings: Pick<Settings, "get" | "subscribe">;
  features: Pick<Features, "state" | "subscribe">;
  /** What the streamer lets ShowSteward do on Twitch. */
  twitch: { hasFeature(slot: "broadcaster", feature: "blocked-terms"): boolean; subscribe(listener: () => void): () => void };
}): SwitchedOn {
  /** Its own switch, where it has one, or there being something of it to use. A wheel that is off is for who may switch it on. */
  const own: Partial<Record<ModTick, () => boolean>> = {
    "chat.filters": () => {
      const f = settings.get(chatFiltersArea);
      return f.links.on || f.swearing.on || f.capitals.on || f.emotes.on || settings.get(familyFriendlyArea).on;
    },
    // Without Twitch's permission there is no list to show or add to.
    "chat.blockedWords": () => twitch.hasFeature("broadcaster", "blocked-terms"),
    "wheels.spin": () => settings.get(wheelsArea).wheels.some((w) => w.on),
    "games.change": () => {
      const g = settings.get(gamesArea);
      return g.slots.on || g.heist.on || g.duel.on;
    },
    "points.change": () => settings.get(viewerPointsArea).on,
    "live.counters": () => settings.get(countersArea).counters.length > 0,
    "live.mixer": () => settings.get(mixerArea).on,
    "live.runningOrder": () => settings.get(showsArea).shows.length > 0,
    "live.deck": () => {
      const deck = settings.get(deckArea);
      return [deck.phone, deck.tablet].some((form) => form.pages.some((page) => page.buttons.some((b) => b?.forMods === true)));
    },
  };
  const areas = [chatFiltersArea, familyFriendlyArea, wheelsArea, gamesArea, viewerPointsArea, countersArea, mixerArea, showsArea, deckArea];
  const shown = (page: FeatureId): boolean => features.state().shown.includes(page);
  const has = (tick: ModTick): boolean => {
    const page = PAGE[tick];
    return (page === null || shown(page)) && (own[tick]?.() ?? true);
  };
  return {
    has,
    subscribe(listener) {
      const now = (): string => MOD_TICKS.filter(has).join();
      let last = now();
      const look = (): void => {
        const next = now();
        if (next === last) return;
        last = next;
        listener();
      };
      const undo = [features.subscribe(look), twitch.subscribe(look), ...areas.map((area) => settings.subscribe(area.name, look))];
      return () => undo.forEach((stop) => stop());
    },
  };
}
