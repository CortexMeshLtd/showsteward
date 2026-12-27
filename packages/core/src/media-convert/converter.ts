/**
 * The converter the asset store asks about each file it copies in (roadmap 7.2; S-A04, S-A14).
 *
 * decide(): files the store takes as they are and that need nothing are kept without running
 * anything. Otherwise the file's container is recognised from its first bytes (container.ts),
 * FFprobe reads what is inside, and plan.ts decides: convert, or refuse with a reason.
 *
 * run(): FFmpeg writes the converted file to the temporary name the store gives, inside the
 * store's own folder, reporting progress; it is stopped when cancelled or out of time, and a
 * failed or oversized output is deleted. The store then checks the output like any other file.
 */
import { open, rm, stat } from "node:fs/promises";
import { ASSET_LIMITS } from "@showsteward/protocol";
import type { ImportConverter, ImportDecision, PlannedConversion } from "../assets/index.js";
import type { Clock, Logger } from "../ports/index.js";
import { convertArgs } from "./args.js";
import { detectContainer, type Container } from "./container.js";
import type { FfmpegPaths } from "./locate.js";
import { describeConversion, firstLook, planConversion, type ConversionPlan } from "./plan.js";
import { parseProbe, probeArgs, type Probed } from "./probe.js";
import type { ProcessRunner } from "./process.js";
import { createProgressTracker } from "./progress.js";

export interface MediaConverterDeps {
  /** The bundled FFmpeg and FFprobe; null when they are missing (conversion is then unavailable). */
  paths: FfmpegPaths | null;
  run: ProcessRunner;
  clock: Clock;
  logger: Logger;
}

export interface ConverterStatus {
  readonly available: boolean;
  /** Why not, in words for S-A04; null when available. */
  readonly reason: string | null;
}

export interface MediaConverter extends ImportConverter {
  status(): ConverterStatus;
  /** FFmpeg's own version line ("ffmpeg version n9.1-..."), for the log and health; null when it cannot be run. */
  version(): Promise<string | null>;
  /** FFprobe on one file, the format forced. Null when FFprobe could not read it. */
  probe(file: string, container: Container): Promise<Probed | null>;
}

const PROBE_TIMEOUT_MS = 30_000;
const HEAD_BYTES = 4096;
export const MISSING_REASON =
  "ShowSteward's converter (FFmpeg) is missing from this copy, so files that need converting cannot be added. Reinstalling ShowSteward puts it back.";

/** How long one conversion may take before it is stopped. */
export function timeoutFor(plan: ConversionPlan): number {
  const seconds = (plan.durationMs ?? 0) / 1000;
  switch (plan.family) {
    case "still":
      return 60_000;
    case "sound":
      return 60_000 + seconds * 1000;
    default: {
      // VP9 runs at a fraction of real time on a slow computer; scaling 4K costs more.
      const perSecond = plan.spec.scale ? 12_000 : 8_000;
      return plan.durationMs === null ? 30 * 60_000 : Math.min(3 * 60 * 60_000, 120_000 + seconds * perSecond);
    }
  }
}

async function readHead(file: string): Promise<Buffer> {
  const handle = await open(file, "r");
  try {
    const buffer = Buffer.alloc(HEAD_BYTES);
    const { bytesRead } = await handle.read(buffer, 0, HEAD_BYTES, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

/** The last lines FFmpeg printed, short, for the log. */
const tail = (text: string) => text.trim().split(/\r?\n/).slice(-3).join(" | ").slice(0, 500);

export function createMediaConverter(deps: MediaConverterDeps): MediaConverter {
  const log = deps.logger.child("media-convert");
  const paths = deps.paths;
  let versionLine: Promise<string | null> | null = null;

  async function probe(file: string, container: Container): Promise<Probed | null> {
    if (!paths) return null;
    const result = await deps.run(paths.ffprobe, probeArgs(file, container), { timeoutMs: PROBE_TIMEOUT_MS });
    if (result.code !== 0) {
      log.info("FFprobe could not read a file", {
        container: container.demuxer,
        code: result.code,
        timedOut: result.timedOut,
        error: result.startError ?? tail(result.stderr),
      });
      return null;
    }
    return parseProbe(result.stdout);
  }

  function planned(plan: ConversionPlan, container: Container): PlannedConversion {
    return {
      kind: plan.kind,
      video: plan.family === "video",
      from: plan.from,
      originalExtension: plan.originalExtension,
      extension: plan.extension,
      size: plan.size,
      doing: plan.doing,
      describe: (before, after) => describeConversion(plan, before, after),
      async run({ input, output, signal, onProgress }) {
        if (!paths) return { ok: false, reason: MISSING_REASON, cancelled: false };
        const tracker = createProgressTracker(plan.durationMs, () => deps.clock.now().getTime());
        const started = deps.clock.now().getTime();
        const result = await deps.run(paths.ffmpeg, convertArgs(input, container, output, plan.spec), {
          timeoutMs: timeoutFor(plan),
          ...(signal ? { signal } : {}),
          onStdoutLine: (line) => {
            const reading = tracker.line(line);
            if (reading && onProgress) onProgress(reading);
          },
        });
        const fail = async (reason: string, cancelled = false) => {
          await rm(output, { force: true }).catch(() => undefined);
          return { ok: false as const, reason, cancelled };
        };
        if (result.cancelled) return fail("Cancelled. Nothing was added.", true);
        if (result.startError !== null) {
          log.error("FFmpeg could not be started", { error: result.startError });
          return fail("ShowSteward's converter (FFmpeg) could not be started, so this file could not be converted.");
        }
        if (result.timedOut) {
          log.warn("a conversion ran out of time and was stopped", { family: plan.family, from: plan.from });
          return fail("Converting took too long, so it was stopped. Try a shorter or smaller file.");
        }
        if (result.code !== 0) {
          log.warn("FFmpeg could not convert a file", { family: plan.family, from: plan.from, code: result.code, error: tail(result.stderr) });
          return fail("ShowSteward could not convert this file. It may be damaged, or use a kind of video or sound FFmpeg cannot read.");
        }
        let bytes: number;
        try {
          bytes = (await stat(output)).size;
        } catch {
          return fail("ShowSteward could not convert this file.");
        }
        if (bytes > plan.spec.maxBytes) {
          const mb = Math.round(plan.spec.maxBytes / (1024 * 1024));
          return fail(`Even after converting, this would be larger than ${mb} MB, the most ShowSteward keeps. Try a shorter clip.`);
        }
        log.info("file converted", { family: plan.family, from: plan.from, to: plan.to, ms: deps.clock.now().getTime() - started, bytes });
        return { ok: true };
      },
    };
  }

  return {
    available: () => paths !== null,

    status: () => (paths ? { available: true, reason: null } : { available: false, reason: MISSING_REASON }),

    version() {
      versionLine ??= (async () => {
        if (!paths) return null;
        const result = await deps.run(paths.ffmpeg, ["-hide_banner", "-nostdin", "-version"], { timeoutMs: 15_000 });
        if (result.code !== 0) return null;
        return result.stdout.split(/\r?\n/)[0]?.trim().slice(0, 200) ?? null;
      })();
      return versionLine;
    },

    probe,

    async decide({ file, sniffed, bytes, resave, fitPicture = false }): Promise<ImportDecision> {
      const look = firstLook(sniffed, resave, fitPicture);
      if (look === "keep" || !paths) return { action: "keep" };
      const container = detectContainer(await readHead(file));
      // Not a container FFmpeg is allowed to open (a Photoshop file, a program): the store's own reason stands.
      if (!container) return { action: "keep" };
      const probed = await probe(file, container);
      if (!probed) {
        return {
          action: "refuse",
          reason: "ShowSteward could not open this file to convert it. It may be damaged, or use a kind of video or sound FFmpeg cannot read.",
        };
      }
      const result = planConversion({ container, probed, sniffed, resave, fitPicture });
      if (result.action === "refuse") return result;
      log.info("file will be converted", {
        family: result.plan.family,
        from: result.plan.from,
        to: result.plan.to,
        bytes,
        limit: ASSET_LIMITS.maxBytes[result.plan.kind],
      });
      return { action: "convert", conversion: planned(result.plan, container) };
    },
  };
}
