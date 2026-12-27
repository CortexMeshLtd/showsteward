/**
 * Your voices (S-32): each is <data>/voices/<uuid>/ with recording.wav (what Pocket TTS copies) and
 * voice.json { name, madeAt }. They stay on this PC: no profile, set-up file or backup includes
 * this folder. A voice being made is a draft, <data>/voices/.drafts/<uuid>.wav, until "Save this
 * voice"; drafts left from before are thrown away at start-up.
 */
import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { READ_ALOUD_LIMITS, type VoiceId } from "@showsteward/protocol";
import type { Logger } from "../ports/index.js";
import { decodeWav, encodeWav, type Audio } from "./wav.js";

export interface OwnVoice {
  id: VoiceId;
  name: string;
  madeAt: number;
}

export class OwnVoiceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OwnVoiceError";
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DRAFTS = ".drafts";

export interface OwnVoiceStore {
  /** Reads Your voices and clears old drafts. */
  open(): Promise<void>;
  list(): OwnVoice[];
  has(id: string): boolean;
  /** The recording a voice (or draft) is copied from. */
  reference(id: VoiceId): Promise<Audio>;
  /** Writes a draft from a recording. */
  draft(audio: Audio): Promise<VoiceId>;
  isDraft(id: string): boolean;
  /** A draft joins Your voices under a name. */
  save(draft: VoiceId, name: string): Promise<OwnVoice>;
  rename(id: VoiceId, name: string): Promise<OwnVoice>;
  /** A voice and its recording go, or a draft is thrown away. */
  remove(id: VoiceId): Promise<void>;
}

/** A voice's name, trimmed: 1 to 40 characters, not the same as another of Your voices (any case). */
export function checkVoiceName(name: string, others: readonly OwnVoice[], except?: string): string {
  const trimmed = name
    .replace(/\p{Cc}/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!trimmed) throw new OwnVoiceError("Give the voice a name.");
  if (trimmed.length > READ_ALOUD_LIMITS.maxVoiceName) throw new OwnVoiceError(`Keep the name to ${READ_ALOUD_LIMITS.maxVoiceName} characters.`);
  if (others.some((v) => v.id !== except && v.name.toLowerCase() === trimmed.toLowerCase()))
    throw new OwnVoiceError(`You already have a voice called "${trimmed}". Choose another name.`);
  return trimmed;
}

export function createOwnVoiceStore(deps: { dir: string; now: () => number; logger: Logger; newId?: () => string }): OwnVoiceStore {
  const voices = new Map<string, OwnVoice>();
  const drafts = new Set<string>();
  const references = new Map<string, Audio>();
  const newId = deps.newId ?? randomUUID;
  const draftsDir = path.join(deps.dir, DRAFTS);

  const uuidOf = (id: string): string | null => {
    const value = id.slice(id.indexOf(":") + 1);
    return UUID.test(value) ? value : null;
  };
  const recordingOf = (id: string): string | null => {
    const uuid = uuidOf(id);
    if (!uuid) return null;
    if (id.startsWith("own:")) return path.join(deps.dir, uuid, "recording.wav");
    if (id.startsWith("draft:")) return path.join(draftsDir, `${uuid}.wav`);
    return null;
  };

  async function writeInfo(voice: OwnVoice): Promise<void> {
    const uuid = uuidOf(voice.id);
    if (!uuid) return;
    const file = path.join(deps.dir, uuid, "voice.json");
    const temp = `${file}.${newId().slice(0, 8)}.tmp`;
    await writeFile(temp, `${JSON.stringify({ name: voice.name, madeAt: voice.madeAt }, null, 2)}\n`);
    await rename(temp, file);
  }

  return {
    async open() {
      await rm(draftsDir, { recursive: true, force: true }).catch((err: unknown) => deps.logger.warn("could not clear old voice drafts", { error: err }));
      voices.clear();
      let entries: string[];
      try {
        entries = await readdir(deps.dir);
      } catch {
        return;
      }
      for (const uuid of entries) {
        if (!UUID.test(uuid)) continue;
        try {
          const info = JSON.parse(await readFile(path.join(deps.dir, uuid, "voice.json"), "utf8")) as { name?: unknown; madeAt?: unknown };
          await readFile(path.join(deps.dir, uuid, "recording.wav")).then((b) => decodeWav(b));
          const name = typeof info.name === "string" && info.name.trim() ? info.name.trim().slice(0, READ_ALOUD_LIMITS.maxVoiceName) : "My voice";
          const madeAt = typeof info.madeAt === "number" && Number.isFinite(info.madeAt) && info.madeAt >= 0 ? Math.floor(info.madeAt) : 0;
          voices.set(`own:${uuid}`, { id: `own:${uuid}`, name, madeAt });
        } catch (err) {
          deps.logger.warn("one of Your voices could not be read; it is left out", { voice: uuid, error: err });
        }
      }
    },
    list: () => [...voices.values()].sort((a, b) => a.madeAt - b.madeAt || a.name.localeCompare(b.name)),
    has: (id) => voices.has(id) || drafts.has(id),
    isDraft: (id) => drafts.has(id),
    async reference(id) {
      const known = references.get(id);
      if (known) return known;
      if (!voices.has(id) && !drafts.has(id)) throw new OwnVoiceError("That voice isn't there any more.");
      const file = recordingOf(id);
      if (!file) throw new OwnVoiceError("That voice isn't there any more.");
      const audio = decodeWav(await readFile(file));
      references.set(id, audio);
      return audio;
    },
    async draft(audio) {
      const uuid = newId();
      await mkdir(draftsDir, { recursive: true });
      const id: VoiceId = `draft:${uuid}`;
      await writeFile(path.join(draftsDir, `${uuid}.wav`), encodeWav(audio));
      drafts.add(id);
      references.set(id, audio);
      return id;
    },
    async save(draft, name) {
      if (!drafts.has(draft)) throw new OwnVoiceError("That voice isn't ready to save. Make it again from the recording.");
      if (voices.size >= READ_ALOUD_LIMITS.maxOwnVoices)
        throw new OwnVoiceError(`You can keep up to ${READ_ALOUD_LIMITS.maxOwnVoices} voices of your own. Delete one first.`);
      const clean = checkVoiceName(name, [...voices.values()]);
      const source = recordingOf(draft);
      const uuid = uuidOf(draft);
      if (!source || !uuid) throw new OwnVoiceError("That voice isn't ready to save.");
      const folder = path.join(deps.dir, uuid);
      await mkdir(folder, { recursive: true });
      await rename(source, path.join(folder, "recording.wav"));
      const voice: OwnVoice = { id: `own:${uuid}`, name: clean, madeAt: deps.now() };
      await writeInfo(voice);
      drafts.delete(draft);
      const audio = references.get(draft);
      references.delete(draft);
      if (audio) references.set(voice.id, audio);
      voices.set(voice.id, voice);
      return voice;
    },
    async rename(id, name) {
      const voice = voices.get(id);
      if (!voice) throw new OwnVoiceError("That voice isn't there any more.");
      const renamed = { ...voice, name: checkVoiceName(name, [...voices.values()], id) };
      await writeInfo(renamed);
      voices.set(id, renamed);
      return renamed;
    },
    async remove(id) {
      if (drafts.has(id)) {
        drafts.delete(id);
        references.delete(id);
        const file = recordingOf(id);
        if (file) await rm(file, { force: true });
        return;
      }
      if (!voices.has(id)) throw new OwnVoiceError("That voice isn't there any more.");
      const uuid = uuidOf(id);
      if (uuid) await rm(path.join(deps.dir, uuid), { recursive: true, force: true });
      voices.delete(id);
      references.delete(id);
    },
  };
}
