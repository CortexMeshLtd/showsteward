/** What an alert's own HTML is told with the play (decision 72). */
import { expect, it } from "vitest";
import type { Rule } from "../engine/index.js";
import { silentLogger } from "../ports/index.js";
import { createAlertLooks, type AlertLooksDeps } from "./index.js";

it("tells my HTML who the alert is for and how much it was, for {user} and {amount}", () => {
  const rule = { id: "cheer", kind: "alert", meta: { tags: [] }, triggers: [{ event: "twitch.cheer" }] } as unknown as Rule;
  const alerts = createAlertLooks({
    rules: { get: () => rule },
    logger: silentLogger,
    looks: () => ({ alertLook: () => ({ look: null }) }),
  } as unknown as AlertLooksDeps);
  const ctx = { rule, event: null, test: false } as unknown as Parameters<typeof alerts.cardFor>[0]["ctx"];
  expect(alerts.cardFor({ id: "play", ctx, hasCard: true, variables: { user: "Wren", amount: "5000", message: "gg" } })).toMatchObject({
    alert: "cheer",
    values: { user: "Wren", amount: "5000", message: "gg" },
  });
});
