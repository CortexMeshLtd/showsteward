/**
 * Animations as documents (decision 92): what is read and what is refused, the tags in the HTML, the text an editor shows, older
 * documents made into HTML, the files and fonts one uses, and the feed's events.
 */
import { describe, expect, it } from "vitest";
import { parseAnimationDocument, parseAnimationPlay, parseAnimationStop, type AnimationDocument } from "./animation.js";
import {
  animationFiles,
  animationFilesAndFonts,
  animationFonts,
  withAnimationFiles,
  withAnimationFonts,
  withoutAnimationFiles,
  withoutAnimationSound,
  withoutSoundTags,
} from "./animation-files.js";
import { readAnimationTags, standInTags, writeEffect } from "./animation-tags.js";
import { animationFaults, animationText } from "./animation-text.js";
import { animationWords } from "./animation-words.js";

const base = { format: "showsteward-animation", id: "test-card", name: "Test card", stage: { width: 1920, height: 1080 }, durationMs: 4000 };
const html = (code: string, css = "", more: object = {}) => ({ ...base, version: 3, kind: "html", html: code, css, ...more });
const CARD = {
  x: 960,
  y: 120,
  anchor: [0.5, 0],
  scale: 1,
  room: 1400,
  fromMs: 0,
  leavesMs: 3500,
  comes: { x: 0, y: -30, scale: 1 },
  goes: { x: 0, y: -30, scale: 1 },
  bob: null,
};
const layers = (list: object[], more: object = {}) => ({ ...base, version: 2, layers: list, ...more });
function read(raw: unknown): AnimationDocument {
  const parsed = parseAnimationDocument(raw);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
}
const htmlOf = (raw: unknown) => {
  const doc = read(raw);
  if (doc.kind !== "html") throw new Error("a video");
  return doc;
};
const why = (raw: unknown): string => {
  const parsed = parseAnimationDocument(raw);
  return parsed.ok ? "" : parsed.error;
};

describe("reading an animation", () => {
  it("fills in what isn't said, and refuses what isn't one, naming the line of its HTML or CSS", () => {
    expect(read(html("<p>{user}</p>"))).toMatchObject({ comesInMs: 500, leavesAt: null, untilHidden: false, fills: "stage", card: null });
    expect(read({ ...base, version: 3, kind: "video", video: { asset: "dance.webm" } })).toMatchObject({
      nameTag: true,
      sound: null,
      video: { volume: 1, box: null, fit: "contain", duck: "off" },
    });
    expect(why(html("<p>Hi</p>\n<script>alert(1)</script>"))).toMatch(/^This animation cannot be used\. HTML, line 2: /);
    expect(why(html('<p onclick="x()">Hi</p>'))).toContain("HTML, line 1: ");
    expect(why(html("<p>Hi</p>", ".a { color: red; }\n\n.b { background: url(https://example.com/a.png); }"))).toContain("CSS, line 3: ");
    expect(why(html("", "", { leavesAt: 5000 }))).toContain("leavesAt: is after the end of the animation (4000 ms)");
    expect(why(html("", "", { untilHidden: true }))).toContain("untilHidden: needs a time it leaves at");
    expect(why({ ...html(""), version: 4 })).toContain("version: must be 3; this ShowSteward reads animations of version 1, 2, 3");
    // A font installed on the computer can be named: another computer shows the next one in the list.
    expect(animationFonts(read(html("<p>Hi</p>", 'p { font-family: "Segoe Script", cursive; }')))).toEqual([{ kind: "system", family: "Segoe Script" }]);
  });

  it("finds its lines, the values it uses and whether it has a card", () => {
    const doc = read(
      html('<div data-card><p data-line="main">New {tier} sub</p><p data-line="title">{user}</p></div><p>{count|a sub|# subs}</p>', "", { card: CARD }),
    );
    expect(animationWords(doc)).toEqual({ lines: { main: "New {tier} sub", title: "{user}" }, variables: ["count", "tier", "user"], hasCard: true });
  });
});

describe("<ss-effect>, <ss-sound> and <ss-video>", () => {
  it("are read with what isn't said filled in, and written back the same", () => {
    const { effects, sounds, videos } = readAnimationTags(
      '<ss-effect kind="sparks" from="bottom" count="90" at="0.4s" for="3s" speed="fast" colours="accent/50 #ffd166"></ss-effect>' +
        '<ss-sound name="coin-drop" at="400ms" volume="0.8"></ss-sound><ss-video asset="a.webm" loop></ss-video>',
    );
    expect(effects).toEqual([
      expect.objectContaining({
        kind: "sparks",
        from: "bottom",
        count: 90,
        at: 400,
        for: 3000,
        speed: "fast",
        spread: "wide",
        colours: [{ theme: "accent", alpha: 0.5 }, "#ffd166"],
      }),
    ]);
    expect(sounds).toEqual([expect.objectContaining({ asset: "coin-drop.ogg", name: "coin-drop", at: 400, volume: 0.8, duck: "half" })]);
    expect(videos).toEqual([expect.objectContaining({ asset: "a.webm", loop: true, volume: 1 })]);
    const { kind, ...rest } = effects[0]!;
    expect(readAnimationTags(writeEffect(kind, rest)).effects).toEqual(effects);
  });

  it("are checked, each fault on its line", () => {
    const faults = animationFaults({
      html: '<p>{user}</p>\n<ss-effect kind="glitter"></ss-effect>\n<ss-effect kind="snow" at="soon" count="9000"></ss-effect>\n<ss-sound name="no-such-sound"></ss-sound>\n<ss-sound></ss-sound>',
      css: "",
    });
    const said = (line: number) =>
      faults
        .filter((f) => f.line === line)
        .map((f) => f.text)
        .join(" ");
    expect(said(1)).toBe("");
    expect(said(2)).toContain('There is no effect called "glitter"');
    expect(said(3)).toContain("at must be a time up to 60 seconds");
    expect(said(3)).toContain("count must be a whole number from 1 to 400");
    expect(said(4)).toContain('ShowSteward has no sound called "no-such-sound"');
    expect(said(5)).toContain('This needs asset="…"');
  });

  it("in an alert's HTML are given to the page by themselves, to stand in for the alert's own", () => {
    expect(standInTags("<p>{user}</p>")).toBe("");
    const tags = standInTags('<p>{user}</p><ss-effect kind="hearts" count="12"></ss-effect><ss-sound asset="my-horn.mp3" volume="0.5"></ss-sound>');
    expect(tags).not.toContain("<p>");
    expect(readAnimationTags(tags)).toMatchObject({ effects: [{ kind: "hearts", count: 12 }], sounds: [{ asset: "my-horn.mp3", volume: 0.5 }] });
  });
});

describe("the text an editor shows", () => {
  it("is its HTML and CSS", () => {
    const doc = read(html("<p>{user}</p>", "p { color: red; }"));
    expect(animationText(doc)).toEqual({ html: "<p>{user}</p>", css: "p { color: red; }" });
  });
});

describe("an animation from before it was HTML", () => {
  const text = { type: "text", id: "name", name: "Name", x: 960, y: 540, width: 800, height: 120, text: "{user}" };

  it("has its words on one line and safe in HTML, and a class made of its name's letters and digits", () => {
    const { html: written } = htmlOf(layers([{ ...text, name: "--2nd  Line!--", text: 'A "big"  \n\n  <b> & more' }]));
    expect(written).toContain(">A &quot;big&quot; &lt;b&gt; &amp; more</span>");
    expect(written).toMatch(/class="n2nd-line"/);
  });

  it("has its layers as elements, its tracks as keyframes, and its exit as when it leaves", () => {
    const doc = htmlOf(
      layers(
        [
          {
            ...text,
            colour: { theme: "accent" },
            tracks: {
              position: [
                { t: 0, value: [960, 1200] },
                { t: 600, value: [960, 540], easing: "bounce" },
              ],
              opacity: [
                { t: 3500, value: 1 },
                { t: 4000, value: 0 },
              ],
            },
          },
          { type: "particles", id: "p", name: "Confetti", preset: "confetti", colours: ["#ff0000"], count: 80, x: 960, y: 540, width: 1920, height: 1080 },
          { type: "sound", id: "s", name: "Horn", asset: "airhorn.ogg", start: 250 },
          { ...text, id: "gone", text: "Not this", hidden: true },
        ],
        { markers: [{ name: "exit", t: 3500 }] },
      ),
    );
    expect(doc).toMatchObject({ version: 3, leavesAt: 3500, durationMs: 4000 });
    expect(doc.html).toContain("{user}");
    expect(doc.html).not.toContain("Not this");
    expect(doc.css).toMatch(/@keyframes/);
    // Written out: a browser takes no `var()` for an easing inside `@keyframes`.
    expect(doc.css).toMatch(/@keyframes[^}]*animation-timing-function: linear\(/);
    expect(doc.css).toContain("var(--ss-accent)");
    expect(doc.css).toContain(".going-out");
    expect(readAnimationTags(doc.html)).toMatchObject({ effects: [{ kind: "confetti", count: 80 }], sounds: [{ at: 250 }] });
    expect(animationWords(doc).lines.title).toBe("{user}");
    // What it makes passes the checker anybody's HTML has, and is read again as it is.
    expect(animationFaults(animationText(doc)).filter((f) => f.level === "error")).toEqual([]);
    expect(read(JSON.parse(JSON.stringify(doc)))).toEqual(doc);
  });

  it("fits however many of its keyframes spring: a curve used again and again is written once", () => {
    const springy = (id: number) => ({
      ...{ ...text, id: `t${id}`, name: `T${id}` },
      tracks: { position: Array.from({ length: 100 }, (_, i) => ({ t: i * 40, value: [960, i % 2 ? 500 : 540], easing: i === 7 ? "bounce" : "elastic" })) },
    });
    const doc = htmlOf(layers(Array.from({ length: 20 }, (_, i) => springy(i))));
    const curves = doc.css.match(/linear\(/g)!.length;
    // Its own for each track, and the one that bounces.
    expect(curves).toBe(40);
    expect(read(JSON.parse(JSON.stringify(doc)))).toEqual(doc);
  });

  it("has volumes an editor made to more decimals than a tag takes", () => {
    const sound = { type: "sound", id: "s", name: "Horn", asset: "airhorn.ogg", start: 0, volume: 0.123456 };
    const doc = htmlOf(layers([{ ...text }, sound]));
    expect(readAnimationTags(doc.html)).toMatchObject({ sounds: [{ volume: 0.123 }] });
    expect(animationFaults(animationText(doc)).filter((f) => f.level === "error")).toEqual([]);
  });

  it("keeps its words as words, and each of its fonts", () => {
    const doc = htmlOf(
      layers([
        { ...text, text: 'Hi <b>{user}</b> & "you"' },
        { ...text, id: "a", font: { face: { kind: "system", family: "Segoe Script" } } },
        { ...text, id: "b", font: { face: { kind: "asset", asset: "blocky.ttf", family: "Blocky" } } },
      ]),
    );
    expect(doc.html).toContain("&lt;b&gt;");
    expect(animationFonts(doc)).toEqual(
      expect.arrayContaining([
        { kind: "system", family: "Segoe Script" },
        { kind: "asset", asset: "blocky.ttf", family: "Blocky" },
      ]),
    );
    // Version 1 named a font by its family alone.
    expect(animationFonts(read({ ...layers([{ ...text, font: { family: "Bangers" } }]), version: 1 }))).toEqual([{ kind: "system", family: "Bangers" }]);
  });

  it("becomes a video when it is only one, with its sound or without", () => {
    const video = { type: "video", id: "v", name: "Dance", asset: "dance.webm", x: 960, y: 800, width: 1000, height: 560, volume: 0.5, duck: "lot" };
    expect(read(layers([video, { type: "sound", id: "s", name: "Horn", asset: "airhorn.ogg" }]))).toMatchObject({
      kind: "video",
      video: { asset: "dance.webm", volume: 0.5, duck: "lot", box: { x: 460, y: 520, width: 1000, height: 560 } },
      sound: { asset: "airhorn.ogg" },
    });
    expect(read(layers([video, text])).kind).toBe("html");
  });

  it("is refused in its own words when a layer can't be read", () => {
    expect(why(layers([{ type: "script", id: "x", name: "x", src: "evil.js" }]))).toContain('layer 1 ("x"), type: must have a type of');
  });
});

describe("the files and fonts it uses", () => {
  const doc = read(
    html(
      '<img src="logo.png" alt=""><p class="a">{user}</p><p class="b">Hi</p><ss-sound asset="horn.mp3"></ss-sound><ss-video asset="burst.webm" volume="0.4"></ss-video>',
      '@font-face { font-family: "Blocky"; src: url("blocky.ttf"); }\n.a { font-family: "Blocky"; }\n.b { font-family: "Bungee"; background: url(paper.webp); }',
    ),
  );
  it("are found, each as what it is used as", () => {
    expect([...animationFiles(doc)].sort()).toEqual([
      ["burst.webm", "video"],
      ["horn.mp3", "sound"],
      ["logo.png", "picture"],
      ["paper.webp", "picture"],
    ]);
    expect(animationFonts(doc)).toEqual([
      { kind: "asset", asset: "blocky.ttf", family: "Blocky" },
      { kind: "built-in", id: "bungee" },
    ]);
    expect(animationFilesAndFonts(doc)).toEqual(expect.arrayContaining(["blocky.ttf", "bungee.ttf", "logo.png"]));
  });
  it("can be swapped, left out and made silent, and what is left is still an animation", () => {
    const swapped = withAnimationFiles(
      doc,
      new Map([
        ["logo.png", "new.png"],
        ["horn.mp3", "other.mp3"],
      ]),
    );
    expect([...animationFiles(swapped).keys()].sort()).toEqual(["burst.webm", "new.png", "other.mp3", "paper.webp"]);
    const without = withoutAnimationFiles(doc, (name) => name === "logo.png" || name === "horn.mp3" || name === "paper.webp");
    expect([...animationFiles(without).keys()]).toEqual(["burst.webm"]);
    const lettered = withAnimationFonts(doc, (font) =>
      font.kind === "asset" ? { kind: "system", family: font.family } : { kind: "asset", asset: "their-bungee.ttf", family: "Bungee" },
    );
    expect(animationFonts(lettered)).toEqual([
      { kind: "system", family: "Blocky" },
      { kind: "asset", asset: "their-bungee.ttf", family: "Bungee" },
    ]);
    const quiet = withoutAnimationSound(doc);
    expect(readAnimationTags((quiet as { html: string }).html)).toMatchObject({ sounds: [], videos: [{ asset: "burst.webm", volume: 0 }] });
    for (const changed of [swapped, without, lettered, quiet]) expect(why(changed)).toBe("");
  });
  // Tags in an attribute's words aren't tags. Looked for with a search they took time by the square of its length: a file of 1 KB held
  // the Core up for eight seconds, and each play without its sound for seventeen.
  it.each(["<ss-sound ", "<img ", "<ss-video '", "url( ", "font:a;", "@font-face{src:url(a.ttf)}"])("takes no longer than there is of it: %s", (again) => {
    const html = `<p title="${again.repeat(200_000 / again.length)}">x</p><ss-sound name="chime"></ss-sound>`;
    const long = { ...doc, html, css: again.repeat(200_000 / again.length) } as typeof doc;
    for (let i = 0; i < 10; i++) {
      expect(withoutSoundTags(html)).toBe(html.slice(0, html.indexOf("<ss-sound name")));
      withAnimationFiles(long, new Map([["chime.ogg", "bell.ogg"]]));
      withoutAnimationFiles(long, (name) => name === "a.ttf");
      withAnimationFonts(long, () => ({ kind: "system", family: "Arial" }));
      animationFilesAndFonts(long);
    }
  });
  it("changes a tag wherever it is written, and nothing that only looks like one", () => {
    const silent = (html: string): string => withoutSoundTags(html);
    expect(silent('<p title="<ss-sound name=a>">x</p><SS-SOUND name="chime" > </ss-sound>y')).toBe('<p title="<ss-sound name=a>">x</p>y');
    expect(silent("<ss-video asset=\"a.webm\" volume = '1' loop></ss-video>")).toBe('<ss-video volume="0" asset="a.webm"  loop></ss-video>');
    const named = { ...doc, html: "<ss-sound at=1s name=chime></ss-sound>" } as typeof doc;
    expect(withAnimationFiles(named, new Map([["chime.ogg", "bell.ogg"]]))).toMatchObject({ html: '<ss-sound at=1s asset="bell.ogg"></ss-sound>' });
  });
});

it("reads the overlay feed's play and stop events", () => {
  const play = parseAnimationPlay({ id: "p1", animation: "marquee-follow", lane: "alerts", variables: { user: "mossy_owl" } });
  expect(play.ok && play.value).toEqual({
    ...{ id: "p1", animation: "marquee-follow", lane: "alerts", variables: { user: "mossy_owl" }, text: {}, durationMs: null },
    ...{ sound: null, test: false, countdownTo: null, document: null, first: false, together: false, tag: null },
  });
  // O-05: who started it, as plain text; anything else is refused.
  const reads = (more: object) => parseAnimationPlay({ id: "p1", animation: "marquee-follow", lane: "effects", ...more }).ok;
  expect(reads({ tag: { kind: "command", name: "tin_can_tom", what: "!hype" } })).toBe(true);
  expect(reads({ tag: { kind: "follow", name: "x", what: "y" } })).toBe(false);
  // The streamer's own animation travels whole; its id must be the one played.
  const document = read(html("<p>{user}</p>"));
  expect(reads({ animation: "test-card", document, first: true })).toBe(true);
  for (const bad of [
    { animation: "other-card", document },
    { durationMs: 500 },
    { text: { "small-line": "x" } },
    { animation: "Marquee Follow" },
    { lane: "music" },
  ])
    expect(reads(bad), JSON.stringify(bad)).toBe(false);
  expect(parseAnimationStop({ id: "p1" })).toEqual({ ok: true, value: "p1" });
});
