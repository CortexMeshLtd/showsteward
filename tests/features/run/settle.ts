/** Run in every page before its own code: how a scenario knows the page has drawn everything it has been told. */
export function inPage(): void {
  interface Global {
    showstewardSaid?: number;
    showstewardRest: () => Promise<number>;
    showstewardFrames: { pretend: () => void };
    addEventListener: (what: string, heard: () => void, first: boolean) => void;
    requestAnimationFrame: (run: (now: number) => void) => number;
    cancelAnimationFrame: (id: number) => void;
    performance: { now: () => number };
    CSSTransition: new () => object;
    CSSAnimation: new () => object;
    MutationObserver: new (seen: () => void) => { observe: (of: unknown, what: object) => void };
    MessageChannel: new () => { port1: { onmessage: (() => void) | null }; port2: { postMessage: (of: null) => void } };
    document: {
      fonts: { ready: Promise<unknown> };
      getAnimations: () => (object & { finish: () => void; effect: { getComputedTiming: () => { endTime: number } } | null })[];
    };
  }
  const page = globalThis as unknown as Global;
  const frame = page.requestAnimationFrame.bind(globalThis);
  const cancel = page.cancelAnimationFrame.bind(globalThis);
  /** The frames the page has asked for and not had. */
  const asked = new Set<number>();
  // The pretend clock would hold frames back too. They are real, and told the pretend time.
  page.showstewardFrames = {
    pretend: () => {
      page.requestAnimationFrame = (run) => {
        const id = frame(() => {
          asked.delete(id);
          run(page.performance.now());
        });
        asked.add(id);
        return id;
      };
      page.cancelAnimationFrame = (id) => {
        asked.delete(id);
        cancel(id);
      };
    },
  };
  let drawnAt = -1;
  let changed = true;
  new page.MutationObserver(() => (changed = true)).observe(page.document, { subtree: true, childList: true, attributes: true, characterData: true });
  for (const moved of ["resize", "scroll", "focus"]) page.addEventListener(moved, () => (changed = true), true);
  const { port1, port2 } = new page.MessageChannel();
  // Asked twice at once, as when one window opens another: each has its own turn.
  const waiting: (() => void)[] = [];
  port1.onmessage = () => waiting.shift()?.();
  /** Everything that was waiting for its turn has had it: React draws in turns like these. */
  const turn = (): Promise<void> =>
    new Promise((resolve) => {
      waiting.push(resolve);
      port2.postMessage(null);
    });
  const drawn = (): Promise<void> => new Promise((resolve) => frame(() => frame(() => resolve())));
  page.showstewardRest = async () => {
    // Its time has moved, and it draws in a frame it is still waiting for: a wheel that turns.
    const now = page.performance.now();
    if (asked.size > 0 && now !== drawnAt) await drawn();
    drawnAt = now;
    // Something that moves for ever, drawn afresh in each frame, is as much at rest as it gets.
    for (let looks = 0, quiet = 0; looks < 20 && quiet < 2; looks++) {
      const said = page.showstewardSaid;
      const before = changed;
      changed = false;
      for (let i = 0; i < 3; i++) await turn();
      // A font it has begun to read, it draws with as soon as it has it.
      await page.document.fonts.ready;
      for (const moving of page.document.getAnimations())
        if ((moving instanceof page.CSSTransition || moving instanceof page.CSSAnimation) && Number.isFinite(moving.effect?.getComputedTiming().endTime))
          moving.finish();
      if (before || changed) await drawn();
      quiet = before || changed || page.showstewardSaid !== said ? 0 : quiet + 1;
    }
    return page.showstewardSaid ?? 0;
  };
}
