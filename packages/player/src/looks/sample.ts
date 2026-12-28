/**
 * One of a theme's things drawn on a page that isn't the overlay's, for a picture of the theme: the theme cards, the quick
 * edit screen, the setup wizard. It is the overlay's own drawing (page-look.ts), standing still, with words that are made up.
 */
import { overlayTheme, themeStyle, type PlayerTheme } from "@showsteward/protocol";
import type { RawProps } from "../widgets/types.js";
import { chatItem } from "../widgets/chat-items.js";
import { CHAT_DEFAULTS, chatSizeIsOwn, parseChatProps } from "../widgets/chat.js";
import type { ChatLine } from "../widgets/feed-events.js";
import { surfaceOf } from "../widgets/look.js";
import { partOfKind, themeHtml } from "../themes/index.js";
import type { ThemeKind } from "../themes/theme-html.js";
import { assetAddress, themeDrawn } from "./drawings.js";
import type { LookNow } from "./look-now.js";
import { createPageLook } from "./page-look.js";
import { createTeller } from "./teller.js";

/** What it says. What is left out is as it usually is. */
export type SampleNow = Pick<LookNow, "texts"> & Partial<LookNow>;

export interface SampleOptions {
  /** The address of the theme's picture. */
  readonly asset?: (id: string) => string;
  /** It moves as it does on stream: an alert comes in, and a chat line slides. */
  readonly moves?: boolean;
}
export interface Sample {
  draw(theme: PlayerTheme, now: SampleNow): void;
  /** A picture or a video of its own, where the theme has a place for one. */
  slot(name: string, element: HTMLElement): void;
  remove(): void;
}

const STILL_CSS = "*,::before,::after{animation:none!important;transition:none!important}";
/** An alert is on show from its way in until it is told to go; a still one has been there for a while. */
const ALERT = { lengthMs: 5_000, stays: true } as const;
const WAY = { inMs: 600, outMs: 600 } as const;

export function drawSample(container: HTMLElement, kind: ThemeKind, { asset = assetAddress, moves = false }: SampleOptions = {}): Sample {
  const alert = kind === "alert";
  const look = createPageLook(container, { played: alert ? "alert" : undefined, css: moves || alert ? "" : STILL_CSS });
  /** As it is drawn now. A colour that is being picked changes the style and nothing else, so an alert goes on as it was. */
  let drawn = "";
  let first = true;
  return {
    draw(theme, now) {
      const { size, exact, align, colour, ...said }: LookNow = {
        ...{ vars: {}, classes: [], newness: null, size: null, align: alert ? "center" : "left" },
        ...now,
      };
      const style = themeStyle(themeDrawn(theme), { part: partOfKind(kind), size, exact, align, colour }, asset);
      const words = JSON.stringify([theme.look, said]);
      if (words === drawn) return look.style(style);
      drawn = words;
      look.use(themeHtml(theme.look, kind));
      // As the overlay says it, but none of it is new.
      const told = createTeller().tell(
        { ...said, size, align },
        () => ({}),
        () => style,
      );
      const state = { ...told, pulse: [] };
      if (alert) {
        const comes = moves && first;
        look.play({ state, ...ALERT, ...(overlayTheme(theme.look).alertWay ?? WAY), at: comes ? 0 : ALERT.lengthMs / 2, held: !comes });
      } else look.show(state, first || !moves);
      first = false;
    },
    slot(name, element) {
      if (element.parentNode === look.element) return;
      element.slot = name;
      look.element.append(element);
    },
    remove: () => look.remove(),
  };
}

/** A line of chat for a picture of it. `key` tells it from the others. */
export type SampleLine = Pick<ChatLine, "name" | "userId" | "color" | "badges" | "fragments"> & { readonly key: string };

/** The chat box with these lines, as its settings say: null when they can't be read. */
export function chatSampleNow(theme: PlayerTheme, raw: RawProps, lines: readonly SampleLine[]): SampleNow | null {
  const props = parseChatProps(raw);
  if (!props.ok) return null;
  const { fontSize, align, newest, showBadges, showEmotes, nameColours } = props.value;
  const options = { showBadges, showEmotes, nameColours, surface: surfaceOf(themeDrawn(theme), "chat") };
  return {
    texts: {},
    size: chatSizeIsOwn(fontSize) ? fontSize / CHAT_DEFAULTS.fontSize : null,
    align,
    newest,
    lists: { message: lines.map(({ key, ...line }) => ({ ...chatItem({ ...line, id: key, action: false }, options), key })) },
  };
}
