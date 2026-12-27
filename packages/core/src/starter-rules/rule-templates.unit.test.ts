/**
 * S-16 "Start from a template": every template is a rule the Core can run, using only actions it
 * registers, with only the blanks the streamer is meant to fill.
 */
import { eventCatalogue, RULE_TEMPLATES } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createChatSendAction } from "../chat/index.js";
import { createActionRegistry, createEventBus, parseRule } from "../engine/index.js";
import { registerObsActions } from "../obs-actions/index.js";
import { createOverlay, overlayLayoutArea } from "../overlay/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { registerTwitchActions } from "../twitch-actions/index.js";

const clock = { now: () => new Date(Date.UTC(2026, 11, 17, 19)) };

describe("rule templates", () => {
  it("are valid rules on real events whose actions the Core has; only the OBS scene is left to choose", async () => {
    const settings = createSettings({ root: "/s", clock, logger: silentLogger, areas: [overlayLayoutArea], fs: createMemoryFileSystem() });
    await settings.open();
    const overlay = createOverlay({
      settings,
      bus: createEventBus({ clock, logger: silentLogger }),
      publishState: () => undefined,
      publishEvent: () => undefined,
      clock,
      logger: silentLogger,
    });
    const actions = createActionRegistry();
    actions.register(createChatSendAction({ send: () => Promise.reject(new Error("unused")), preview: () => [] } as never));
    actions.register(overlay.animationAction);
    actions.register(overlay.animationHideAction);
    actions.register(overlay.soundAction);
    registerObsActions(actions, null);
    registerTwitchActions(actions, { helix: { request: () => Promise.reject(new Error("unused")) }, broadcasterId: () => null });

    expect(RULE_TEMPLATES.map((t) => t.label)).toEqual([
      "Shout out whoever raids me",
      "Welcome a first-time chatter",
      "Post a message when I go live",
      "Celebrate a big donation",
      "Change OBS scene on a reward",
      "Warn that an ad is starting",
      "Count down while an ad plays",
    ]);
    const blanks: Record<string, string[]> = {};
    for (const template of RULE_TEMPLATES) {
      const rule = parseRule({ ...template, id: template.id, name: template.label });
      expect(
        rule.triggers.every((t) => eventCatalogue.types().includes(t.event)),
        template.id,
      ).toBe(true);
      blanks[template.id] = actions.check(rule.actions).map((p) => `${p.action}: ${p.reason}`);
    }
    expect(blanks).toEqual({
      "raid-shoutout": [],
      "first-chatter": [],
      "go-live": [],
      "big-donation": [],
      "obs-reward": [expect.stringMatching(/^obs\.switch-scene: .*scene must be the name of an OBS scene/) as unknown],
      "ad-starting": [],
      "ad-playing": [],
    });
  });
});
