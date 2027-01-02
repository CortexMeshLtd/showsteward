import { describe, expect, it } from "vitest";
import { type Alerts } from "../alerts/index.js";
import { createAlertsHandlers } from "./alerts-ipc.js";

describe("alerts IPC", () => {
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
