import { expect, it } from "vitest";
import { leftForAPerson, together, codeTwice } from "./check.mjs";
import { cannotFail } from "./words.mjs";
import { read } from "./read.mjs";

const feature = (body) => `Feature: Music follows the stream\n${body}`;
const said = (body) => {
  try {
    read(feature(body), "a.feature");
    return "nothing";
  } catch (err) {
    return err.message;
  }
};
const scenario = (tags, steps = "    Given a\n    When b\n    Then c") => `  ${tags}\n  Scenario: One\n${steps}`;

it("gives each scenario its name for ever, its level, and its sentences with their lines, the background's first", () => {
  const { name, scenarios } = read(
    feature(
      `  Background:\n    Given I am live\n${scenario("@core @commands/a-b", '    When b\n    Then c\n      | who | what |\n      | me | yes |\n    And d\n      """\n      Hello\n      """')}`,
    ),
    "a.feature",
  );
  expect(name).toBe("Music follows the stream");
  expect(scenarios).toEqual([
    {
      id: "commands/a-b",
      names: ["commands/a-b"],
      name: "One",
      line: 5,
      level: "core",
      toBuild: false,
      realSound: false,
      realOverlay: false,
      windows: false,
      mac: false,
      steps: [
        { kind: "Given", text: "I am live", line: 3, table: null, words: null },
        { kind: "When", text: "b", line: 6, table: null, words: null },
        {
          kind: "Then",
          text: "c",
          line: 7,
          table: [
            ["who", "what"],
            ["me", "yes"],
          ],
          words: null,
        },
        { kind: "Then", text: "d", line: 10, table: null, words: "Hello" },
      ],
    },
  ]);
});

it("gives a scenario for each row of a table, under the one name, each with a title of its own", () => {
  const { scenarios } = read(
    feature(
      "  @core @commands/who\n  Scenario Outline: Who can use it\n    When <who> uses it\n    Then it <answer>\n    Examples:\n      | who | answer |\n      | a mod | answers |\n      | a viewer | stays silent |",
    ),
    "a.feature",
  );
  expect(scenarios.map((one) => [one.id, one.name, one.steps[1].text])).toEqual([
    ["commands/who", "Who can use it (a mod, answers)", "it answers"],
    ["commands/who", "Who can use it (a viewer, stays silent)", "it stays silent"],
  ]);
});

it("refuses what the rules don't allow, and says where", () => {
  expect(said(scenario("@core @music/a"))).toBe("nothing");
  expect(said(scenario("@core @music/a @to-build"))).toBe("nothing");
  expect(said(scenario("@music/a"))).toBe("a.feature:3 needs one level of @core, @screen, @journey, @by-hand");
  expect(said(scenario("@core @screen @music/a"))).toMatch("needs one level");
  expect(said(scenario("@core"))).toMatch("needs a name for ever");
  expect(said(scenario("@core @music/a @slow"))).toMatch("has a tag nothing knows: @slow");
  expect(said(`${scenario("@core @music/a")}\n${scenario("@core @music/a")}`)).toBe("a.feature:8 has the name of the one on line 3");
  expect(said(scenario("@core @music/a", "    When a\n    Then b\n    When c\n    Then d"))).toBe("nothing");
  expect(said(scenario("@core @music/a", "    When a\n    And b\n    When c\n    Then d"))).toMatch("has two Whens with no Then between them");
  expect(said(scenario("@core @music/a", "    When a\n    Then b\n    Given c\n    When d\n    Then e"))).toMatch("has a Given after a When");
  expect(said(scenario("@core @music/a", "    When a\n    Then b\n".repeat(6)))).toMatch("has 6 Whens");
  expect(said(scenario("@core @music/a", `    When a\n    Then b\n${"    And c\n".repeat(17)}`))).toMatch("has 19 lines");
  expect(said(scenario("@core @music/a", "    When a"))).toMatch("has no Then");
  expect(said(scenario("@core @music/a", "    Givn a\n    When b\n    Then c"))).toBe(`a.feature:3 has a line that isn't a step: "Givn a"`);
  expect(said(scenario("@core @music/a", "    When a\n    Thn b"))).toMatch("a.feature isn't right Gherkin");
});

it("lets a story have the name of every step of the plan it shows, each only once", () => {
  const story = read(feature(scenario("@core @9t/one @9t/two")), "one.feature");
  expect(story.scenarios[0].names).toEqual(["9t/one", "9t/two"]);
  expect(together([story], ["9t/one", "9t/two"], {})).toEqual([]);
  expect(said(`${scenario("@core @9t/one @9t/two")}\n${scenario("@core @9t/two")}`)).toBe("a.feature:8 has the name of the one on line 3");
});

it("sees a name that is there twice, and a step of the plan that was lost", () => {
  const file = (name, tags) => read(feature(scenario(tags)), name);
  const one = file("one.feature", "@core @9t/kept");
  expect(together([one], ["9t/kept"], {})).toEqual([]);
  expect(together([one, file("two.feature", "@core @9t/kept")], ["9t/kept"], {})).toEqual(["two.feature:3 has the name 9t/kept, which one.feature:3 has"]);
  expect(together([one], ["9t/kept", "9t/lost", "9t/gone"], { "9t/gone": "Not in ShowSteward any more" })).toEqual([
    "9t/lost has no scenario, and left-out doesn't say why",
  ]);
  // One of the whole app needs none either, once it runs (pnpm test:journeys).
  expect(together([file("page.feature", "@journey @music/a")], [], {})).toEqual([]);
  expect(together([one], ["9t/kept"], { "9t/kept": "Why", "9t/typo": "Why" })).toEqual([
    "left-out has 9t/kept, which one.feature:3 has",
    "left-out has 9t/typo, which isn't in the plan",
  ]);
});

it("lets a step leave the plan once its scenario runs or is for a person, and not before", () => {
  const file = (tags) => read(feature(scenario(tags)), "a.feature");
  expect(together([file("@core @9t/moved")], [], {})).toEqual([]);
  expect(together([file("@by-hand @9t/moved @to-build")], [], {})).toEqual([]);
  for (const level of ["core", "journey"])
    expect(together([file(`@${level} @9t/moved @to-build`)], [], {})).toEqual(["a.feature:3 is still to be built, and its step isn't in the plan: 9t/moved"]);
});

it("gives a person what is by hand in an area that has moved, and leaves what the plan still has to the plan", () => {
  const file = (part, ...tags) => ({ part, ...read(feature(tags.map((one) => scenario(one)).join("\n")), `${part}.feature`) });
  const music = file("music", "@core @9t/moved", "@by-hand @music/by-ear @to-build", "@by-hand @9t/gone @to-build", "@by-hand @9t/kept @to-build");
  const chat = file("chat", "@core @7a/kept", "@by-hand @chat/real-chat @to-build");
  expect(leftForAPerson([music, chat], ["9t/kept", "7a/kept"]).map(({ part, id }) => [part, id])).toEqual([
    ["music", "music/by-ear"],
    ["music", "9t/gone"],
  ]);
});

it("a sentence with code twice, where one feature would have both", () => {
  const both = 'const { When } = at("screen");\nWhen("I leave", (world) => 1);\n';
  const named = 'const Page = at("screen");\nPage.When("I leave", (world) => 1);\n';
  const core = 'When("I leave", async (world) => 1);\n';
  expect(
    codeTwice([
      ["shared", "a.ts", both],
      ["show", "b.ts", named],
    ]),
  ).toEqual(['"When I leave, at screen" has code twice: steps/shared/a.ts and steps/show/b.ts']);
  expect(
    codeTwice([
      ["show", "a.ts", both],
      ["show", "b.ts", core],
    ]),
  ).toEqual([]);
  expect(
    codeTwice([
      ["show", "a.ts", both],
      ["music", "b.ts", named],
    ]),
  ).toEqual([]);
});

it("a sentence that something isn't there, whose words couldn't be", () => {
  const found = (says, level = "@screen") => [
    { file: "a.feature", ...read(feature(scenario(`${level} @a/b`, `    Given a\n    When b\n    Then the page says "Undo"\n    And ${says}`)), "a.feature") },
  ];
  // The app: a comment and a whole line of code, or a name made from parts.
  const code = (...search) => (search[0] === "-F" ? 'label="Delete layout"' : "label={`Hide these ${count} in OBS`}");
  const wrong = (says, right = {}) => cannotFail(found(says), code, right).map((problem) => problem.replace(/ is written.*/, ""));
  expect(wrong('the page has no "Delete layout"')).toEqual([]);
  expect(wrong('the page has no "Undo"')).toEqual([]);
  expect(wrong('the page has no "Hide these 4 in OBS"')).toEqual([]);
  expect(wrong('the page has no "Delete"')).toEqual([]);
  expect(wrong(`the page doesn't say "Can't do that yet"`)).toEqual([`a.feature:7 can't fail: "Can't do that yet"`]);
  expect(wrong("the page has none of these:\n      | button |\n      | Undo |\n      | Undoing |")).toEqual(['a.feature:7 can\'t fail: "Undoing"']);
  expect(wrong('the page has no "Undoing"', { Undoing: "a step's own word" })).toEqual([]);
  expect(wrong('the page has no "Undo"', { Undoing: "a step's own word" })).toEqual(['run/words.mjs says why "Undoing" is right, and no sentence has it']);
});
