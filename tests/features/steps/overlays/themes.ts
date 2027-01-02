/** Which theme each thing on stream is drawn in. */
import { expect } from "vitest";
import { OVERLAY_THEMES } from "../../../../packages/protocol/src/index.js";
import { Then, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

Then("on stream, these are drawn in the theme {string}:", async (world: World, name: string, { rows }: Under) => {
  const theme = (id: string | undefined): string => OVERLAY_THEMES.find((one) => one.id === id)?.name ?? "no theme";
  await world.time.sees(
    () => {
      const drawn = rows.map(({ what = "" }) => ({ what, theme: world.overlay.called(what).map(({ from }) => theme(from)) }));
      expect(drawn, `On stream now:\n  ${world.overlay.inWords()}`).toEqual(rows.map(({ what = "" }) => ({ what, theme: [name] })));
    },
    100,
    2_000,
  );
});
