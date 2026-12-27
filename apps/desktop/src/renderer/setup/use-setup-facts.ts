/**
 * The Core's state behind W-16 and W-18: what each part is really set to now, kept up to date while the
 * page is open. Everything is read from the Core, so it holds however and wherever it was set up.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { AlertsList, ChatCommandMessage, ObsSourceCheck, ObsWindowState, SetupState, SetupStep, TwitchAuthState } from "@showsteward/protocol";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { useMusicLive } from "../music/live.js";
import { broughtAcross } from "../settings-import/import-format.js";
import { themeNameOf } from "../overlays/own-themes-format.js";
import { useThemeData } from "../overlays/own-themes-data.js";
import {
  alertsFact,
  chosenSteps,
  commandsFact,
  donationsFact,
  familyFact,
  musicFact,
  obsFact,
  otherAppFact,
  themeFact,
  twitchFact,
  type SetupFact,
} from "./setup-facts.js";
import { useOverlayPage } from "./use-try-it.js";

export interface SetupFacts {
  steps: Readonly<Record<Exclude<SetupStep, "finish">, SetupFact>>;
  /** "Show what another app is playing"; null where the computer doesn't offer it. */
  otherApp: SetupFact | null;
  /** W-16's and W-18's "Brought across": each app brought across that is still in (UX-116); null when none is. */
  imported: string | null;
  auth: TwitchAuthState | null;
  obs: ObsWindowState | null;
  sources: ObsSourceCheck | null;
  /** The overlay's page is open in OBS now; null until the Core has said. */
  overlayPage: boolean | null;
}

/** Something asked for once, and again when `again` is called or the background service comes back. */
function useAsked<T>(ask: () => Promise<T>, connection: ConnectionState | null): [T | null, () => void] {
  const [value, setValue] = useState<T | null>(null);
  const turn = useRef(0);
  const asking = useRef(ask);
  asking.current = ask;
  const again = useCallback(() => {
    const mine = ++turn.current;
    asking.current().then(
      // Only the newest answer counts, and none once the page has gone.
      (next) => mine === turn.current && setValue(() => next),
      () => undefined,
    );
  }, []);
  useEffect(() => {
    if (connection === "connected") again();
    return () => {
      turn.current += 1;
    };
  }, [connection, again]);
  return [value, again];
}

/** `long`: in W-16's words rather than W-18's. */
export function useSetupFacts(setup: SetupState, connection: ConnectionState | null, long: boolean): SetupFacts {
  const bridge = useBridge();
  const auth = useTopic("twitch.auth");
  const obs = useTopic("obs.state");
  const sources = useTopic("obs.sources");
  const filters = useTopic("chatFilters.state");
  const theme = useThemeData(connection);
  const routing = useMusicLive("music.routing", connection).value;
  const overlayPage = useOverlayPage(connection);
  const music = useMusicLive("music.sources", connection).value;
  const plex = useMusicLive("plex.state", connection).value;
  const web = useMusicLive("webPlayer.state", connection).value;
  const otherApps = useMusicLive("otherApps.state", connection).value;
  const donations = useMusicLive("donations.state", connection).value;
  const [alerts, alertsAgain] = useAsked<AlertsList>(() => bridge.request("alerts.list", {}), connection);
  const [sets] = useAsked(() => bridge.request("alerts.catalogue", {}).then((c) => c.sets), connection);
  // The streamer's own sets, so a set brought across from V1 is named, not shown by its id.
  const [ownSets] = useAsked(() => bridge.request("animationSets.list", {}).then((l) => l.sets), connection);
  const [commands, commandsAgain] = useAsked<ChatCommandMessage[]>(() => bridge.request("commands.list", {}).then((l) => l.commands), connection);
  const [linked] = useAsked(
    () => bridge.request("commands.packs", {}).then(({ packs }) => packs.flatMap((p) => p.commands.filter((c) => c.link !== null).map((c) => c.name))),
    connection,
  );
  const [last] = useAsked(() => bridge.request("settingsImport.last", {}), connection);
  useEffect(
    () =>
      bridge.subscribe("settings.changed", ({ area }) => {
        if (area !== "rules") return;
        alertsAgain();
        commandsAgain();
      }),
    [bridge, alertsAgain, commandsAgain],
  );

  const steps = chosenSteps(setup);
  const websites = web?.on ? web.sites.filter((s) => s.withdrawn === null && (!s.preset || setup.music.includes("websites"))).map((s) => s.name) : [];
  return {
    steps: {
      twitch: twitchFact(auth),
      obs: obsFact({ obs, sources, music: routing, overlayPage }, steps, long),
      theme: themeFact(theme.settings && theme.own ? (themeNameOf(theme.settings.theme, theme.own) ?? "Your theme") : null, steps),
      alerts: alertsFact(alerts, sets?.find((s) => s.id === alerts?.set)?.name ?? ownSets?.find((s) => s.id === alerts?.set)?.name ?? null, steps),
      commands: commandsFact(commands, linked ?? [], steps),
      family: familyFact(filters, steps),
      music: musicFact({ sources: music?.sources ?? null, plexServer: plex?.server?.name ?? null, websites }, steps),
      donations: donationsFact(donations?.services ?? null, steps),
    },
    otherApp: otherAppFact(otherApps),
    imported: last ? broughtAcross(last.last, last.earlier ?? []) : null,
    auth,
    obs,
    sources,
    overlayPage,
  };
}
