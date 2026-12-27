/**
 * Restore from a backup (mock-up W-28, decision 67), in the setup frame: the same flow as X-21 (app-pages/whole-restore.tsx).
 * Opened from W-01's main choice (#setup/restore) and W-19's card (#setup/restore/from, so Back goes there). After the
 * restore the rest of setup is skipped: the Core marks it finished, ShowSteward starts again, and the window opens on
 * Home with X-22 (main.ts loads it again there).
 */
import type { ReactElement } from "react";
import { Button } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { RestoreBusy, RestoreChoose, RestorePassword, RestorePreview, useRestoreFlow } from "../app-pages/whole-restore.js";
import { backupDateWords } from "../app-pages/restore-format.js";
import { SetupFrame } from "./setup-frame.js";

const LABELS = ["Choose", "Password", "What comes back"] as const;

export function SetupRestore({ connection, onBack }: { connection: ConnectionState | null; onBack: () => void }): ReactElement {
  const flow = useRestoreFlow({ connection, fromSetup: true });
  const stage = flow.stage;
  const now = Date.now();
  const connected = connection === "connected";
  const at = stage.at === "password" ? 1 : stage.at === "preview" || stage.at === "checking" || stage.at === "waiting" ? 2 : 0;
  const from = { app: "a backup", labels: LABELS, at };

  if (stage.at === "starting")
    return (
      <SetupFrame view="starting" title="Setup · From a backup" step="none" centre heading="Starting ShowSteward">
        <RestoreBusy flow={flow} setup />
      </SetupFrame>
    );

  if (stage.at === "password")
    return (
      <SetupFrame
        view="password"
        title="Setup · From a backup"
        step={null}
        from={from}
        heading="Restore from a backup"
        onBack={flow.back}
        primary={
          <Button
            label="Open"
            variant="primary"
            type="submit"
            form="restore-password-form"
            busy={stage.busy}
            disabled={!connected}
            data-testid="restore-open"
          />
        }
      >
        <RestorePassword flow={flow} buttons={false} />
        {flow.dialogs}
      </SetupFrame>
    );

  if (stage.at === "preview" || stage.at === "waiting")
    return (
      <SetupFrame
        view={stage.at}
        title="Setup · From a backup"
        step={null}
        from={from}
        table
        heading="What comes back"
        lead={`From the backup made ${backupDateWords(stage.preview.madeAt)}.`}
        onBack={flow.back}
        primary={
          stage.at === "preview" ? (
            <Button
              label={stage.preview.replacesHere ? "Replace everything" : "Restore and start"}
              icon="history"
              variant="primary"
              busy={stage.busy}
              disabled={!connected}
              data-testid="restore-replace"
              onClick={() => void flow.restore()}
            />
          ) : undefined
        }
      >
        <RestorePreview flow={flow} setup />
        {flow.dialogs}
      </SetupFrame>
    );

  return (
    <SetupFrame
      view={stage.at === "checking" ? "checking" : "choose"}
      title="Setup · From a backup"
      step={null}
      from={from}
      heading="Restore from a backup"
      lead="Moving to a new PC? A ShowSteward backup brings back everything except sign-ins: your alerts, commands, overlays, viewers and your notes, quotes, points, recaps, your own files, and your playlists and labels."
      onBack={onBack}
      primary={
        <Button
          label="Continue"
          variant="primary"
          disabled={!flow.pick || !connected || stage.at !== "choose"}
          busy={stage.at === "opening" || stage.at === "checking"}
          data-testid="restore-continue"
          onClick={() => void flow.open()}
        />
      }
    >
      {stage.at === "checking" ? <RestoreBusy flow={flow} setup /> : <RestoreChoose flow={flow} setup now={now} />}
      {flow.dialogs}
    </SetupFrame>
  );
}
