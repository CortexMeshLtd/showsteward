/**
 * A theme page as anybody has it: opened from their disk in a browser of their own, with nothing of ShowSteward's there. What is on
 * its telly and its stickers is read from what is drawn: a colour is the colour of the words that are seen.
 */
import type { Page } from "@playwright/test";
import { ownFontAlias } from "../../../packages/protocol/src/index.js";
import { asBuilt, getsItsScript } from "./theme-files.js";
import type { World } from "./world.js";

/** What a scenario calls each thing, as the page has it. */
const KINDS: Readonly<Record<string, string>> = {
  "Alert card": "alert",
  Chat: "chat",
  "Goal bar": "goal",
  "Now playing": "now-playing",
  "Name tag": "name-tag",
  "Event list": "event-list",
  "End credits": "end-credits",
};

/** What a function that runs in the page needs to know of it. */
interface Style {
  color: string;
  backgroundColor: string;
  backgroundImage: string;
  fontFamily: string;
  animationName: string;
  transform: string;
}
interface El {
  innerText: string;
  className: string;
  hidden: boolean;
  dataset: Record<string, string>;
  shadowRoot: El | null;
  contentDocument: { body: El; getAnimations(): { playState: string }[] } | null;
  querySelector(selector: string): El | null;
  querySelectorAll(selector: string): Iterable<El>;
  matches(selector: string): boolean;
  getBoundingClientRect(): { x: number; y: number; width: number; height: number };
}
interface InPage {
  document: El & { getAnimations(): { playState: string }[]; fonts: Iterable<{ family: string; status: string }> };
  getComputedStyle: (el: El, pseudo?: string) => Style;
}

/** One of the things there, as it is drawn now. */
export interface Seen {
  /** It is HTML that came in the file, in a frame of its own. */
  readonly theirs: boolean;
  readonly words: string;
  /** Each piece of it that has words of its own. */
  readonly pieces: readonly { tag: string; className: string; words: string; colour: string; behind: string; font: string }[];
  /** The address and size of every picture drawn behind something. */
  readonly pictures: readonly string[];
  /** What brings it in or takes it away now, as the page has it. */
  readonly moves: string;
}

export class BrowsedPage {
  private constructor(
    readonly page: Page,
    private readonly world: World,
  ) {}

  /** It is there when all it is made of is: its picture and its fonts too. */
  static async open(world: World, name: string): Promise<BrowsedPage> {
    return new BrowsedPage(await world.windows.browse(await asBuilt(world, name)), world).drawn();
  }
  /** One that ShowSteward has written in the story. */
  static async openWritten(world: World, name: string): Promise<BrowsedPage> {
    const file = await (await world.disk()).find(name);
    await getsItsScript(file);
    return new BrowsedPage(await world.windows.browse(file), world).drawn();
  }
  /** F5: what the file is now, whoever has written in it since. */
  async refresh(): Promise<void> {
    await this.page.reload();
    await this.drawn();
  }
  private async drawn(): Promise<this> {
    await this.page.locator("html[data-ready]").waitFor();
    await this.world.moment();
    return this;
  }

  /** What is on the telly, or on the sheet of stickers. Null when there is none, or it isn't shown. */
  async seen(part: string, where: "telly" | "stickers"): Promise<Seen | null> {
    const kind = KINDS[part];
    if (!kind) throw new Error(`Say what "${part}" is on a theme page, in run/browsed-page.ts`);
    return this.page.evaluate(
      ({ kind, telly }) => {
        const { document, getComputedStyle } = globalThis as unknown as InPage;
        const places = [...document.querySelectorAll(telly ? ".screen .ov, .screen [data-kind]" : ".sticker")];
        // A kind that has no place of its own on the telly goes where the others do.
        const place = places.find((one) => one.dataset.kind === kind) ?? (telly ? document.querySelector("#ov-more") : null);
        const host = place && [...place.querySelectorAll(".lk")].find((one) => !one.hidden && one.getBoundingClientRect().width > 0);
        if (!place || !host) return null;
        const frame = host.querySelector("iframe");
        const body = frame ? frame.contentDocument!.body : host.querySelector(".ss-drawn")!.shadowRoot!.querySelector("body")!;
        const all = [body, ...body.querySelectorAll("*")];
        return {
          theirs: frame !== null,
          words: body.innerText,
          pieces: all
            .filter((one) => one.innerText?.trim())
            .map((one) => {
              const { color, backgroundColor, fontFamily } = getComputedStyle(one);
              const tag = (one as unknown as { localName: string }).localName;
              return { tag, className: one.className, words: one.innerText.trim(), colour: color, behind: backgroundColor, font: fontFamily };
            }),
          pictures: all
            .flatMap((one) => [undefined, "::before", "::after"].map((pseudo) => getComputedStyle(one, pseudo).backgroundImage))
            .filter((image) => image.includes("url(")),
          moves: getComputedStyle(host).animationName,
        };
      },
      { kind, telly: where === "telly" },
    );
  }
  /** Everything that the file's own HTML says on the telly, wherever it is there. */
  async saidOnTelly(): Promise<string> {
    return this.page.evaluate(() => {
      const { document } = globalThis as unknown as InPage;
      return [...document.querySelectorAll(".screen iframe")].map((frame) => frame.contentDocument?.body.innerText ?? "").join("\n");
    });
  }
  /** What the file's own HTML on the sheet is called, and what is drawn on each. */
  async stickers(): Promise<{ sticker: string; words: string }[]> {
    return this.page.evaluate(() => {
      const { document } = globalThis as unknown as InPage;
      return [...document.querySelectorAll(".spot")].map((spot) => ({
        sticker: spot.querySelector("h3")!.innerText,
        words: spot.querySelector("iframe")?.contentDocument?.body.innerText ?? "",
      }));
    });
  }
  /** How large the picture is that is drawn there: "640 × 360". One that is none has no size. */
  async sizeOf(picture: string): Promise<string> {
    return this.page.evaluate(async (css) => {
      const { Image } = globalThis as unknown as { Image: new () => { src: string; naturalWidth: number; naturalHeight: number; decode(): Promise<void> } };
      const image = new Image();
      image.src = /url\("([^"]+)"\)/.exec(css)![1]!;
      await image.decode().catch(() => undefined);
      return `${image.naturalWidth} × ${image.naturalHeight}`;
    }, picture);
  }
  /** The theme's own font is there, and what these words are in. */
  async inOwnFont({ pieces }: Seen): Promise<boolean> {
    const own = ownFontAlias("own");
    const there = await this.page.evaluate((family) => {
      const { document } = globalThis as unknown as InPage;
      return [...document.fonts].some((font) => font.family.replaceAll('"', "") === family && font.status === "loaded");
    }, own);
    return there && pieces.some(({ font }) => font.includes(own));
  }

  /** Everything on the telly and the sheet that can be told apart: its words, where it is, and what is moving. */
  private async picture(part: string): Promise<string> {
    const [seen, moving] = await Promise.all([
      this.seen(part, "telly"),
      this.page.evaluate(() => {
        const { document } = globalThis as unknown as InPage;
        // The file's own HTML is drawn in frames, and moves by itself in each.
        const drawn = [document, ...[...document.querySelectorAll("iframe")].flatMap((frame) => frame.contentDocument ?? [])];
        return drawn.flatMap((one) => one.getAnimations()).filter(({ playState }) => playState === "running").length;
      }),
    ]);
    return JSON.stringify({ words: seen?.words, moves: seen?.moves, moving });
  }
  /** Whether this has changed or moved by itself in twelve seconds: the page's chat talks and its alerts come within that. */
  async movesByItself(part: string): Promise<boolean> {
    const before = await this.picture(part);
    await this.world.time.advance(12_000);
    const after = await this.picture(part);
    return before !== after || !after.includes('"moving":0');
  }
}
