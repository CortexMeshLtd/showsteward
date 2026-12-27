/**
 * A long list read a page at a time, as it is scrolled (S-M03, S-M04, S-M05 and favourites). No React
 * in it, so it is tested alone.
 *
 * - Only the pages in view are asked for, each once at a time.
 * - A late answer never replaces a newer one: an answer to an older question, from before a change of
 *   the streamer's own, or older than what is there, is dropped.
 * - When the library changes the rows stay where they are until their new ones come.
 */
export interface PageAnswer<T> {
  total: number;
  items: readonly T[];
}
export type AskPage<T> = (offset: number, limit: number) => Promise<PageAnswer<T>>;

export const PAGE_SIZE = 100;

export class PageStore<T> {
  private ask: AskPage<T> | null = null;
  /** Goes up with every new question (another filter, another playlist). */
  private question = 0;
  /** Goes up with every refresh: a page from before one is out of date. */
  private version = 0;
  private serial = 0;
  private rows: (T | undefined)[] = [];
  private known: number | null = null;
  private knownAt = 0;
  /** The question its rows belong to: the last one's stay until this one's first answer. */
  private rowsOf = -1;
  private readonly pages = new Map<number, { version: number; serial: number }>();
  private readonly asking = new Map<number, { question: number; serial: number }>();
  /** Answers asked for before this are from before a change of the streamer's own. */
  private floor = 0;
  private held = 0;
  private sending: Promise<unknown> = Promise.resolve();
  private last: { from: number; to: number } = { from: 0, to: 1 };
  private failed: unknown = null;
  private snap = 0;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly size = PAGE_SIZE) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  /** Goes up with every change, for useSyncExternalStore. */
  readonly snapshot = (): number => this.snap;

  /** How many there are; null before the first answer. */
  get total(): number | null {
    return this.known;
  }
  /** Why the last page asked for did not come, or null. */
  get error(): unknown {
    return this.failed;
  }
  /** The row at `index`, or undefined while it is being read. */
  at(index: number): T | undefined {
    return this.rows[index];
  }

  /** Another question: the rows on screen stay until its first answer. */
  reset(ask: AskPage<T>): void {
    this.ask = ask;
    this.question++;
    this.version++;
    this.failed = null;
    this.last = { from: 0, to: 1 };
    this.fetch();
  }

  /** The same question again: what it is about has changed, or the Core is back. */
  refresh(): void {
    if (!this.ask) return;
    this.version++;
    this.failed = null;
    this.fetch();
  }

  /** These are in view. */
  want(from: number, to: number): void {
    this.last = { from, to: Math.max(to, from + 1) };
    if (this.failed === null) this.fetch();
  }

  /**
   * A change of the streamer's own (a row moved or taken out): it shows at once, `send` tells the Core,
   * and then the list is read again. Nothing read from before it is shown after it. Changes are sent
   * one at a time, in the order they were made: each one's places count on the last being done.
   */
  async change(edit: (rows: (T | undefined)[]) => (T | undefined)[], send: () => Promise<unknown>): Promise<void> {
    this.rows = edit([...this.rows]);
    if (this.known !== null) this.known = this.rows.length;
    this.floor = this.serial;
    this.held++;
    this.tell();
    const mine = this.sending.then(send);
    this.sending = mine.catch(() => undefined);
    try {
      await mine;
    } finally {
      this.floor = this.serial;
      this.held--;
      if (this.held === 0) this.refresh();
    }
  }

  private fetch(): void {
    const { ask } = this;
    if (!ask || this.held > 0) return;
    const end = this.rowsOf === this.question && this.known !== null ? Math.max(1, Math.min(this.last.to, this.known)) : this.last.to;
    for (let page = Math.floor(this.last.from / this.size); page * this.size < end; page++) {
      if (this.asking.get(page)?.question === this.question) continue;
      const have = this.pages.get(page);
      if (this.rowsOf === this.question && have?.version === this.version) continue;
      this.read(ask, page);
    }
  }

  private read(ask: AskPage<T>, page: number): void {
    const { question, version } = this;
    const serial = ++this.serial;
    this.asking.set(page, { question, serial });
    const done = (): boolean => {
      if (this.asking.get(page)?.serial === serial) this.asking.delete(page);
      return question === this.question;
    };
    ask(page * this.size, this.size).then(
      (answer) => {
        if (!done()) return;
        if (serial > this.floor) this.take(page, { version, serial }, answer);
        // Something changed while it was on its way, or the view moved on.
        this.fetch();
      },
      (err: unknown) => {
        if (!done()) return;
        this.failed = err ?? new Error("no answer");
        this.tell();
      },
    );
  }

  private take(page: number, mark: { version: number; serial: number }, answer: PageAnswer<T>): void {
    if (this.rowsOf !== this.question) {
      this.rows = [];
      this.pages.clear();
      this.knownAt = 0;
      this.rowsOf = this.question;
    }
    if ((this.pages.get(page)?.serial ?? 0) > mark.serial) return;
    this.pages.set(page, mark);
    for (let i = 0; i < this.size; i++) this.rows[page * this.size + i] = answer.items[i];
    if (mark.serial > this.knownAt) {
      this.knownAt = mark.serial;
      this.known = answer.total;
    }
    this.rows.length = this.known ?? 0;
    this.failed = null;
    this.tell();
  }

  private tell(): void {
    this.snap++;
    for (const listener of [...this.listeners]) listener();
  }
}
