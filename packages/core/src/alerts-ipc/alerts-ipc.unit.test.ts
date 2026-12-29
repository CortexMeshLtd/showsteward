import { describe, expect, it } from "vitest";
import { AlertsError, type Alerts } from "../alerts/index.js";
import { IpcMethodError } from "../ipc/index.js";
import { createAlertsHandlers } from "./alerts-ipc.js";

describe("alerts IPC", () => {
  it("passes the module's sentences through as bad_request, a failed write as internal, and keeps the older test by kind", async () => {
    const calls: unknown[] = [];
    const alerts = {
      save: (input: unknown) => {
        calls.push(input);
        return Promise.reject(new AlertsError("invalid", "The main line can be at most 200 characters."));
      },
      setEnabled: () => Promise.reject(new AlertsError("write-failed", "ShowSteward could not save your rules.")),
      test: (id: string) => ({ played: [{ ruleId: id, name: "Cheer alert" }], skipped: [], message: "Test cheer sent to your overlay." }),
    } as unknown as Alerts;
    const starterRules = { testAlert: (kind: string) => ({ kind, eventId: "e", played: [], skipped: [], message: `tested ${kind}` }) } as never;
    const handlers = createAlertsHandlers({ alerts, starterRules });

    const saving = handlers["alerts.save"]({ alert: { id: "alert-cheer", mainLine: "x", secondLine: undefined } });
    await expect(saving).rejects.toBeInstanceOf(IpcMethodError);
    await expect(saving).rejects.toMatchObject({ code: "bad_request", message: "The main line can be at most 200 characters." });
    expect(calls).toEqual([{ id: "alert-cheer", mainLine: "x" }]); // fields not sent are not sent on
    await expect(handlers["alerts.setEnabled"]({ id: "alert-cheer", enabled: true })).rejects.toMatchObject({ code: "internal" });
    expect(await handlers["alerts.test"]({ kind: "raid" })).toEqual({ played: [], skipped: [], message: "tested raid" });
    expect(await handlers["alerts.test"]({ id: "alert-cheer" })).toMatchObject({ played: [{ ruleId: "alert-cheer" }] });
  });

  it("sends a test that is only for an open overlay nowhere while none is open, so nothing is left to play later", async () => {
    const sent: string[] = [];
    const alerts = {
      test: (id: string) => (sent.push(id), { played: [{ ruleId: id, name: "Cheer alert" }], skipped: [], message: "Test cheer sent to your overlay." }),
    } as unknown as Alerts;
    let open = false;
    const handlers = createAlertsHandlers({ alerts, starterRules: {} as never, pageOpen: () => open });
    expect(await handlers["alerts.test"]({ id: "alert-cheer", onlyIfOpen: true })).toMatchObject({ played: [], noPage: true });
    expect(sent).toEqual([]);
    // The other test buttons don't ask for that: theirs waits a few seconds for the page.
    await handlers["alerts.test"]({ id: "alert-raid" });
    open = true;
    const played = await handlers["alerts.test"]({ id: "alert-cheer", onlyIfOpen: true });
    expect(played).toMatchObject({ played: [{ ruleId: "alert-cheer" }] });
    expect(played).not.toHaveProperty("noPage");
    expect(sent).toEqual(["alert-raid", "alert-cheer"]);
  });
});
