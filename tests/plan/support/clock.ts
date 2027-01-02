/**
 * The pretend clock of a whole test copy, for what really takes time in the app: an advert in ten seconds, the 20 seconds
 * between two questions, a line written down a moment later. `useApp({ clock: true })` gives the group one as `g.clock`.
 *
 * Time runs as usual until a test says `await g.clock.forward(20_000)`. Then the Core's timers (support/clock-preload.cjs), the
 * windows' and the overlay's (Playwright's own clock) all move on by that much, each running what falls due on the way.
 * For what is held down, `await g.clock.stop(page)` stops a window's time: it then passes only as the test says.
 * `useApp({ clock: "window" })` is for what the window program itself times (how soon after a press a site may open something): then only
 * that program's time moves.
 * What it doesn't move: CSS animations and sound. Those are waited for by what they show (support/settle.ts).
 */
import { randomUUID } from "node:crypto";
import { connect } from "node:net";
import path from "node:path";
import { tmpdir } from "node:os";
import { type BrowserContext, type Page } from "@playwright/test";

const PRELOAD = path.join(import.meta.dirname, "clock-preload.cjs");
/** No further at once than any two parts of the app may go without hearing from each other. */
const STEP_MS = 5_000;

export class PretendClock {
  private readonly pipe = process.platform === "win32" ? `\\\\.\\pipe\\showsteward-plan-clock-${randomUUID()}` : path.join(tmpdir(), `ss-${randomUUID()}.sock`);
  private readonly contexts = new Set<BrowserContext>();
  /** How far the copy's time is ahead of the real one. */
  private ahead: number;

  /**
   * A number: the time it is when the copy starts, for what a line says of dates (`nextNoon()`: midnight never comes in the middle).
   * "window": it is the window program's own time.
   */
  constructor(private readonly of: number | "copy" | "window" = "copy") {
    this.ahead = typeof of === "number" ? Math.round(of - Date.now()) : 0;
  }

  /** What the copy is started with. After a restart it is as late as it was. */
  get env(): Record<string, string> {
    return { SHOWSTEWARD_PLAN_CLOCK: this.pipe, SHOWSTEWARD_PLAN_CLOCK_AHEAD: String(this.ahead), SHOWSTEWARD_PLAN_CLOCK_OF: String(this.of) };
  }
  get args(): string[] {
    return ["-r", PRELOAD];
  }

  /** Its pages follow this clock. Before they open: a page reads its clock as it loads. A Core that runs already may be ahead. */
  async follow(context: BrowserContext): Promise<void> {
    if (this.of === "window") return;
    await context.clock.install(this.ahead ? { time: this.now() } : {});
    this.contexts.add(context);
    context.once("close", () => this.contexts.delete(context));
  }

  /** The time it is in the copy, for what a test makes up "a minute ago". */
  now(): number {
    return Date.now() + this.ahead;
  }

  /**
   * The Core's time stands still until it is let go, and then catches up: what must be done before some time of the app's is over (pressing
   * Stop while it listens for five seconds), or looked at while it is on show, can take as long as it likes. The windows' and the overlay's
   * own time goes on, and so do the Core's waits of up to `brisk` ms, which only put something off for a turn. `forward` still moves it.
   * `const letGo = await g.clock.hold(); … await letGo();`
   */
  async hold(brisk = 50): Promise<() => Promise<void>> {
    await this.core(`hold ${brisk}`);
    return () => this.letGo();
  }
  /** Lets it go, if it is held: for what clears up after a line that failed. */
  letGo(): Promise<void> {
    return this.core("go");
  }

  /** Moves the whole copy on by this much. */
  async forward(ms: number): Promise<void> {
    for (let left = ms; left > 0; left -= STEP_MS) {
      const step = Math.min(left, STEP_MS);
      await this.core(String(step));
      await Promise.all([...this.contexts].map((context) => context.clock.runFor(step)));
      this.ahead += step;
    }
  }

  /**
   * Stops the time of the app's windows (the Core's goes on), so a button is held down for exactly as long as the test says, however
   * slow the computer: `const held = await g.clock.stop(page); … await held.pass(900); … await held.goOn();`.
   */
  async stop(page: Page): Promise<{ pass(ms: number): Promise<void>; goOn(): Promise<void> }> {
    const { clock } = page.context();
    // It can only be stopped at a time still to come: a little ahead, and further on a computer that takes longer than that to say so.
    for (let margin = 250; ; margin *= 2) {
      try {
        await clock.pauseAt((await page.evaluate(() => Date.now())) + margin);
        break;
      } catch (error) {
        if (margin > 10_000) throw error;
      }
    }
    return {
      pass: (ms) => clock.runFor(ms),
      goOn: async () => {
        await clock.setSystemTime(this.now());
        await clock.resume();
      },
    };
  }

  /**
   * What a page shows for a while (an alert on the overlay) stays for as long as it is looked at, however slow the computer: the page's
   * time stands still until `look` is done, and then goes on.
   */
  async standing<T>(page: Page, look: (time: { pass(ms: number): Promise<void> }) => Promise<T>): Promise<T> {
    const time = await this.stop(page);
    try {
      return await look(time);
    } finally {
      await time.goOn();
    }
  }

  private core(order: string): Promise<void> {
    return new Promise((resolve, reject) => {
      let said = "";
      const socket = connect(this.pipe, () => socket.write(`${order}\n`));
      socket.setEncoding("utf8");
      // Answered, not closed: closing a pipe takes Windows longer than all the rest.
      socket.on("data", (part) => {
        said += String(part);
        if (said === "ok\n") resolve();
      });
      socket.on("error", (error) =>
        reject(new Error("The app has no pretend clock: is it running, and the group made with { clock: true }?", { cause: error })),
      );
      socket.on("close", () => (said === "ok\n" ? resolve() : reject(new Error(`The app's clock did not move: ${said || "it ended"}`))));
    });
  }
}
