/**
 * The pre-show check (D-41, D-43, S-39; decision record 55): one press says ready, or what isn't.
 *
 * - looks.ts looks at each kind of thing and words its lines; all at once, each with its own time limit, so
 *   nothing that doesn't answer holds up the rest.
 * - Its lines stay true after it: once a second, what they go by is compared with what it was, and a kind that
 *   changed is looked at again without listening. After PRESHOW_STALE_MS it no longer says that all is ready.
 * - It changes nothing by itself. Only a line's own button does (`fix`).
 */
import {
  PRESHOW_KINDS,
  PRESHOW_LISTEN_AGAIN_MS,
  PRESHOW_LISTEN_MS,
  PRESHOW_LIMITS,
  PRESHOW_STALE_MS,
  type PreshowCheck,
  type PreshowKind,
  type PreshowLevel,
  type PreshowLine,
  type PreshowResult,
  type PreshowSettings,
  type PreshowState,
  type Show,
} from "@showsteward/protocol";
import { systemSchedule, type Clock, type Logger, type Schedule } from "../ports/index.js";
import { unsavedWords, type Settings } from "../settings/index.js";
import { showsArea } from "../shows/index.js";
import type { StreamStatus } from "../stream-status/index.js";
import { preshowArea } from "./area.js";
import { barLevel, createHearing } from "./hearing.js";
import { createLooks, unfinishedLook, waitingLook, type Look, type PreshowParts } from "./looks.js";
import { createMicrophone, type Microphone, type Reading } from "./microphone.js";
import { createReminders } from "./reminders.js";

export interface PreshowDeps {
  settings: Pick<Settings, "get" | "set" | "subscribe">;
  parts: PreshowParts;
  /** Reminders and the check are over with the stream they were for. */
  stream: Pick<StreamStatus, "state" | "last" | "subscribe">;
  clock: Clock;
  logger: Logger;
  schedule?: Schedule;
}

export interface Preshow {
  /** Follows OBS, the stream and its own settings. Settings must be open. Returns a function that stops it. */
  start(): () => void;
  state(): PreshowState;
  /** Called after every change. Returns an unsubscribe function. */
  subscribe(listener: (state: PreshowState) => void): () => void;
  /** The microphone's level, while something listens. */
  onLevel(listener: (level: PreshowLevel) => void): () => void;
  /**
   * Looks at everything, for this show (null: none, so no scenes). Resolves when it is done, or stopped.
   * Never rejects: what can't be looked at is a line that says so. While one runs for the same show, its answer is
   * this one's too; one for another show is stopped.
   * `starting`: the show is being started, so a microphone heard a moment ago needn't be heard again.
   */
  run(show: Show | null, how?: { starting?: boolean }): Promise<PreshowCheck>;
  /** The show was started although something was said. Scenes without the overlay or the music are not asked about again. */
  startedAnyway(showId: string): void;
  /** The same for the picked show, without waiting for it. */
  check(): PreshowResult;
  stop(): PreshowResult;
  fix(line: string): Promise<PreshowResult>;
  tick(id: string, on: boolean): Promise<PreshowResult>;
  saveSettings(settings: PreshowSettings): Promise<PreshowResult>;
  listen(on: boolean, listener: string): PreshowResult;
  /** The microphone S-39 chose, for the warning that it has gone silent (decision record 58). */
  readonly microphone: Pick<Microphone, "name" | "listen">;
}

/** What a kind has to answer in; listening comes on top. */
const LOOK_MS = 8_000;
const FIX_MS = 15_000;
/** The same for a button that reads and changes every scene in OBS. With LOOK_MS after it, under the bridge's own limit (LONG_BRIDGE_REQUESTS). */
const SLOW_FIX_MS = 45_000;
const WATCH_MS = 1_000;
/** OBS sends 20 levels a second; a bar needs half of them. */
const LEVEL_EVERY_MS = 90;
/** A window that hasn't asked again for this long has gone. */
const LISTENER_GONE_MS = 2.5 * PRESHOW_LISTEN_AGAIN_MS;

/** The check there is: running, or made. */
interface Made {
  phase: PreshowCheck["phase"];
  at: number;
  show: Show | null;
  stale: boolean;
  looks: Map<PreshowKind, Look[]>;
}

const reasonOf = (err: unknown): string => (err instanceof Error && err.message ? err.message : "Something went wrong.").slice(0, 300);

export function createPreshow(deps: PreshowDeps): Preshow {
  const { settings, parts } = deps;
  const log = deps.logger.child("preshow");
  const schedule = deps.schedule ?? systemSchedule;
  const now = (): number => deps.clock.now().getTime();
  const listeners = new Set<(state: PreshowState) => void>();
  const levelListeners = new Set<(level: PreshowLevel) => void>();

  let started = false;
  let last: Made | null = null;
  let running: { made: Made; check: Promise<PreshowCheck> } | null = null;
  /** The kinds being looked at now. */
  const looking = new Map<PreshowKind, AbortController>();
  /** What each kind's lines went by. */
  const glances = new Map<PreshowKind, string>();
  const fixing = new Map<string, Promise<PreshowResult>>();
  let cancelWatch: (() => void) | null = null;

  const saved = (): PreshowSettings => settings.get(preshowArea);
  const microphone = createMicrophone({
    obs: parts.obs,
    chosen: () => saved().microphone,
    renamed: (name) =>
      void settings
        .set(preshowArea, { ...saved(), microphone: name })
        .catch((err: unknown) => log.warn("could not save the microphone's new name", { error: err })),
    onChange: () => emit(),
    logger: deps.logger,
  });
  const reminders = createReminders({ settings, stream: deps.stream, clock: deps.clock, schedule, onChange: () => emit(), onStreamOver: forget });
  const looks = createLooks({
    parts,
    microphone,
    settings: saved,
    leftOut: reminders.leftOut,
    // As it is now: a scene put right in the show is seen at once.
    show: () => last && (settings.get(showsArea).shows.find((show) => show.id === last?.show?.id) ?? last.show),
    schedule,
    now,
    onReading: (reading, heard) => tell(reading, heard),
  });

  // ---------------------------------------------------------------- what windows see

  /** In S-39's order. OBS away is the same line for each kind that needs OBS: the first is kept. */
  const looksOf = (made: Made): Look[] => {
    const all = PRESHOW_KINDS.flatMap((kind) => made.looks.get(kind) ?? []);
    return all.filter((line, i) => all.findIndex((other) => other.id === line.id) === i).slice(0, PRESHOW_LIMITS.lines);
  };
  const publicLine = ({ id, kind, level, title, detail, fix }: Look): PreshowLine => ({ id, kind, level, title, detail, fix });
  const checkOf = (made: Made): PreshowCheck => ({
    phase: made.phase,
    at: made.at,
    show: made.show?.id ?? null,
    lines: looksOf(made).map(publicLine),
    ...(made.stale ? { stale: true } : {}),
  });

  const state = (): PreshowState => ({
    settings: saved(),
    ticked: reminders.ticked(),
    check: last && checkOf(last),
    microphones: [...microphone.list()],
    found: microphone.found(),
    mixed: mixedMic()?.status.from ?? null,
  });
  const yes = (): PreshowResult => ({ ok: true, state: state() });
  const no = (reason: string): PreshowResult => ({ ok: false, state: state(), reason: reason.slice(0, 300) });

  function emit(): void {
    if (!started) return;
    const current = state();
    for (const listener of [...listeners]) listener(current);
  }

  // ---------------------------------------------------------------- how loud the microphone is

  /** While the mixer has the microphone, it is the one that is heard: OBS's own is muted for it. */
  const mixedMic = () => (parts.mixer?.carrying() ? parts.mixer.sound("mic") : null);
  const micName = (): string | null => mixedMic()?.status.from ?? microphone.name();

  let toldAt = 0;
  function tell({ peak }: Reading, heard: boolean): void {
    const at = now();
    if (at - toldAt < LEVEL_EVERY_MS && at >= toldAt) return;
    toldAt = at;
    const name = microphone.name();
    const mixed = mixedMic();
    const level: PreshowLevel = { level: barLevel(peak), muted: mixed ? mixed.muted : name !== null && microphone.sound(name).muted === true, heard };
    for (const listener of [...levelListeners]) listener(level);
  }

  /** S-39's meter: the windows that watch it, each until it says so or stops asking. */
  const watching = new Map<string, () => void>();
  let closeMeter: (() => void) | null = null;
  function openMeter(): void {
    let name = micName();
    let hearing = createHearing();
    const onReading = (reading: Reading): void => {
      if (micName() !== name) {
        name = micName();
        hearing = createHearing();
      }
      const heard = hearing.add(reading.peakIn);
      // The check's own listening tells the level meanwhile.
      if (!looking.has("microphone")) tell(reading, heard);
    };
    // OBS's level says nothing while the mixer has the microphone, and the mixer's nothing while it hasn't.
    const off = [
      microphone.listen((reading) => {
        if (!mixedMic()) onReading(reading);
      }),
      parts.mixer?.listen(({ mic = 0 }) => {
        if (mixedMic()) onReading({ peak: mic, peakIn: mic });
      }),
    ];
    closeMeter = () => off.forEach((stop) => stop?.());
  }
  function leave(listener: string): void {
    watching.get(listener)?.();
    watching.delete(listener);
    if (watching.size > 0) return;
    closeMeter?.();
    closeMeter = null;
  }

  // ---------------------------------------------------------------- looking

  function put(kind: PreshowKind, lines: Look[]): void {
    if (!last) return;
    last.looks.set(kind, lines);
    emit();
  }

  /**
   * `fully`: ask everything, and listen (`starting`: unless it was heard a moment ago). Its lines are in place when
   * this resolves, unless a later look at the same kind took over.
   */
  async function lookAt(kind: PreshowKind, fully: boolean, starting = false): Promise<void> {
    looking.get(kind)?.abort();
    const mine = new AbortController();
    looking.set(kind, mine);
    glances.set(kind, looks.glance(kind));
    let cancelLimit: (() => void) | undefined;
    const late = new Promise<Look[]>((resolve) => {
      cancelLimit = schedule(() => resolve([unfinishedLook(kind, "late")]), LOOK_MS + (fully && kind === "microphone" ? PRESHOW_LISTEN_MS : 0));
    });
    const stopped = new Promise<Look[]>((resolve) => mine.signal.addEventListener("abort", () => resolve([unfinishedLook(kind, "stopped")]), { once: true }));
    const say = (lines: Look[]): void => {
      if (looking.get(kind) === mine) put(kind, lines);
    };
    const answer = looks.look(kind, { fully, starting, say, signal: mine.signal }).catch((err: unknown): Look[] => {
      log.debug("a look of the pre-show check failed", { kind, error: err });
      return [unfinishedLook(kind, { reason: reasonOf(err) })];
    });
    const lines = await Promise.race([answer, late, stopped]);
    cancelLimit?.();
    if (looking.get(kind) !== mine) return;
    looking.delete(kind);
    put(kind, lines);
    // One that came too late stops listening.
    mine.abort();
  }

  function run(show: Show | null, { starting = false } = {}): Promise<PreshowCheck> {
    if (running && running.made.show?.id === show?.id) return running.check;
    for (const abort of looking.values()) abort.abort();
    looking.clear();
    const mine: Made = { phase: "running", at: now(), show, stale: false, looks: new Map() };
    last = mine;
    const kinds = looks.kinds();
    for (const kind of kinds) mine.looks.set(kind, [waitingLook(kind)]);
    emit();
    const check = Promise.all(kinds.map((kind) => lookAt(kind, true, starting))).then((): PreshowCheck => {
      mine.phase = "done";
      mine.at = now();
      // Forgotten while it ran, as the last stream was over, or stopped for another show: whoever asked still gets an answer, without lines that wait for ever.
      for (const [kind, lines] of mine.looks)
        if (lines.some((l) => l.level === "waiting" || l.level === "listening")) mine.looks.set(kind, [unfinishedLook(kind, "stopped")]);
      if (running?.made === mine) {
        running = null;
        watch();
        emit();
      }
      return checkOf(mine);
    });
    running = { made: mine, check };
    return check;
  }

  /** Once a second while there is a check: what changed since is looked at again, quietly. */
  function watch(): void {
    cancelWatch?.();
    cancelWatch = null;
    if (!last || !started) return;
    cancelWatch = schedule(() => {
      cancelWatch = null;
      if (last && !running) {
        if (!last.stale && now() - last.at >= PRESHOW_STALE_MS) {
          last.stale = true;
          emit();
        }
        const kinds = looks.kinds();
        for (const kind of [...last.looks.keys()])
          if (!kinds.includes(kind)) {
            last.looks.delete(kind);
            glances.delete(kind);
            looking.get(kind)?.abort();
            looking.delete(kind);
            emit();
          }
        for (const kind of kinds) if (!looking.has(kind) && glances.get(kind) !== looks.glance(kind)) void lookAt(kind, false);
      }
      watch();
    }, WATCH_MS);
  }

  function forget(): void {
    for (const abort of looking.values()) abort.abort();
    looking.clear();
    glances.clear();
    last = null;
    emit();
  }

  const picked = (): Show | null => {
    const { shows, picked: id } = settings.get(showsArea);
    return shows.find((show) => show.id === id) ?? null;
  };

  async function fix(id: string): Promise<PreshowResult> {
    const line = last && looksOf(last).find((l) => l.id === id);
    if (!line) return no("That line has gone. Check again.");
    if (!line.run) return no("ShowSteward can't do that one from here.");
    let cancelLimit: (() => void) | undefined;
    try {
      const late = new Promise(
        (_, reject) => (cancelLimit = schedule(() => reject(new Error("It took too long to answer. Try again.")), line.slow ? SLOW_FIX_MS : FIX_MS)),
      );
      await Promise.race([Promise.resolve(line.run()), late]);
    } catch (err) {
      return no(reasonOf(err));
    } finally {
      cancelLimit?.();
    }
    if (!last) return yes();
    const again = lookAt(line.kind, true);
    // Listening takes seconds, and shows itself; the rest is in the answer.
    if (line.kind !== "microphone") await again;
    return yes();
  }

  return {
    microphone,
    start() {
      started = true;
      let mixed = micName();
      const onMixer = (): void => {
        if (micName() === mixed) return;
        mixed = micName();
        emit();
      };
      const off = [microphone.start(), reminders.start(), settings.subscribe(preshowArea, () => emit()), parts.mixer?.subscribe(onMixer) ?? (() => undefined)];
      return () => {
        started = false;
        for (const stop of off) stop();
        cancelWatch?.();
        cancelWatch = null;
        for (const abort of looking.values()) abort.abort();
        for (const listener of [...watching.keys()]) leave(listener);
      };
    },
    state,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    onLevel(listener) {
      levelListeners.add(listener);
      return () => void levelListeners.delete(listener);
    },
    run,
    startedAnyway(showId) {
      if (last?.show?.id === showId) reminders.leftOut.add(looksOf(last).flatMap((l) => l.without ?? []));
    },
    check() {
      void run(picked());
      return yes();
    },
    stop() {
      for (const abort of [...looking.values()]) abort.abort();
      return yes();
    },
    fix(id) {
      const pressed = fixing.get(id) ?? fix(id).finally(() => fixing.delete(id));
      fixing.set(id, pressed);
      return pressed;
    },
    async tick(id, on) {
      const problem = await reminders.tick(id, on);
      return problem === null ? yes() : no(problem);
    },
    async saveSettings(next) {
      try {
        await settings.set(preshowArea, next);
        return yes();
      } catch (err) {
        log.warn("could not save the pre-show check's settings", { error: err });
        return no(unsavedWords(err) ?? "That couldn't be saved. Try again.");
      }
    },
    listen(on, listener) {
      if (!on) {
        leave(listener);
        return yes();
      }
      watching.get(listener)?.();
      watching.set(
        listener,
        schedule(() => leave(listener), LISTENER_GONE_MS),
      );
      if (!closeMeter) openMeter();
      return yes();
    },
  };
}
