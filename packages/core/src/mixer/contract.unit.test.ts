import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  engineAnswerSchema,
  engineCommandSchema,
  engineKnockSchema,
  engineMessageSchema,
  engineProofText,
  MIXER_ENGINE_VERSION,
  MIXER_DEFAULTS,
  MIXER_FIXED,
  MIXER_VOICE_SOUNDS,
  mixerFineSchema,
  mixerSettingsSchema,
} from "@showsteward/protocol";

describe("the mixer's contract", () => {
  it("starts with the four sounds that are always there, off, and every voice within its limits", () => {
    expect(mixerSettingsSchema.parse(MIXER_DEFAULTS)).toEqual(MIXER_DEFAULTS);
    expect(MIXER_DEFAULTS.channels.map((c) => c.id)).toEqual([...MIXER_FIXED]);
    expect([MIXER_DEFAULTS.on, MIXER_DEFAULTS.setUp]).toEqual([false, false]);
    for (const [voice, sound] of Object.entries(MIXER_VOICE_SOUNDS)) expect(mixerFineSchema.parse(sound), voice).toEqual(sound);
  });

  it("says what the engine reads and says: the same examples are read by its own tests (apps/mixer-engine/src/wire.rs)", () => {
    const file = new URL("../../../../apps/mixer-engine/wire-examples.json", import.meta.url);
    const { commands, messages, handshake } = JSON.parse(readFileSync(file, "utf8")) as {
      commands: unknown[];
      messages: unknown[];
      handshake: { key: string; port: number; knocks: { nonce?: string; proof?: string }[]; answer: { nonce: string; proof: string } };
    };
    expect(commands.map((c) => engineCommandSchema.parse(c))).toEqual(commands);
    expect(messages.map((m) => engineMessageSchema.parse(m))).toEqual(messages);
    // Every kind there is has an example.
    expect(new Set(commands.map((c) => (c as { kind: string }).kind)).size).toBe(engineCommandSchema.options.length);
    expect(new Set(messages.map((m) => (m as { kind: string }).kind)).size).toBe(engineMessageSchema.options.length);
    expect(messages[0]).toMatchObject({ kind: "hello", version: MIXER_ENGINE_VERSION });

    // And how each proves to the other that it has the key.
    const { key, port, knocks, answer } = handshake;
    expect(knocks.map((k) => engineKnockSchema.parse(k))).toEqual(knocks);
    expect(engineAnswerSchema.parse(answer)).toEqual(answer);
    const proof = (end: "core" | "engine") =>
      createHmac("sha256", key)
        .update(engineProofText(end, port, knocks[0]!.nonce!, answer.nonce))
        .digest("hex");
    expect([proof("core"), proof("engine")]).toEqual([knocks[1]!.proof, answer.proof]);
  });
});
