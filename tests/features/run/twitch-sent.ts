/**
 * What ShowSteward has asked Twitch to change, in the words of "Twitch is sent:" (what, is). Each request is one or more of
 * those: a time out is also "For" and "Why". A part whose request isn't here says it with `isSentAs`.
 */
import type { World } from "./world.js";

/** A line's words as anybody reads them: a "!" that only looks like one, so that no bot takes it for a command, is a "!". */
export const asRead = (line: string): string => line.replaceAll("\u01C3", "!");
export interface Row {
  what: string;
  /** More than one when the scenarios put the same thing in more than one way. */
  is: string | string[];
}
export interface Sent {
  /** "POST /helix/moderation/bans". */
  request: string;
  rows: Row[];
}
interface Asked {
  query: URLSearchParams;
  body: Record<string, unknown>;
}
type Reads = (world: World, asked: Asked) => Row[];

const all = new Map<string, Reads>();
/** `request`: "POST /helix/chat/messages". */
export function isSentAs(request: string, reads: Reads): void {
  if (all.has(request)) throw new Error(`What "${request}" is has been said already`);
  all.set(request, reads);
}
/** Before Twitch does it: the name of what is deleted is still there. */
export function rowsOf(world: World, request: string, query: URLSearchParams, text: string | undefined): Row[] {
  let body: Record<string, unknown> = {};
  if (text) body = JSON.parse(text) as Record<string, unknown>;
  return all.get(request)?.(world, { query, body }) ?? [{ what: request, is: text ?? "" }];
}

/** 600 as "10 minutes". */
export function lasting(seconds: number): string {
  const [size, unit] = (
    [
      [86_400, "day"],
      [3_600, "hour"],
      [60, "minute"],
      [1, "second"],
    ] as const
  ).find(([one]) => seconds >= one && seconds % one === 0) ?? [1, "second"];
  return `${seconds / size} ${unit}${seconds === size ? "" : "s"}`;
}
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const nameOf = (world: World, id: unknown): string => world.onTwitch.nameOf(text(id));
/** The same thing by the names the scenarios have for it. */
const row = (what: string, is: string | string[]): Row => ({ what, is });

isSentAs("POST /helix/chat/messages", (world, { body }) => {
  const to = world.onTwitch.line(text(body.reply_parent_message_id));
  return [
    row("Message", asRead(text(body.message))),
    row("From", nameOf(world, body.sender_id)),
    row("Reply to", body.reply_parent_message_id ? (to ? `${to.who.name}: ${to.text}` : text(body.reply_parent_message_id)) : "nobody"),
  ];
});
isSentAs("DELETE /helix/moderation/chat", (world, { query }) => {
  const id = query.get("message_id");
  return id === null ? [row("Clear chat", "")] : [row("Delete message", [world.onTwitch.line(id)?.text ?? id, world.onTwitch.line(id)?.who.name ?? ""])];
});
isSentAs("POST /helix/moderation/bans", (world, { body }) => {
  const { user_id, duration, reason } = body.data as Record<string, unknown>;
  return [
    row(duration === undefined ? "Ban" : "Time out", nameOf(world, user_id)),
    row("For", duration === undefined ? "" : lasting(Number(duration))),
    row("Why", text(reason)),
  ];
});
isSentAs("DELETE /helix/moderation/bans", (world, { query }) => [row("Unban", nameOf(world, query.get("user_id")))]);
isSentAs("POST /helix/moderation/warnings", (world, { body }) => {
  const { user_id, reason } = body.data as Record<string, unknown>;
  return [row("Warn", nameOf(world, user_id)), row("For", ""), row("Why", text(reason))];
});
isSentAs("POST /helix/chat/shoutouts", (world, { query }) => {
  const who = nameOf(world, query.get("to_broadcaster_id"));
  return [row("Shout out", who), row("Shout-out", who), row("For", "")];
});
for (const [path, role] of [
  ["channels/vips", "VIP"],
  ["moderation/moderators", "moderator"],
] as const) {
  isSentAs(`POST /helix/${path}`, (world, { query }) => [row(`Make ${role}`, nameOf(world, query.get("user_id")))]);
  isSentAs(`DELETE /helix/${path}`, (world, { query }) => [row(`Remove ${role}`, nameOf(world, query.get("user_id")))]);
}
isSentAs("PATCH /helix/chat/settings", (_, { body }) => {
  const mode = (what: string, on: unknown, as?: string): Row[] => (on === undefined ? [] : [row(what, on === true ? (as ?? "on") : "off")]);
  return [
    ...mode("Slow mode", body.slow_mode, body.slow_mode_wait_time === undefined ? undefined : lasting(Number(body.slow_mode_wait_time))),
    ...mode("Followers only", body.follower_mode, body.follower_mode_duration === undefined ? undefined : lasting(Number(body.follower_mode_duration) * 60)),
    ...mode("Subscribers only", body.subscriber_mode),
    ...mode("Emotes only", body.emote_mode),
    ...mode("Unique chat", body.unique_chat_mode),
  ];
});
isSentAs("PUT /helix/moderation/shield_mode", (_, { body }) => [row("Shield mode", body.is_active === true ? "on" : "off")]);
isSentAs("POST /helix/chat/announcements", (_, { body }) => {
  const colour = text(body.color) || "primary";
  return [row("Announce", text(body.message)), row("Announcement", text(body.message)), row("Colour", `${colour[0]!.toUpperCase()}${colour.slice(1)}`)];
});
isSentAs("PUT /helix/chat/pins", (world, { query }) => [row("Pinned message", asRead(world.onTwitch.line(query.get("message_id")!)?.text ?? ""))]);
isSentAs("DELETE /helix/chat/pins", () => [row("Pinned message", "none")]);
isSentAs("POST /helix/moderation/automod/message", (world, { body }) => [
  row(body.action === "ALLOW" ? "Allow" : "Deny", world.onTwitch.held.get(text(body.msg_id))?.who.name ?? text(body.msg_id)),
]);
isSentAs("POST /helix/moderation/blocked_terms", (_, { body }) => [row("Block", text(body.text))]);
isSentAs("DELETE /helix/moderation/blocked_terms", (world, { query }) => [row("Unblock", world.onTwitch.blocked.get(query.get("id")!) ?? "")]);
isSentAs("PUT /helix/moderation/automod/settings", (_, { body }) => [
  row("AutoMod", body.overall_level === undefined ? "each kind by itself" : `level ${Number(body.overall_level)}`),
]);

isSentAs("POST /helix/channels/commercial", (_, { body }) => [row("Ad", `${Number(body.length)} seconds`)]);
isSentAs("POST /helix/channels/ads/schedule/snooze", () => [row("Snooze", "")]);
isSentAs("POST /helix/raids", (world, { query }) => [row("Raid", (world.onTwitch.raiding = nameOf(world, query.get("to_broadcaster_id"))))]);
isSentAs("DELETE /helix/raids", (world) => [row("Cancel raid", world.onTwitch.raiding)]);
isSentAs("POST /helix/clips", () => [row("Clip", "")]);
isSentAs("POST /helix/streams/markers", (_, { body }) => [row("Marker", text(body.description))]);
isSentAs("POST /helix/channel_points/custom_rewards", (_, { body }) => [
  row("New reward", [text(body.title), `${text(body.title)}, for ${Number(body.cost)}`]),
  row("Cost", `${Number(body.cost)} points`),
]);
const reward = (world: World, id: string | null): string => world.rewards.rewards.get(id ?? "")?.title ?? "";
isSentAs("DELETE /helix/channel_points/custom_rewards", (world, { query }) => {
  const title = reward(world, query.get("id"));
  return [row("Reward deleted", title), row(`Reward ${title}`, "Deleted")];
});
/** What it is from then on. A paused one is still there for viewers to see, and can't be redeemed. */
const isNow = (body: Record<string, unknown>): string =>
  body.is_enabled === false ? "Off" : body.is_paused === true ? "Paused" : body.is_enabled === true || body.is_paused === false ? "On" : JSON.stringify(body);
isSentAs("PATCH /helix/channel_points/custom_rewards", (world, { query, body }) => [row(`Reward ${reward(world, query.get("id"))}`, isNow(body))]);
isSentAs("PATCH /helix/channel_points/custom_rewards/redemptions", (world, { query, body }) =>
  query.getAll("id").map((id) => {
    const who = world.rewards.redemptions.find((one) => one.id === id)?.user.displayName ?? id;
    return row(`${who}'s redemption`, body.status === "FULFILLED" ? "Done" : "Points given back");
  }),
);
