/**
 * A Mac's own voices (decision record 40, "On this PC"), through `say`: `say -v ?` lists them and
 * `say -v <voice> -r <words a minute> -o <file>.wav --data-format=LEI16@24000` reads into a WAV.
 * Arguments go straight to the program, never through a shell.
 */
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import type { VoiceId } from "@showsteward/protocol";
import type { Logger } from "../ports/index.js";
import { languageName, type EngineVoice, type SystemEngine } from "./engines.js";
import { decodeWav, type Audio } from "./wav.js";

/** `say`'s usual speed, words a minute. */
const SAY_RATE = 175;

export interface MacEngineDeps {
  tempDir: string;
  logger: Logger;
  /** Tests: replaces running `say`. */
  run?: (args: string[]) => Promise<string>;
}

/** `say -v ?` lines: "Daniel              en_GB    # Hello! My name is Daniel." */
export function macVoices(listing: string): EngineVoice[] {
  const out: EngineVoice[] = [];
  for (const line of listing.split(/\r?\n/)) {
    const match = /^(.+?)\s{2,}([a-z]{2,3}[_-][A-Za-z0-9]+)\s+#/.exec(line);
    if (!match?.[1] || !match[2]) continue;
    const name = match[1].trim();
    if (!name || name.length > 80) continue;
    out.push({ id: `mac:${name}`, name, group: "system", language: languageName(match[2]) });
  }
  return out;
}

export function createMacEngine(deps: MacEngineDeps): SystemEngine {
  const run =
    deps.run ??
    ((args: string[]) =>
      new Promise<string>((resolve, reject) => {
        execFile("say", args, { timeout: 60_000, maxBuffer: 1024 * 1024 }, (err, stdout) => (err ? reject(new Error(err.message)) : resolve(stdout)));
      }));
  return {
    async list() {
      return macVoices(await run(["-v", "?"]));
    },
    async speak(voice: VoiceId, text: string, speed: number): Promise<Audio> {
      if (!voice.startsWith("mac:")) throw new Error("That isn't one of this Mac's voices.");
      await mkdir(deps.tempDir, { recursive: true });
      const out = path.join(deps.tempDir, `mac-${randomUUID()}.wav`);
      try {
        await run(["-v", voice.slice(4), "-r", String(Math.round(SAY_RATE * speed)), "-o", out, "--data-format=LEI16@24000", "--", text]);
        return decodeWav(await readFile(out));
      } catch (err) {
        deps.logger.warn("a Mac voice could not read", { error: err });
        throw new Error("That Mac voice couldn't read it. Try Look again, or another voice.", { cause: err });
      } finally {
        await rm(out, { force: true }).catch(() => undefined);
      }
    },
    async stop() {
      // Nothing stays running.
    },
  };
}
