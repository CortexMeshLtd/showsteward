/**
 * A closed frame this page may reach into, for HTML that isn't ShowSteward's own and that has a live thing of the page's in
 * it: an animation (decision 92), or the video of a sound or a replay (decision 96).
 *
 * Nothing in it can run a script, not even one of ShowSteward's: its sandbox says so, and so does its page's policy, which also
 * lets nothing be asked for but what is named here. It is this page's origin only so that this page can write the words and
 * put the video in it, as an exported theme page's frames are (../theme-page/widget-looks.ts).
 */
export interface ClosedFrame {
  readonly doc: Document;
  /** The frame's own window. Its clocks never go off, as it may run nothing. */
  readonly win: Window & typeof globalThis;
}

export function closedFrameElement(outside: Document, className: string): HTMLIFrameElement {
  const frame = outside.createElement("iframe");
  frame.className = className;
  frame.setAttribute("sandbox", "allow-same-origin");
  frame.setAttribute("referrerpolicy", "no-referrer");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  return frame;
}

export interface MayLoad {
  readonly pictures: string;
  readonly media: string;
  readonly fonts: string;
}

/** Its page, once the frame is in the document. Loads only from these places, each as CSP writes it. */
export function openClosedFrame(frame: HTMLIFrameElement, { pictures, media, fonts }: MayLoad): ClosedFrame {
  const doc = frame.contentDocument!;
  doc.open();
  doc.write(
    `<!DOCTYPE html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src ${pictures}; media-src ${media}; font-src ${fonts}; base-uri 'none'; form-action 'none'">`,
  );
  doc.close();
  return { doc, win: frame.contentWindow as Window & typeof globalThis };
}

const CLOCKS: ReadonlySet<PropertyKey> = new Set(["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"]);
/** The frame's window with this page's clocks in it. */
export function withClocksOf(inside: Window & typeof globalThis, outside: Window): Window & typeof globalThis {
  return new Proxy(inside, {
    get(_inside, name) {
      const from: Window = CLOCKS.has(name) ? outside : inside;
      const value = Reflect.get(from, name, from) as unknown;
      // A class has a capital letter, and is no method of the window's.
      return typeof value === "function" && !/^[A-Z]/.test(String(name)) ? (value.bind(from) as unknown) : value;
    },
  });
}

/**
 * Moves an element of the page's own, a video, to another place. Between two documents a browser loads it again from the
 * start (its sound stays joined to the page's), so it goes back to where it was, and plays on if it was playing.
 */
export function movingLive(element: HTMLElement, move: () => void): void {
  const from = element.ownerDocument;
  const media = "currentTime" in element ? (element as HTMLMediaElement) : null;
  const at = media?.currentTime ?? 0;
  const played = media !== null && !media.paused;
  move();
  if (!media || element.ownerDocument === from) return;
  if (at > 0) media.currentTime = at;
  // One that can't be played says so itself, to whoever has it play.
  if (played) media.play().catch(() => undefined);
}
