/**
 * What a key keeps (Stream Deck action settings): what the button points at. They travel with a
 * Stream Deck profile when it is exported. The plugin keeps nothing else: it connects to
 * ShowSteward with the file ShowSteward writes (endpoint.ts).
 *
 * Settings come from the Stream Deck app as plain JSON that anything may have written, so each
 * field is read on its own and a bad one is dropped rather than breaking the button.
 */
import {
  overlayLayoutIdSchema,
  pollDraftSchema,
  predictionDraftSchema,
  REMOTE_LIMITS,
  type PollDraft,
  type PredictionDraft,
  type RemoteActionCallInput,
  type RemoteActionInfo,
  type RemoteActionInput,
} from "@showsteward/protocol";

export interface KeySettings {
  /** What the button points at: a command's or counter's id, a scene's name, a filter's name. */
  target?: string;
  /** The target's name when it was chosen, for the key's title ("Deaths", "Just Chatting"). */
  targetName?: string;
  /** A filter's OBS source. */
  source?: string;
  value?: number;
  poll?: PollDraft;
  prediction?: PredictionDraft;
  /** A volume dial: how much one click changes the level (1 to 10). */
  step?: number;
  /** "Show or hide a widget": only in this layout; left out, every layout that has it. */
  layout?: string;
  /** The overlay's keys: true always shows, false always hides; left out, a press switches. */
  show?: boolean;
}

/** The overlay's actions, whose keys can show, hide or switch (decision record 48). */
export const choosesShow = (info: RemoteActionInfo): boolean => info.group === "overlay";

const record = (raw: unknown): Record<string, unknown> => (raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {});
const text = (v: unknown, max: number): string | undefined => (typeof v === "string" && v.length > 0 && v.length <= max ? v : undefined);

/** Reads a key's settings; anything unreadable becomes "not set". */
export function readKeySettings(raw: unknown): KeySettings {
  const r = record(raw);
  const out: KeySettings = {};
  const target = text(r.target, REMOTE_LIMITS.target);
  if (target) out.target = target;
  const targetName = text(r.targetName, REMOTE_LIMITS.target);
  if (targetName) out.targetName = targetName;
  const source = text(r.source, REMOTE_LIMITS.target);
  if (source) out.source = source;
  if (typeof r.value === "number" && Number.isFinite(r.value)) out.value = r.value;
  const poll = pollDraftSchema.safeParse(r.poll);
  if (poll.success) out.poll = poll.data;
  const prediction = predictionDraftSchema.safeParse(r.prediction);
  if (prediction.success) out.prediction = prediction.data;
  if (typeof r.step === "number" && Number.isInteger(r.step) && r.step >= 1 && r.step <= 10) out.step = r.step;
  const layout = overlayLayoutIdSchema.safeParse(r.layout);
  if (layout.success) out.layout = layout.data;
  if (typeof r.show === "boolean") out.show = r.show;
  return out;
}

/** The step a volume dial uses when none is set. */
export const DEFAULT_DIAL_STEP = 2;

/** The input a key sends, from its settings, for its action. */
export function actionInput(info: RemoteActionInfo, settings: KeySettings): RemoteActionInput {
  const input: RemoteActionInput = {};
  if (info.target && settings.target) input.target = settings.target;
  if (info.target === "filter" && settings.source) input.source = settings.source;
  if (info.target === "poll" && settings.poll) input.poll = settings.poll;
  if (info.target === "prediction" && settings.prediction) input.prediction = settings.prediction;
  if (info.target === "widget" && settings.layout) input.layout = settings.layout;
  if (choosesShow(info) && settings.show !== undefined) input.show = settings.show;
  if (info.value) {
    const value = settings.value ?? info.value.default;
    if (value !== null && value !== undefined) input.value = value;
  }
  return input;
}

/** The call a key press makes. */
export function actionCall(
  info: RemoteActionInfo,
  settings: KeySettings,
  extra: { confirmed?: boolean; down?: boolean; on?: boolean } = {},
): RemoteActionCallInput {
  return { action: info.id as RemoteActionCallInput["action"], input: actionInput(info, settings), ...extra };
}
