/**
 * The names behind what a rule can do: its actions, the animations, playlists, commands and what is
 * on the overlay. Shared by the rule editor (S-17) and the parts of a running order (S-38).
 */
import { useEffect, useState } from "react";
import { builtInSound, type AlertsCatalogue, type RuleKind, type RulesCatalogue } from "@showsteward/protocol";
import type { ShowStewardBridge } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { findAnimation } from "../commands/commands-list.js";
import { gameCurrencyName } from "../points/points-format.js";
import { wheelByRef } from "../wheels/wheels-format.js";
import { readOverlayParts, type OverlayParts } from "./overlay-parts.js";
import type { RuleLabels } from "./rule-words.js";

let cataloguePromise: Promise<RulesCatalogue> | null = null;
export function rulesCatalogue(bridge: ShowStewardBridge): Promise<RulesCatalogue> {
  cataloguePromise ??= bridge.request("rules.catalogue", {}).catch((err: unknown) => {
    cataloguePromise = null;
    throw err;
  });
  return cataloguePromise;
}

export interface RuleNames {
  labels: RuleLabels;
  rules: readonly { id: string; name: string; kind: RuleKind }[];
  overlay: OverlayParts | null;
  playlists: readonly { id: string; name: string }[] | null;
}

export function useRuleNames(
  catalogue: RulesCatalogue | null,
  animations: AlertsCatalogue | null,
  rewardTitle: RuleLabels["rewardTitle"] = () => undefined,
  /** The background service is there: the names are read again when it comes back. */
  connected = true,
): RuleNames {
  const bridge = useBridge();
  const [rules, setRules] = useState<RuleNames["rules"]>([]);
  const [overlay, setOverlay] = useState<OverlayParts | null>(null);
  // The counters, for a counter step's name (UX-119): read once, then followed on its topic.
  const [counters, setCounters] = useState<readonly { id: string; name: string }[]>([]);
  const counterList = useTopic("counters.state")?.counters ?? counters;
  useEffect(() => {
    if (!connected) return;
    void bridge.request("rules.list", {}).then(
      (r) => setRules(r.rules.map((v) => ({ id: v.rule.id, name: v.rule.name, kind: v.rule.kind }))),
      () => undefined,
    );
    void bridge.request("counters.list", {}).then(
      (r) => setCounters(r.counters),
      () => undefined,
    );
  }, [bridge, connected]);
  // What is in the layouts, and again when a widget comes, goes or gets another name while the rule is open.
  useEffect(() => {
    if (!connected) return;
    let newest = 0;
    const read = (): void => {
      const n = ++newest;
      void readOverlayParts(bridge).then(
        (parts) => n === newest && setOverlay(parts),
        () => undefined,
      );
    };
    read();
    const stop = bridge.subscribe("settings.changed", ({ area }) => {
      if (area === "overlay-layout") read();
    });
    return () => {
      newest = Infinity;
      stop();
    };
  }, [bridge, connected]);
  const playlists = useTopic("music.playlists")?.playlists ?? null;
  const wheels = useTopic("wheels.state")?.wheels.map((e) => e.wheel) ?? [];
  // Decision 68: the saved giveaways, for "Run a giveaway".
  const giveaways = useTopic("giveaways.state")?.saved;
  const points = useTopic("points.state");
  const games = useTopic("games.state");
  // Decision record 63: the streamer's own roles, for a check's "Or anyone with".
  const ownRoles = useTopic("regulars.state")?.roles;
  // Decision record 55: the running order's shows and parts, for its triggers. Not named until they have come.
  const shows = useTopic("shows.state")?.shows;
  const labels: RuleLabels = {
    events: new Map((catalogue?.events ?? []).map((e) => [e.type, e.label])),
    actions: new Map((catalogue?.actions ?? []).map((a) => [a.name, a.label])),
    animationName: (id) => findAnimation(animations, id)?.name,
    ruleName: (id) => rules.find((r) => r.id === id)?.name,
    widgetName: (id) => overlay?.parts.find((x) => x.id === id)?.label,
    layoutName: (id) => overlay?.layouts.find((l) => l.id === id)?.name,
    rewardTitle,
    playlistName: (id) => playlists?.find((x) => x.id === id)?.name,
    wheelName: (ref) => wheelByRef(wheels, ref)?.name,
    giveawayName: (id) => giveaways?.find((g) => g.id === id)?.name,
    // A counter step holds the counter's id or its name, as the Core reads it (by id, then by name, case ignored).
    counterName: (ref) => (counterList.find((c) => c.id === ref) ?? counterList.find((c) => c.name.toLowerCase() === ref.toLowerCase()))?.name,
    // Decision record 60: the big wins' "won" and "bet" in the game's own currency; not known until both have come.
    roleName: (id) => ownRoles?.find((r) => r.id === id)?.name,
    ...(shows
      ? {
          showName: (id: string) => shows.find((e) => e.show.id === id)?.show.name,
          partName: (show: string, part: string) => shows.find((e) => e.show.id === show)?.show.parts.find((p) => p.id === part)?.name,
        }
      : {}),
    gameCurrency: (game) => (points && games ? gameCurrencyName(points, games, game) : undefined),
    soundName: (sound) =>
      sound.source === "library"
        ? (animations?.sounds.find((x) => x.id === sound.id)?.name ?? builtInSound(sound.id)?.name)
        : animations?.soundFiles.find((x) => x.asset === sound.asset)?.name,
  };
  return { labels, rules, overlay, playlists };
}
