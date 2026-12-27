import { describe, expect, it } from "vitest";
import type { ActionNode, Show } from "@showsteward/protocol";
import { createRuleStore, rulesArea, type RuleInput } from "../engine/index.js";
import { createFakeTime } from "../obs/testing.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { showsArea } from "../shows/index.js";
import { followTracks } from "./follow-tracks.js";

const play = (id: string, provider = "local"): ActionNode => ({ type: "action", action: "music.play", params: { track: { provider, id }, when: "now" } });
const all = (...steps: ActionNode[]): ActionNode => ({ type: "sequence", steps, stopOnError: false });
const rule = (name: string, actions: ActionNode): RuleInput =>
  ({ name, kind: "custom", triggers: [{ event: "stream.online" }], actions }) as unknown as RuleInput;

describe("a track that was joined to another (FIXB3-2)", () => {
  it("is followed in rules and running orders, however deep, and nothing else is saved again", async () => {
    const time = createFakeTime();
    const settings = createSettings({ root: "/s", clock: time.clock, logger: silentLogger, areas: [rulesArea, showsArea], fs: createMemoryFileSystem() });
    await settings.open();
    const rules = createRuleStore({ settings, clock: time.clock, logger: silentLogger });
    const changed = await rules.add(rule("one", all(play("copy"), { type: "parallel", branches: [play("other"), play("copy", "plex")] })));
    const left = await rules.add(rule("two", play("other")));
    const part = (n: number, action: ActionNode): Show["parts"][number] => ({
      id: `pt-00000${n}`,
      name: `Part ${n}`,
      minutes: null,
      movesOn: false,
      things: [{ id: `th-00000${n}`, action }],
    });
    const show: Show = { id: "sh-000001", name: "Friday", goLive: false, endStream: false, parts: [part(1, all(play("copy"))), part(2, play("other"))] };
    await settings.set(showsArea, { shows: [show], picked: show.id });
    await time.advance(5_000);

    await followTracks({ rules, settings, logger: silentLogger }, new Map([["copy", "found"]]));
    expect(rules.get(changed.id)!.actions).toEqual(all(play("found"), { type: "parallel", branches: [play("other"), play("copy", "plex")] }));
    expect(rules.get(left.id)).toEqual(left);
    const after = settings.get(showsArea).shows[0]!;
    expect(after.parts[0]!.things[0]!.action).toEqual(all(play("found")));
    expect(after.parts.slice(1)).toEqual(show.parts.slice(1));
  });
});
