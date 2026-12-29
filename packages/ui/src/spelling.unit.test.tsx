// S-02's Language: the shared parts spell ShowSteward's own words in American English when it is
// chosen, and leave everything else (somebody's words in quotation marks or passed as an element).
import type * as ReactDom from "react-dom";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { ConfirmDialog, type ConfirmOptions } from "./components/dialog.js";
import { heardWords, ToastView } from "./components/toast.js";
import type { ToastInput } from "./components/toast-queue.js";
import { BackBar, Banner, Button, Chip, EmptyState, PageHeader, SettingRow, Segmented, setSpelling, spell, spellNode, spelt, Tooltip } from "./index.js";

// Unit test files share their workers: another may have loaded these modules with the real part, or its own stand-in.
vi.hoisted(() => vi.resetModules());
afterAll(() => vi.resetModules());
// There is no page here to put a question on: it is drawn where it stands.
vi.mock("react-dom", async (load) => ({ ...(await load<typeof ReactDom>()), createPortal: (node: unknown) => node }));

const html = renderToStaticMarkup;

afterEach(() => setSpelling("en-GB"));

describe("spell", () => {
  it("leaves British English as it is, and starts on it", () => {
    expect(spell("Accent colour, favourites and the centre")).toBe("Accent colour, favourites and the centre");
  });

  it("writes the differing words in American spelling, keeping their capitals", () => {
    const us = (text: string): string => spell(text, "en-US");
    expect(us("Accent colour")).toBe("Accent color");
    expect(us("Colours")).toBe("Colors");
    expect(us("COLOUR")).toBe("COLOR");
    expect(us("Favourites")).toBe("Favorites");
    expect(us("Add to favourite tracks")).toBe("Add to favorite tracks");
    expect(us("How it behaves: behaviour")).toBe("How it behaves: behavior");
    expect(us("Centred on the stage, in the centre")).toBe("Centered on the stage, in the center");
    expect(us("Read the licence")).toBe("Read the license");
    expect(us("Organise your organisation")).toBe("Organize your organization");
    expect(us("Recognised, customised, minimised")).toBe("Recognized, customized, minimized");
    expect(us("The show was cancelled; cancelling it again")).toBe("The show was canceled; canceling it again");
    expect(us("Greyed out in grey")).toBe("Grayed out in gray");
    expect(us("The catalogue")).toBe("The catalog");
    expect(us("A labelled programme")).toBe("A labeled program");
    expect(us("Analyse it")).toBe("Analyze it");
  });

  it("leaves words that are the same in both, and words that only look alike", () => {
    const us = (text: string): string => spell(text, "en-US");
    // -ise words that are -ise in American English too, and nouns whose verbs change.
    for (const same of ["advise", "exercise", "surprise", "promise", "otherwise", "emphasis", "analyses", "cancellation", "noise", "practice"])
      expect(us(same)).toBe(same);
    // -our words that are -our in both.
    for (const same of ["hour", "your", "four", "tour", "contour", "glamour", "detour"]) expect(us(same)).toBe(same);
    // Only whole words: a name run together with one is not one.
    expect(us("colourfulgamer and Grey_Wolf")).toBe("colourfulgamer and Grey_Wolf");
  });

  it("finds each quoted stretch from its first mark to the first that closes it, on one line", () => {
    const us = (text: string): string => spell(text, "en-US");
    expect(us("“Bob “the grey” colour” grey")).toBe("“Bob “the grey” color” gray");
    expect(us('‘grey "grey‘ grey’ grey')).toBe('‘grey "grey‘ grey’ gray');
    expect(us("“grey\n”grey “grey” grey")).toBe("“gray\n”gray “grey” gray");
    expect(us('6" of grey, “grey” and ‘grey')).toBe('6" of gray, “grey” and ‘gray');
  });

  it("is quick when a great many marks are never closed", () => {
    // Counted, not timed: how often it looks at a letter. Searching again from every mark would be thousands of times the length.
    const text = "“‘".repeat(2_000);
    let looks = 0;
    const counted = new Proxy(new String(text), {
      get(target, key) {
        if (typeof key === "string" && /^\d+$/.test(key)) looks++;
        const value: unknown = Reflect.get(target, key);
        return typeof value === "function" ? (value.bind(target) as unknown) : value;
      },
    }) as unknown as string;
    expect(spell(counted, "en-US")).toBe(text);
    expect(looks).toBeGreaterThan(text.length);
    expect(looks).toBeLessThan(text.length * 6);
  });

  it("never changes words in quotation marks: somebody's names", () => {
    const us = (text: string): string => spell(text, "en-US");
    expect(us('Saved "Favourite colour" in your colours')).toBe('Saved "Favourite colour" in your colors');
    expect(us("Renamed to “Grey centre” for the colour")).toBe("Renamed to “Grey centre” for the color");
    expect(us("‘Colour cycle’ isn’t a favourite")).toBe("‘Colour cycle’ isn’t a favorite");
  });

  it("takes no longer than the text is long", () => {
    // Counted, not timed: each word is looked up once, whole, and the table is asked nothing else.
    const long = "colour favourite centre organise ".repeat(5_000) + "x".repeat(50_000);
    const lookUp = vi.spyOn(Map.prototype, "get");
    try {
      expect(spell(long, "en-US")).toBe("color favorite center organize ".repeat(5_000) + "x".repeat(50_000));
      expect(lookUp).toHaveBeenCalledTimes(20_001);
    } finally {
      lookUp.mockRestore();
    }
  });

  it("spells a plain string a part draws, and leaves an element", () => {
    setSpelling("en-US");
    expect(spellNode("Accent colour")).toBe("Accent color");
    const element = <b>Favourite colour</b>;
    expect(spellNode(element)).toBe(element);
  });
});

describe("spelt", () => {
  it("spells the words written there and never the values put in", () => {
    const name = "Colour me happy";
    expect(spelt`${name} added to favourites, ${2} cancelled`).toBe("Colour me happy added to favourites, 2 cancelled");
    setSpelling("en-US");
    expect(spelt`${name} added to favourites, ${2} cancelled`).toBe("Colour me happy added to favorites, 2 canceled");
    expect(spelt`Colour ${"colour"}${"favourite"}`).toBe("Color colourfavourite");
    expect(spelt`"${name}" is a favourite`).toBe('"Colour me happy" is a favorite');
  });
});

describe("the shared parts with English (United States)", () => {
  it("spell their own words, and leave words given as an element", () => {
    setSpelling("en-US");
    const row = html(<SettingRow title="Accent colour" text="The colour of buttons and favourites." />);
    expect(row).toContain("<b");
    expect(row).toContain(">Accent color</b>");
    expect(row).toContain(">The color of buttons and favorites.</span>");
    // The streamer's own name, passed as an element, stays as they wrote it.
    expect(html(<SettingRow title={<>Favourite colour</>} />)).toContain(">Favourite colour</b>");
    expect(html(<Button label="Choose a colour" />)).toContain("<span>Choose a color</span>");
    expect(html(<Banner title="Colours changed" text="Your favourite colour is in use." />)).toContain(
      "<b>Colors changed</b><span>Your favorite color is in use.</span>",
    );
    expect(html(<EmptyState icon="music" title="No favourites yet" />)).toContain("<b>No favorites yet</b>");
    expect(html(<Segmented label="Align" options={[{ label: "Left" }, { label: "Centre" }, { label: "Right" }]} />)).toContain(">Center</button>");
  });

  it("are unchanged in British English", () => {
    expect(html(<SettingRow title="Accent colour" />)).toContain(">Accent colour</b>");
    expect(html(<Button label="Choose a colour" />)).toContain("<span>Choose a colour</span>");
  });

  it("spell a page's title, its trail and a chip, and leave a name in each", () => {
    setSpelling("en-US");
    expect(html(<PageHeader title="Licences and notices" />)).toContain("Licenses and notices</h1>");
    const bar = html(
      <BackBar
        trail={[{ label: "Colours", href: "#colours" }, { label: "Colour cycle", asWritten: true }, { label: "Favourites" }]}
        label="Back"
        onBack={() => undefined}
      />,
    );
    expect(bar).toContain("Colors");
    expect(bar).toContain("Colour cycle");
    expect(bar).toContain("Favorites");
    expect(html(<PageHeader title={<>Favourite Colour</>} />)).toContain("Favourite Colour</h1>");
    expect(html(<Chip>Cancelled</Chip>)).toContain("Canceled");
    expect(
      html(
        <Chip>
          <>Colour Crew</>
        </Chip>,
      ),
    ).toContain("Colour Crew");
  });

  it("leave the words of a part marked asWritten", () => {
    setSpelling("en-US");
    expect(html(<Button asWritten label="Open Colour Crew" />)).toContain("<span>Open Colour Crew</span>");
    expect(html(<Banner asWritten title="Colour Crew is raiding" />)).toContain("<b>Colour Crew is raiding</b>");
    expect(html(<EmptyState asWritten icon="music" title="Nothing by Colour Crew" />)).toContain("<b>Nothing by Colour Crew</b>");
    // A tooltip's words are on the page only while it is open. One that says what its button is called adds
    // nothing for a screen reader; left as written, they differ from the button's spelt name.
    const tip = (asWritten: boolean): string =>
      html(
        <Tooltip text="Favourite colour" asWritten={asWritten}>
          <button type="button" aria-label="Favorite color" />
        </Tooltip>,
      );
    expect(tip(false)).not.toContain("aria-describedby");
    expect(tip(true)).toContain("aria-describedby");
  });

  it("draw a question as it is given: spelt where it is written, a name in it left alone", () => {
    const question = (): ConfirmOptions => ({
      title: spelt`Take ${"Colour Crew"} out of your favourites?`,
      body: spelt`${"Colour Crew"} loses its colour.`,
      confirmLabel: "Take out",
      host: {} as HTMLElement,
    });
    const shown = (): string => html(<ConfirmDialog options={question()} onDone={() => undefined} />);
    expect(shown()).toContain("Take Colour Crew out of your favourites?</h2>");
    setSpelling("en-US");
    expect(shown()).toContain("Take Colour Crew out of your favorites?</h2>");
    expect(shown()).toContain("Colour Crew loses its color.</p>");
    const named = html(<ConfirmDialog options={{ ...question(), confirmLabel: "Delete Colour coins", asWritten: true }} onDone={() => undefined} />);
    expect(named).toContain("Delete Colour coins</button>");
  });

  it("show and say a toast as it is given: spelt where it is written, a name in it left alone", () => {
    const added = (): ToastInput => ({ kind: "done", title: spelt`${"Colour me happy"} added to favourites`, text: spell("Its colours are in use.") });
    const shown = (input: ToastInput): string => html(<ToastView toast={{ ...input, id: 1 }} dismiss={() => undefined} />);
    expect(shown(added())).toContain("<b>Colour me happy added to favourites</b><span>Its colours are in use.</span>");
    expect(heardWords(added())).toBe("Done: Colour me happy added to favourites. Its colours are in use.");
    setSpelling("en-US");
    expect(shown(added())).toContain("<b>Colour me happy added to favorites</b><span>Its colors are in use.</span>");
    expect(heardWords(added())).toBe("Done: Colour me happy added to favorites. Its colors are in use.");
    // One with a sentence from the Core is said as it came.
    expect(heardWords({ kind: "problem", title: "Colour Crew could not be shouted out" })).toBe("Problem: Colour Crew could not be shouted out");
  });
});
