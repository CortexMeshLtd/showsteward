/**
 * Twitch's picture servers: every address of theirs answers with a picture that keeps its own address inside it,
 * so a scenario can tell which one is drawn. Only in a story that looks at them: in any other, a line has its words.
 */
const CDN = "https://static-cdn.jtvnw.net";
/** Twitch's own emotes that scenarios use, with their pictures' numbers. Any other word is a word. */
export const EMOTE_NUMBERS: ReadonlyMap<string, string> = new Map([
  ["LUL", "425618"],
  ["Kappa", "25"],
  ["HeyGuys", "30259"],
  // My channel's and others'.
  ...["creepHug", "lurkWave", "slowPoke", "hypeTrain", "botBeep", "theirHype", "oneBlock", "twoBlock", "treeBlock", "fourB", "fiveB"].map(
    (name, i) => [name, String(5_001 + i)] as const,
  ),
]);
/** One see-through dot. What comes after its end is left alone by whatever draws it. */
const DOT = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

const badge = (whose: string, set_id: string, title: string): Record<string, unknown> => ({
  set_id,
  // A subscriber's first badge is "0" on Twitch.
  versions: ["0", "1"].map((id) => ({
    id,
    title,
    ...Object.fromEntries(["1x", "2x", "4x"].map((size) => [`image_url_${size}`, `${CDN}/badges/v1/${whose}-${set_id}/${size}`])),
  })),
});
const scales = (kind: string): Record<string, string> =>
  Object.fromEntries(["1", "1.5", "2", "3", "4"].map((scale) => [scale, `https://d3aqoihi2n8ty8.cloudfront.net/actions/cheer/${kind}/100/${scale}.gif`]));

export const BADGES = {
  global: [badge("twitch", "moderator", "Moderator"), badge("twitch", "vip", "VIP"), badge("twitch", "subscriber", "Subscriber")],
  mine: [badge("mine", "subscriber", "3-Month Subscriber")],
};
export const CHEERMOTES = [
  {
    prefix: "Cheer",
    tiers: [
      {
        ...{ min_bits: 100, id: "100", color: "#9c3ee8", can_cheer: true, show_in_bits_card: true },
        images: Object.fromEntries(["dark", "light"].map((theme) => [theme, { animated: scales(`${theme}/animated`), static: scales(`${theme}/static`) }])),
      },
    ],
  },
];

/** The same dot, twice, one after the other for ever. */
const MOVING = Buffer.from(
  [
    "47494638396101000100800000000000ffffff",
    "21ff0b4e45545343415045322e300301000000",
    "21f904000a0000002c0000000001000100000201440021f904000a0000002c00000000010001000002014400",
    "3b",
  ].join(""),
  "hex",
);
export const isMoving = (picture: Buffer): boolean => picture.subarray(0, MOVING.length).equals(MOVING);
/** More than HTML of the streamer's own is handed. */
const FAR_TOO_BIG = 2 * 1024 * 1024;
/** What Twitch has at an address of one emote: a moving one stands still at its "static" address. */
const EMOTES: Readonly<Record<string, (url: string) => Buffer | null>> = {
  "never arrives": () => null,
  "is a moving one": (url) => (url.includes("/static/") ? DOT : MOVING),
  "is far too big": () => Buffer.concat([DOT, Buffer.alloc(FAR_TOO_BIG)]),
};

export class TwitchPictures {
  away = false;
  /** Every address that was asked for. */
  readonly asked: string[] = [];
  private readonly emotes = new Map<string, (url: string) => Buffer | null>();
  isSo(number: string, is: string): void {
    const has = EMOTES[is];
    if (!has)
      throw new Error(
        `A picture of an emote "arrives", "hasn't arrived yet" or ${Object.keys(EMOTES)
          .map((one) => `"${one}"`)
          .join(", ")}`,
      );
    this.emotes.set(number, has);
  }
  readonly fetch = (url: string): Promise<string | null> => {
    this.asked.push(url);
    const [, number = ""] = /\/emoticons\/v2\/([^/]+)\//.exec(url) ?? [];
    const has = this.emotes.get(number);
    const picture = this.away ? null : has ? has(url) : DOT;
    return Promise.resolve(picture && `data:image/gif;base64,${Buffer.concat([picture, Buffer.from(url)]).toString("base64")}`);
  };
}
/** The number Twitch has one of its emotes by. */
export function emoteNumber(name: string): string {
  const number = EMOTE_NUMBERS.get(name);
  if (!number) throw new Error(`Twitch has no emote "${name}" in a scenario`);
  return number;
}
/** Where a picture that is drawn came from. */
export function cameFrom(drawn: string): string {
  const [, data = ""] = drawn.split("base64,");
  return Buffer.from(data, "base64").subarray(DOT.length).toString();
}
