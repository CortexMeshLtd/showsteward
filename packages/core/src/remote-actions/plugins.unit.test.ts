/**
 * The Loupedeck plugin (apps/loupedeck-plugin, C#) is built outside `pnpm build`, so these checks
 * keep it in step with the action list it reads from the Remote API: the icons its keys draw, the
 * toggles it lights, the kinds of target it offers keys for, and the sample of what it is sent.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  MIXER_CHANNEL_ICONS,
  parseRemoteFeedMessage,
  REMOTE_ACTION_KINDS,
  remoteAction,
  remoteActionLit,
  remoteActionResultSchema,
  remoteActionsFor,
  remoteChoicesSchema,
  remoteStateSchema,
} from "@showsteward/protocol";
import { describe, expect, it } from "vitest";

const repo = (file: string): string => readFileSync(fileURLToPath(new URL(`../../../../${file}`, import.meta.url)), "utf8");
const plugin = (file: string): string => repo(`apps/loupedeck-plugin/src/Remote/${file}`);

/** Targets a Loupedeck key can't hold (typed names, saved polls and predictions): left to the web deck and Stream Deck. */
const NOT_ON_THE_LOUPEDECK = new Set(["filter", "poll", "prediction"]);

describe("the Loupedeck plugin", () => {
  it("has every icon the deck actions use, drawn as in the app (run pnpm build:loupedeck after changing icons)", () => {
    const tsx = repo("packages/ui/src/icons/icons.tsx");
    const generated = plugin("Icons.g.cs");
    const appIcons = new Map([...tsx.matchAll(/^\s+([a-z0-9]+): \[(.*)\],\s*$/gm)].map((m) => [m[1]!, m[2]!]));
    const pluginIcons = new Map([...generated.matchAll(/\["([a-z0-9]+)"\] = "(.*)",\r?$/gm)].map((m) => [m[1]!, m[2]!.replaceAll('\\"', '"')]));
    expect([...pluginIcons.keys()].sort()).toEqual([...appIcons.keys()].sort());
    for (const [name, shapes] of appIcons) {
      for (const [, d] of shapes.matchAll(/p\("([^"]*)"\)/g)) expect(pluginIcons.get(name), name).toContain(`d="${d}"`);
    }
    for (const action of remoteActionsFor("deck")) expect(pluginIcons.has(action.icon), action.icon).toBe(true);
    for (const icon of [...Object.values(MIXER_CHANNEL_ICONS), "users", "globe"]) expect(pluginIcons.has(icon), icon).toBe(true);
  });

  it("lights the same toggles as remoteActionLit", () => {
    const faces = plugin("Faces.cs");
    const lit = [...remoteActionLit.toString().matchAll(/case "([a-z.-]+)":/g)].map((m) => m[1]!);
    expect(lit.length).toBeGreaterThan(10);
    // One whose target its keys can't hold is never on a key.
    const offered = lit.filter((id) => !NOT_ON_THE_LOUPEDECK.has(remoteAction(id)?.target ?? ""));
    expect(lit.filter((id) => !offered.includes(id))).toEqual(["obs.filter"]);
    for (const id of offered) expect(faces, id).toContain(`case "${id}":`);
  });

  // Its own tests read the same file (Tests.cs, ReadsWhatIsSent), so the two languages agree on every field. They need
  // the .NET SDK and run with pnpm build:loupedeck: after changing the sample, run that.
  it("is tested on a sample that is what ShowSteward sends (tests/samples.json)", () => {
    const sample = JSON.parse(repo("apps/loupedeck-plugin/tests/samples.json")) as {
      state: { state: Record<string, unknown> };
      choices: unknown;
      press: unknown;
    };
    // The same back: nothing in it has gone from the schema, and every field the schema has is there.
    expect(remoteStateSchema.parse(sample.state.state)).toEqual(sample.state.state);
    expect(Object.keys(sample.state.state).sort()).toEqual(Object.keys(remoteStateSchema.shape).sort());
    expect(parseRemoteFeedMessage(JSON.stringify(sample.state))).toMatchObject({ type: "state" });
    expect(remoteChoicesSchema.parse(sample.choices)).toEqual(sample.choices);
    expect(remoteActionResultSchema.parse(sample.press)).toEqual(sample.press);
  });

  it("offers keys for every kind of action and target, or leaves them out on purpose", () => {
    const catalogue = plugin("Catalogue.cs");
    for (const kind of REMOTE_ACTION_KINDS.filter((k) => k !== "press")) expect(catalogue, kind).toContain(`"${kind}"`);
    for (const action of remoteActionsFor("deck")) {
      if (!action.target || NOT_ON_THE_LOUPEDECK.has(action.target)) continue;
      expect(catalogue, `${action.id}: target ${action.target}`).toContain(`case "${action.target}"`);
    }
  });
});
