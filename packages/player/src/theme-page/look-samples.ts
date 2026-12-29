/** Made-up things for the looks on a theme page to show: how big each kind is there, and what it says as time goes by. */
import { SOUND_ALERT_BOX, type LookItem, type LookLists, type LookType, type LookValues } from "@showsteward/protocol/widget-look-rules";
import { lookItem as item } from "../looks/look-now.js";
import type { CardShown } from "./card-samples.js";

export type Now = Pick<LookValues, "texts" | "vars" | "classes" | "pieces" | "colours"> & { readonly lists?: LookLists };
type Box = readonly [number, number];
type Told = Exclude<LookType, "goal" | "counter" | "latest-follower" | "latest-donation" | "chat" | "alert" | CardShown>;

const event = (kind: string, name: string, amount: string, id: string): LookItem => item(id, { name, amount }, [kind], id);
const top = (kind: string, label: string, name: string, amount: string): LookItem => item(kind, { kind: label, name, amount }, [kind], `${name}\n${amount}`);
const names = (...all: readonly string[]) => all.map((text) => ({ text }));

/** How long the countdown runs, and the credits roll and rest, in seconds. */
const COUNTDOWN = 300;
const ROLL = 20;
const REST = 6;
const clock = (seconds: number): Now => ({
  texts: { label: "Back in", time: `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}` },
  vars: { "--percent": (seconds / COUNTDOWN) * 100, "--seconds": seconds },
  classes: seconds === 0 ? ["over"] : [],
});

const VIDEO = 12;
const REPLAY = 20;
const replay = (at: number): Now => ({
  texts: { at: `0:${String(at).padStart(2, "0")}`, length: `0:${REPLAY}` },
  vars: { "--share": at / REPLAY, "--wipe": 0.5 },
  classes: ["on-show"],
});

/** The wheel spins once in this many seconds, for five of them. */
const WHEEL_EVERY = 14;
const SPIN = 5;
const CHOICES = ["New hat", "Jump", "Nap", "Crate", "Coins", "Raid"] as const;
const SLICE = 360 / CHOICES.length;
/** In the middle of each choice in its turn. */
const turnOf = (spins: number): number => 1800 + ((360 - ((spins * 5 + 0.5) % CHOICES.length) * SLICE) % 360);
const wheelNow = (spins: number, turn: number, spinning: boolean): Now => {
  const on = (spins * 5) % CHOICES.length;
  return {
    texts: { label: "Pip spun", result: spinning ? "" : CHOICES[on]!, test: "" },
    vars: { "--turn": turn },
    classes: ["few", spinning ? "spinning" : "landed"],
    lists: {
      slice: CHOICES.map((choice, i) => ({
        ...item(String(i), { choice }, [i % 2 ? "between" : ["first", "second", "third"][i / 2]!, ...(!spinning && i === on ? ["won"] : [])]),
        vars: { "--share": 1 / CHOICES.length, "--start": i * SLICE, "--middle": (i + 0.5) * SLICE, "--end": (i + 1) * SLICE },
      })),
    },
  };
};
const landed = (spins: number): Now => wheelNow(spins, turnOf(spins), false);

const FLOAT = 6;
/** One that floats up the wall. `passed`: how many seconds ago it began. */
const emote = (i: number, passed = 0): LookItem => ({
  ...item(`emote-${i}`, { emote: "" }),
  turn: 1,
  lives: true,
  pieces: { emote: [{ text: ["🎉", "🎩", "💜", "⭐", "😂"][i % 5]!, emoji: true, alone: true }] },
  vars: { "--left": (i * 37) % 92, "--drift": ((i * 53) % 160) - 80, "--seconds": FLOAT, "--passed": passed, "--chance": ((i * 61) % 100) / 100 },
});
const combo = (people: number, going: boolean): LookItem => ({
  ...item("combo", { emote: "", name: "🎩", times: `×${people}`, people: `${people} people at once` }, going ? ["going"] : []),
  pieces: { emote: [{ text: "🎩", emoji: true, alone: true }] },
  vars: { "--people": people },
});

/** On a 1920 × 1080 stream, about as ShowSteward puts each there. */
export const SAMPLE_BOXES: Readonly<Record<Told, Box>> = {
  "event-list": [560, 440],
  leaderboard: [560, 460],
  "stream-tops": [600, 420],
  "now-playing": [860, 240],
  "next-stream": [980, 380],
  countdown: [480, 240],
  "text-label": [700, 210],
  "end-credits": [1920, 1080],
  "sound-alert": [SOUND_ALERT_BOX.width, 180],
  image: [360, 360],
  wheel: [1920, 1080],
  "emote-wall": [1920, 1080],
  sounds: [480, 302],
  "name-tag": [470, 180],
  replay: [1920, 1080],
};

export const SAMPLE_COVER = "cover";
export const SAMPLE_STARTS: Readonly<Record<Told, Now>> = {
  "event-list": {
    texts: { label: "Recent" },
    vars: {},
    classes: [],
    lists: {
      event: [
        event("follow", "mossy_owl", "followed", "e1"),
        event("sub", "alexplays", "7 months", "e2"),
        event("cheer", "tin_can_tom", "500 bits", "e3"),
        event("donation", "DeeDeeBricks", "£5.00", "e4"),
      ],
    },
  },
  leaderboard: {
    texts: { label: "Top Coins", nobody: "" },
    vars: {},
    classes: [],
    lists: {
      viewer: [
        item("1", { place: "1", name: "alexplays", amount: "12,400" }, ["first"]),
        item("2", { place: "2", name: "mossy_owl", amount: "9,150" }),
        item("3", { place: "3", name: "PixelWarden", amount: "7,020" }),
        item("4", { place: "4", name: "Kettle_Kat", amount: "3,300" }),
      ],
    },
  },
  "stream-tops": {
    texts: { label: "Top of the stream" },
    vars: {},
    classes: [],
    lists: {
      row: [
        top("top-cheerer", "Top cheerer", "tin_can_tom", "1,500 bits"),
        top("top-gifter", "Top gifter", "alexplays", "10 subs"),
        item("biggest-donation", { kind: "Biggest donation", name: "Be the first", amount: "" }, ["biggest-donation", "empty"], ""),
      ],
    },
  },
  "now-playing": {
    texts: { title: "Paper Lanterns", artist: "The Tea Towels", requested: "Requested by mossy_owl", cover: "" },
    pieces: { cover: [{ text: "", picture: SAMPLE_COVER, cover: true }] },
    vars: {},
    classes: ["artwork", "at-right"],
  },
  "next-stream": {
    texts: { label: "Next stream", when: "Friday 19:00", what: "Building a hat shop · Minecraft", title: "Building a hat shop", category: "Minecraft" },
    vars: {},
    classes: [],
  },
  countdown: clock(COUNTDOWN),
  "text-label": { texts: { label: "Tonight", text: "Building a hat shop" }, vars: {}, classes: ["on-card"] },
  // It just stays, as one that has been there for a moment.
  "sound-alert": {
    texts: { name: "tin_can_tom", sound: "#airhorn", line: "tin_can_tom played #airhorn" },
    vars: {},
    classes: ["on-show"],
    lists: { piece: [item("0", { words: "tin_can_tom" }, ["name"]), item("1", { words: " played " }), item("2", { words: "#airhorn" }, ["sound"])] },
  },
  image: {
    texts: { label: "The hat we want" },
    pieces: { picture: [{ text: "", picture: SAMPLE_COVER, alone: true }] },
    vars: {},
    classes: ["framed"],
  },
  wheel: landed(0),
  "emote-wall": { texts: {}, vars: { "--size": 110 }, classes: [], lists: { emote: [0, 1, 2, 3, 4].map((i) => emote(i, i)), combo: [] } },
  sounds: {
    texts: { name: "#airhorn", by: "tin_can_tom", still: "" },
    vars: { "--length": VIDEO, "--share": 0, "--at": 0 },
    classes: ["framed", "playing"],
  },
  "name-tag": { texts: { name: "Pip", verb: "used", what: "!hello" }, vars: {}, classes: ["command"] },
  replay: replay(0),
  "end-credits": {
    texts: { first: "Thank you for watching", last: "See you on Friday", time: "19:00 UK time" },
    vars: { "--length": ROLL, "--passed": 0, "--names": 8 },
    classes: ["rolling"],
    lists: {
      group: [
        { ...item("followers", { label: "New followers", names: "" }, ["followers"]), lines: { names: names("mossy_owl", "new_neighbour", "Peat_and_Moss") } },
        {
          ...item("subscribers", { label: "Subscribers", names: "" }, ["subscribers"]),
          lines: {
            names: [
              { text: "alexplays", detail: " · 14 months" },
              { text: "Rookwood", detail: " · 7 months" },
            ],
          },
        },
        { ...item("supporters", { label: "Donations and bits", names: "" }, ["supporters"]), lines: { names: names("DeeDeeBricks", "tin_can_tom") } },
        { ...item("mods", { label: "Looking after chat", names: "" }, ["mods"]), lines: { names: names("PixelWarden") } },
      ],
    },
  },
};

export interface Sayer {
  /** What a kind of widget says now; `pulse`: it has only just happened. */
  say(type: LookType, now: Partial<Now>, pulse?: boolean): void;
  listOf(type: LookType, name: string): readonly LookItem[];
  /** Only these numbers have changed. */
  vars(type: LookType, vars: Now["vars"]): void;
}

let events = 0;
const HAPPENED: Readonly<Record<string, readonly [string, string]>> = {
  follow: ["follow", "followed"],
  sub: ["sub", "3 months"],
  tip: ["donation", "£10.00"],
  raid: ["raid", "42 raiders"],
};
/** One of the page's made-up alerts, on the kinds that keep them. */
export function sampleEvent(looks: Sayer, kind: string, name: string): void {
  const said = HAPPENED[kind];
  if (!said) return;
  const [as, amount] = said;
  looks.say("event-list", { lists: { event: [event(as, name, amount, `new-${++events}`), ...looks.listOf("event-list", "event").slice(0, 4)] } });
  if (kind === "tip")
    looks.say("stream-tops", {
      lists: { row: looks.listOf("stream-tops", "row").map((r) => (r.key === "biggest-donation" ? top(r.key, "Biggest donation", name, amount) : r)) },
    });
}

/** The wheel turns on every frame, and slows down to where it lands. */
function spinWheel(looks: Sayer, spins: number): void {
  const from = performance.now();
  looks.say("wheel", wheelNow(spins, 0, true));
  const tick = (now: number): void => {
    const t = Math.max(0, now - from) / 1000 / SPIN;
    if (t >= 1) return looks.say("wheel", landed(spins));
    looks.vars("wheel", { "--turn": turnOf(spins) * (1 - (1 - t) ** 4) });
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/** What changes by itself. `second`: how many have gone by. */
export function sampleSecond(looks: Sayer, second: number): void {
  if (second % WHEEL_EVERY === 0) spinWheel(looks, second / WHEEL_EVERY);
  looks.say("replay", replay(second % (REPLAY + 1)));
  const played = second % (VIDEO + 2);
  if (played === 0 || played === VIDEO) looks.say("sounds", { classes: played === 0 ? ["framed", "playing"] : ["framed"] });
  // A combo goes by every so often: three people at once, then more.
  const burst = second % 16;
  looks.say("emote-wall", {
    lists: {
      emote: [...looks.listOf("emote-wall", "emote"), emote(second + 5)].slice(-FLOAT),
      combo: burst < 8 || burst > 12 ? [] : [combo(burst - 5, burst === 12)],
    },
  });

  looks.say("countdown", clock(COUNTDOWN - (second % (COUNTDOWN + 1))));
  const at = second % (ROLL + REST);
  if (at === ROLL) looks.say("end-credits", { classes: ["over"] });
  else if (at === 0) looks.say("end-credits", { classes: ["rolling"] });
}

/** A cover drawn here, as the page has no picture of one. */
export function sampleCover(): Promise<Blob | null> {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 160;
  const pen = canvas.getContext("2d");
  if (pen) {
    pen.fillStyle = "#2b3a67";
    pen.fillRect(0, 0, 160, 160);
    for (const [x, y, r, colour] of [
      [52, 60, 24, "#ffb347"],
      [104, 84, 30, "#ff7a59"],
      [66, 116, 18, "#ffd97a"],
    ] as const) {
      pen.fillStyle = colour;
      pen.beginPath();
      pen.arc(x, y, r, 0, 2 * Math.PI);
      pen.fill();
    }
  }
  return new Promise((done) => canvas.toBlob(done, "image/png"));
}
