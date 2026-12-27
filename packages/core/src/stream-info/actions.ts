/**
 * The four rule actions decision record 38 adds to S-17's "Twitch" group: "Set the stream title",
 * "Set the category", "Make a clip" and "Add a stream marker". Each uses the stream info service;
 * test runs reach nothing and say what would have happened. "Make a clip" gives later steps
 * {clip_url}. A title or category a rule sets is marked as that rule's, so a rule that also
 * listens for "The title or category changes" is not started again by its own change.
 */
import { STREAM_INFO_LIMITS } from "@showsteward/protocol";
import { payloadOf, personOf, type ActionContext, type ActionDefinition, type ActionRegistry } from "../engine/index.js";
import { CLIP_WAIT_MS, formatPosition, type ClipBy, type StreamInfoService } from "./stream-info.js";

export const SET_TITLE_ACTION = "twitch.set-title";
export const SET_CATEGORY_ACTION = "twitch.set-category";
export const CLIP_ACTION = "twitch.clip";
export const MARKER_ACTION = "twitch.marker";

const MAX_TEMPLATE = 500;

/**
 * Who a rule's clip is for Discord (S-47, DISC4-2). A press of the streamer's own (the dashboard's Run now
 * or the running order, a hotkey, a deck or a remote control) and the streamer's own chat command are the
 * streamer's; a command somebody else typed is chat's; anything else (a cheer, a timer, a rule started by
 * a rule, an assistant) is the rule's.
 */
export function clipByOf(ctx: Pick<ActionContext, "event">): ClipBy {
  if (ctx.event.type === "manual.fired") {
    const from = payloadOf(ctx.event).from;
    return from === "dashboard" || from === "hotkey" || from === "deck" ? "streamer" : "rule";
  }
  const person = personOf(ctx.event);
  if (!person || (ctx.event.type !== "chat.command" && ctx.event.type !== "chat.message")) return "rule";
  return (person.roles ?? []).includes("broadcaster") ? "streamer" : "chat";
}

export interface SetTitleParams {
  title: string;
  /** The running order changes both in one go (S-38). */
  category?: string;
}
export interface SetCategoryParams {
  category: string;
}
export interface MarkerParams {
  note: string;
}

const template = (value: unknown, what: string, required: boolean): string => {
  if (value === undefined && !required) return "";
  if (typeof value !== "string") throw new Error(`${what} must be text`);
  if (required && value.trim() === "") throw new Error(`${what} cannot be empty`);
  if (value.length > MAX_TEMPLATE) throw new Error(`${what} must be at most ${MAX_TEMPLATE} characters`);
  return value;
};

export function parseSetTitleParams(params: Record<string, unknown>): SetTitleParams {
  const title = template(params.title, "the title", true);
  return params.category === undefined ? { title } : { title, category: template(params.category, "the category", true) };
}
export function parseSetCategoryParams(params: Record<string, unknown>): SetCategoryParams {
  return { category: template(params.category, "the category", true) };
}
export function parseMarkerParams(params: Record<string, unknown>): MarkerParams {
  return { note: template(params.note, "the note", false) };
}

export function streamInfoActionDefinitions(info: StreamInfoService): {
  setTitle: ActionDefinition<SetTitleParams>;
  setCategory: ActionDefinition<SetCategoryParams>;
  clip: ActionDefinition<Record<string, never>>;
  marker: ActionDefinition<MarkerParams>;
} {
  return {
    setTitle: {
      name: SET_TITLE_ACTION,
      label: "Set the stream title",
      outsideEffects: true,
      parse: parseSetTitleParams,
      causes: (params) => ({
        type: "twitch.channel.updated",
        matches: (event) => event.titleChanged === true || (params.category !== undefined && event.categoryChanged === true),
      }),
      async run(params, ctx) {
        const title = ctx
          .render(params.title)
          .trim()
          .slice(0, STREAM_INFO_LIMITS.maxTitle * 2);
        const wanted = params.category === undefined ? null : ctx.render(params.category).trim();
        if (ctx.test) {
          ctx.note(`Test run: would set the stream title to "${title}"${wanted === null ? "" : ` and the category to the closest match for "${wanted}"`}.`);
          return;
        }
        if (wanted !== null) {
          const both = await info.setTitleAndCategory(title, wanted, { ruleId: ctx.rule.id });
          ctx.note(`Set the stream title to "${both.title}" and the category to ${both.category.name}.`);
          return;
        }
        const set = await info.setTitle(title, { ruleId: ctx.rule.id });
        ctx.note(`Set the stream title to "${set}".`);
      },
    },
    setCategory: {
      name: SET_CATEGORY_ACTION,
      label: "Set the category",
      outsideEffects: true,
      parse: parseSetCategoryParams,
      causes: () => ({ type: "twitch.channel.updated", matches: (event) => event.categoryChanged === true }),
      async run(params, ctx) {
        const wanted = ctx.render(params.category).trim();
        if (ctx.test) {
          ctx.note(`Test run: would set the category to the closest match for "${wanted}".`);
          return;
        }
        const { category, exact } = await info.setCategory(wanted, { ruleId: ctx.rule.id });
        ctx.note(exact ? `Set the category to ${category.name}.` : `No exact match for "${wanted}": set the category to ${category.name}.`);
      },
    },
    clip: {
      name: CLIP_ACTION,
      label: "Make a clip",
      outsideEffects: true,
      // Twitch may take up to a minute to finish a clip.
      timeoutMs: CLIP_WAIT_MS + 15_000,
      parse: () => ({}),
      async run(_params, ctx) {
        if (ctx.test) {
          ctx.setVariable?.("clip_url", "https://clips.twitch.tv/TestClip");
          ctx.note("Test run: would make a clip on Twitch.");
          return;
        }
        const clip = await info.createClip(clipByOf(ctx));
        ctx.setVariable?.("clip_url", clip.url);
        ctx.note(`Made a clip: ${clip.url}`);
      },
    },
    marker: {
      name: MARKER_ACTION,
      label: "Add a stream marker",
      outsideEffects: true,
      parse: parseMarkerParams,
      async run(params, ctx) {
        const note = ctx.render(params.note).trim();
        if (ctx.test) {
          ctx.note(note ? `Test run: would add a stream marker "${note}".` : "Test run: would add a stream marker.");
          return;
        }
        const marker = await info.addMarker(note);
        ctx.note(marker.positionSeconds === null ? "Added a stream marker." : `Added a stream marker at ${formatPosition(marker.positionSeconds)}.`);
      },
    },
  };
}

/** Registers the four actions. Returns a function that removes them. */
export function registerStreamInfoActions(registry: ActionRegistry, info: StreamInfoService): () => void {
  const actions = streamInfoActionDefinitions(info);
  const removers = [
    registry.register(actions.setTitle),
    registry.register(actions.setCategory),
    registry.register(actions.clip),
    registry.register(actions.marker),
  ];
  return () => {
    for (const remove of removers) remove();
  };
}
