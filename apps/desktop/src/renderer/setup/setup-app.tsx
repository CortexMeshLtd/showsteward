/**
 * The setup wizard (milestone M12; mock-ups W-01 to W-29) in the dashboard window, in place of the
 * dashboard. It keeps where setup has got to (`setup.*`) and which page shows; each page does its own step
 * with the same methods as the Studio's page for it.
 */
import { useCallback, useEffect, useRef, type ComponentType, type ReactElement } from "react";
import type { SettingsImportDetect, SetupState, SetupStep } from "@showsteward/protocol";
import { useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { errorWords } from "../connections/twitch-shared.js";
import { FromAppStep, useImportDetect } from "../settings-import/import-view.js";
import { AlertsStep } from "./alerts-step.js";
import { CommandsStep } from "./commands-step.js";
import { DonationsStep } from "./donations-step.js";
import { FamilyStep } from "./family-step.js";
import { FeaturesStep } from "./features-step.js";
import { FinishStep } from "./finish-step.js";
import { MusicFoldersStep } from "./music-folders-step.js";
import { MusicPlexStep } from "./music-plex-step.js";
import { MusicStep } from "./music-step.js";
import { ObsCheckStep } from "./obs-check-step.js";
import { ObsScenesStep } from "./obs-scenes-step.js";
import { ObsStep } from "./obs-step.js";
import { Resume } from "./resume.js";
import { pageAfter, pageAfterStep, pageBefore, setupHash, setupPage, SETUP_PAGES, stepOf, type SetupPage } from "./routes.js";
import { SetupConnection, SetupFrame, SetupLeftOut } from "./setup-frame.js";
import type { SetupStepProps } from "./setup-step.js";
import { ThemeStep } from "./theme-step.js";
import { TwitchStep } from "./twitch-step.js";
import { Welcome } from "./welcome.js";
import { SetupRestore } from "./restore-step.js";
import { SETUP_RESTORE_HASH } from "../app-pages/restore-format.js";
import { useFoundBackup } from "../app-pages/whole-restore.js";

const PAGES: Readonly<Record<Exclude<SetupPage, "from" | "features">, ComponentType<SetupStepProps>>> = {
  twitch: TwitchStep,
  obs: ObsStep,
  "obs/scenes": ObsScenesStep,
  "obs/check": ObsCheckStep,
  theme: ThemeStep,
  alerts: AlertsStep,
  commands: CommandsStep,
  family: FamilyStep,
  music: MusicStep,
  "music/folders": MusicFoldersStep,
  "music/plex": MusicPlexStep,
  donations: DonationsStep,
  finish: FinishStep,
};

const go = (page: SetupPage | "start"): void => {
  location.hash = setupHash(page);
};
const leave = (): void => {
  location.hash = "#dashboard";
};

/** A step has been done or skipped, so W-18 has something to carry on from. */
export const begun = (setup: SetupState): boolean => Object.values(setup.steps).some((s) => s !== "todo");

/** Neither Firebot nor V1 is there to bring anything from. Not known yet (null): it may be. */
const noneFound = (detect: SettingsImportDetect | null): boolean => detect !== null && !detect.firebotOpen && !detect.v1.found;

const NONE_LEFT_OUT: readonly SetupStep[] = [];

interface SetupAppProps {
  hash: string;
  connection: ConnectionState | null;
  /** How far setup has got; null until the Core has said. */
  setup: SetupState | null;
}

export function SetupApp(props: SetupAppProps): ReactElement {
  return (
    <SetupConnection value={props.connection}>
      <SetupLeftOut value={props.setup?.leftOut ?? NONE_LEFT_OUT}>
        <SetupPages {...props} />
      </SetupLeftOut>
    </SetupConnection>
  );
}

function SetupPages({ hash, connection, setup }: SetupAppProps): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const page = setupPage(hash) ?? "start";
  // "Coming from another app?" (W-19) only when Firebot is open or V1 is on this PC (decision 62, UX-118).
  const detect = useImportDetect(connection, false);
  const nothingFound = noneFound(detect);
  /** The page after Welcome. Pressed before the Core has said what is there, it waits for that; asked only if the Core can't say. */
  const first = async (): Promise<SetupPage> =>
    noneFound(detect ?? (await bridge.request("settingsImport.detect", {}).catch(() => null))) ? "features" : "from";
  // W-01 and W-19: where a backup was found in the usual places (decision 67), for their "Found in OneDrive".
  const foundBackup = useFoundBackup(connection);

  // "Set up" on W-16 comes back to W-16 when that step is done, skipped or left with Back.
  const returning = useRef(false);
  useEffect(() => {
    if (page === "finish" || page === "start") returning.current = false;
  }, [page]);

  /** Saves how far setup has got, then moves on; stays here, saying so, when it could not be saved. */
  const then = useCallback(
    async (save: Promise<unknown>, move: () => void): Promise<void> => {
      try {
        await save;
        move();
      } catch (err) {
        toaster.show({ kind: "problem", title: "Setup could not be saved", text: errorWords(err) });
      }
    },
    [toaster],
  );

  if (!setup) return <SetupFrame step="none" heading="Setup" lead={connection === "connected" ? undefined : "Waiting for the background service…"} />;

  // W-28 (decision 67): from W-01 (#setup/restore) or W-19 (#setup/restore/from, so Back goes there).
  if (hash === SETUP_RESTORE_HASH || hash === `${SETUP_RESTORE_HASH}/from`)
    return (
      <SetupRestore
        connection={connection}
        onBack={() => {
          location.hash = hash === SETUP_RESTORE_HASH ? "#setup" : "#setup/from";
        }}
      />
    );

  if (page === "start") {
    // Run again after it was finished ("Run setup again" in General), setup stays finished: no banner, and the window still opens on the dashboard.
    const again = setup.status === "finished";
    const later = (): void => (again ? leave() : void then(bridge.request("setup.setStatus", { status: "later" }), leave));
    const open = (to: SetupPage) => (): void => (again ? go(to) : void then(bridge.request("setup.setStatus", { status: "open" }), () => go(to)));
    const restore = (): void => {
      const to = (): void => {
        location.hash = SETUP_RESTORE_HASH;
      };
      if (again) to();
      else void then(bridge.request("setup.setStatus", { status: "open" }), to);
    };
    if (!begun(setup))
      return (
        <Welcome
          onStart={() => void first().then((to) => open(to)())}
          onLater={later}
          onFrom={nothingFound ? open("from") : undefined}
          onRestore={restore}
          found={foundBackup}
        />
      );
    return (
      <Resume
        connection={connection}
        setup={setup}
        onContinue={open(SETUP_PAGES.find((p) => stepOf(p) === (setup.next ?? "finish"))!)}
        onLater={later}
        onRestart={() =>
          void then(bridge.request("setup.restart", {}), () => {
            toaster.show({ kind: "info", title: "Setup starts again from the beginning. Your connections are kept." });
            void first().then(go);
          })
        }
      />
    );
  }

  if (page === "from")
    return (
      <FromAppStep
        connection={connection}
        found={foundBackup}
        onBack={() => go("start")}
        onContinue={(choice) => {
          if (choice === "fresh") go("features");
          else if (choice === "backup") location.hash = `${SETUP_RESTORE_HASH}/from`;
          else location.hash = `#setup/${choice}`;
        }}
      />
    );

  if (page === "features") return <FeaturesStep connection={connection} onBack={() => go(nothingFound ? "start" : "from")} onContinue={() => go("twitch")} />;

  const step = stepOf(page)!;
  const mark = (as: "done" | "skipped") => (): Promise<void> =>
    then(bridge.request("setup.mark", { step, as }), () => {
      const after = returning.current ? "finish" : pageAfterStep(step, setup.leftOut);
      if (after) go(after);
      else leave();
    });
  const next = pageAfter(page, setup.music, setup.leftOut);
  const Page = PAGES[page];
  return (
    <Page
      key={page}
      page={page}
      connection={connection}
      setup={setup}
      back={() => {
        const before = pageBefore(page, setup.music, setup.leftOut);
        go(returning.current && (before === "start" || stepOf(before) !== step) ? "finish" : before);
      }}
      // The last page of a step moves on by finishing the step.
      next={() => void (next && stepOf(next) === step ? go(next) : mark("done")())}
      done={mark("done")}
      skip={mark("skipped")}
      go={(to) => {
        if (page === "finish") returning.current = true;
        go(to);
      }}
    />
  );
}
