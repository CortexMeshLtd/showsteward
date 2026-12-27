/** How far the setup wizard has got, in the `setup` settings area. Nothing about what was set up. */
import {
  SETUP_MUSIC_CHOICES,
  SETUP_STEPS,
  setupStatusSchema,
  setupStepStateSchema,
  type SetupMusicChoice,
  type SetupStatus,
  type SetupStep,
  type SetupStepState,
} from "@showsteward/protocol";
import { defineArea } from "../settings/index.js";

export interface SetupSettings {
  /** null: never decided. `createSetup` then works out whether this is a new install. */
  status: SetupStatus | null;
  steps: Record<SetupStep, SetupStepState>;
  /** Done before setup was last started again, which clears `steps`. Absent in files from before this was kept. */
  doneBefore: SetupStep[];
  music: SetupMusicChoice[];
}

export const noSteps = (): SetupSettings["steps"] => Object.fromEntries(SETUP_STEPS.map((s) => [s, "todo"])) as SetupSettings["steps"];
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export const setupArea = defineArea<SetupSettings>({
  name: "setup",
  version: 1,
  defaults: { status: null, steps: noSteps(), doneBefore: [], music: [] },
  parse(data) {
    if (!isObject(data)) throw new Error("setup progress must be an object");
    const kept = isObject(data.steps) ? data.steps : {};
    const found = SETUP_STEPS.map((s) => setupStepStateSchema.safeParse(kept[s]).data);
    // A step added since (W-26) counts as skipped for somebody already past it, so setup does not send them back for it.
    const steps = SETUP_STEPS.map((s, i) => [s, found[i] ?? (found.slice(i + 1).some((later) => later && later !== "todo") ? "skipped" : "todo")]);
    const doneBefore = Array.isArray(data.doneBefore) ? data.doneBefore : [];
    const music = Array.isArray(data.music) ? data.music : [];
    return {
      status: setupStatusSchema.safeParse(data.status).data ?? null,
      steps: Object.fromEntries(steps) as SetupSettings["steps"],
      doneBefore: SETUP_STEPS.filter((s) => doneBefore.includes(s)),
      music: SETUP_MUSIC_CHOICES.filter((c) => music.includes(c)),
    };
  },
});
