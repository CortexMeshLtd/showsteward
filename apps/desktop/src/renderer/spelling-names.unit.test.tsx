// S-02's Language: English (United States) never respells a name, whatever words or shared part it goes
// through. "Grey Centre" and "Colour" below are a donor's, a scene's, a layout's or a currency's own.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Banner, Segmented, setSpelling, SettingRow } from "@showsteward/ui";
import { obsConnectedLine } from "./connections/connections-format.js";
import { postsTo } from "./discord/discord-format.js";
import { SignInProblem } from "./donations/charity-pages.js";
import { kofiLast, seListening, supporterLast } from "./donations/donations-format.js";
import { NoKofiLink } from "./donations/kofi-page.js";
import { bridgeTitle, groupsLine, namesLine } from "./lights/lights-format.js";
import { CountRow } from "./lights/lights-parts.js";
import { sharedGoalWords, widgetLayoutNote } from "./overlays/layouts-format.js";
import { bigHeistLine } from "./points/points-format.js";
import { redeemedLine } from "./rewards/rewards-format.js";
import { connectedLine } from "./setup/obs-words.js";
import { adBreaksWords } from "./warnings/warnings-format.js";
import { rewardText } from "./wheels/wheels-format.js";

const NAME = "Grey Centre";
const now = Date.UTC(2026, 11, 23, 12);
const html = renderToStaticMarkup;
/** Gives a function only what it reads. */
const only = <T,>(value: unknown): T => value as T;

beforeEach(() => setSpelling("en-US"));
afterEach(() => setSpelling("en-GB"));

describe("a name in English (United States)", () => {
  it("stays as written in a banner's words", () => {
    const last = { at: now, amount: { value: 5, currency: "GBP" }, donorName: NAME, message: 'my "favourite" colour', test: false, kind: "donation" };
    const service = { last, thisMonth: 1, missedThisMonth: 0, provider: "patreon" };
    const layouts = {
      layouts: [
        { id: "a", name: NAME },
        { id: "b", name: "Colour" },
      ],
      showing: "a",
      default: "a",
    };
    const goal = { id: "g", type: "goal", props: { source: "followers" } };
    const contents = new Map([["b", [goal]]]);
    const words = [
      kofiLast(only(service), now),
      seListening(only(service), now),
      supporterLast(only(service), now),
      { title: "OBS", text: obsConnectedLine({ sceneCollection: NAME, connectedAt: null }, () => "") },
      { title: "OBS", text: connectedLine(only({ scenes: [], sceneCollection: NAME, currentScene: { name: NAME } })) },
      widgetLayoutNote(only(layouts), "a", only(goal), NAME, only(contents)),
    ];
    for (const w of words) {
      const drawn = html(<Banner {...w} asWritten />).replaceAll("&quot;", '"');
      expect(drawn).toContain(w.title);
      expect(drawn).toContain(w.text);
      expect(w.title + w.text).toMatch(/Grey Centre/);
    }
    expect(widgetLayoutNote(only(layouts), "a", only(goal), "Goal", only(contents)).text).toContain("Colour");
  });

  it("stays as written in a row", () => {
    const lines = [
      postsTo(only({ hook: { name: `${NAME} "colour"`, ending: "ab12" } })),
      bridgeTitle(NAME),
      namesLine([NAME, "Colour"], "None"),
      groupsLine(only([{ name: NAME, lights: [1, 2] }]), "None"),
      adBreaksWords(only({ switchScene: true, scene: NAME, tellBefore: 60 })),
      bigHeistLine(500, NAME),
      redeemedLine(only({ runs: 2, lastRunAt: now, lastBy: NAME }), () => "12:00"),
      rewardText(only({ id: "1", title: NAME, cost: 100 })),
      sharedGoalWords(
        only({
          layouts: [
            { id: "a", name: "Main" },
            { id: "b", name: NAME },
          ],
        }),
        "a",
        only({ id: "g", type: "goal", props: {} }),
        only(new Map()),
      ),
    ].filter(Boolean);
    expect(lines.length).toBeGreaterThanOrEqual(8);
    for (const line of lines) {
      expect(line).toContain(NAME);
      expect(html(<SettingRow title="Row" text={<>{line}</>} />).replaceAll("&quot;", '"')).toContain(line);
    }
  });

  it("stays as written in the parts that draw it themselves", () => {
    expect(html(<CountRow title="Rooms" text={groupsLine(only([{ name: NAME, lights: [1] }]), "None")} count={1} />)).toContain(NAME);
    expect(html(<SignInProblem problem={`${NAME} isn't yours. Pick another.`} />)).toContain(NAME);
    expect(html(<NoKofiLink problem={`${NAME} did not answer. Try again.`} onAgain={() => undefined} />)).toContain(NAME);
    expect(html(<Segmented label="Start" options={[{ label: <>{`At marker "${NAME}"`}</> }]} />)).toContain(NAME);
  });
});
