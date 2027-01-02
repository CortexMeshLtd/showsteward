/**
 * Test support only: Twitch's Channel Points endpoints on the fake Twitch, following the rules in
 * https://dev.twitch.tv/docs/api/reference/channel-points: 50 rewards a channel, titles of 1 to 45
 * characters unique ignoring case, cost 1 to 1,000,000,000, limit pairs, 403 for a channel that is
 * not an Affiliate or Partner, and only the app that made a reward may change it, delete it or
 * read and mark its redemptions. Rewards "made on Twitch" are added with `addOther`.
 */
import type { HttpRequest, HttpResponse } from "../ports/index.js";
import type { FakeTokenOwner, FakeTwitch, FakeUser } from "./fake-twitch.js";

export interface FakeReward {
  id: string;
  title: string;
  prompt: string;
  cost: number;
  background_color: string;
  is_enabled: boolean;
  is_user_input_required: boolean;
  is_paused: boolean;
  is_in_stock: boolean;
  should_redemptions_skip_request_queue: boolean;
  max_per_stream_setting: { is_enabled: boolean; max_per_stream: number };
  max_per_user_per_stream_setting: { is_enabled: boolean; max_per_user_per_stream: number };
  global_cooldown_setting: { is_enabled: boolean; global_cooldown_seconds: number };
  image: null;
  /** Not a Twitch field: true when ShowSteward's client made it. */
  ours: boolean;
  /** Not one either: the only channel that has it, once one is known. */
  channel?: string;
}

export interface FakeRedemption {
  id: string;
  rewardId: string;
  user: FakeUser;
  input: string;
  status: "UNFULFILLED" | "FULFILLED" | "CANCELED";
  redeemedAt: string;
}

export interface FakeRewards {
  /** False answers 403 "not a partner or affiliate" (X-12). */
  affiliate: boolean;
  readonly rewards: Map<string, FakeReward>;
  readonly redemptions: FakeRedemption[];
  /** A reward made on Twitch or by another app. */
  addOther(fields: Partial<FakeReward> & { title: string; cost: number }): FakeReward;
  /** A viewer redeems a reward. Returns the redemption. */
  redeem(rewardId: string, user: FakeUser, input?: string): FakeRedemption;
  /** ShowSteward has marked these done or given them back; Twitch tells of each as it does of one marked on its own page. */
  onMarked?: (changed: FakeRedemption[]) => void;
  /** Twitch leaves these as they are, by their ids. */
  readonly stuck: Set<string>;
}

const json = (status: number, body: unknown): HttpResponse => ({ status, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const fail = (status: number, message: string): HttpResponse => json(status, { error: status === 400 ? "Bad Request" : "Error", status, message });
const PATH = "/helix/channel_points/custom_rewards";
const READ = ["channel:read:redemptions", "channel:manage:redemptions"];
const MANAGE = ["channel:manage:redemptions"];

export function createFakeRewards(twitch: FakeTwitch): FakeRewards {
  let serial = 0;
  const rewards = new Map<string, FakeReward>();
  const redemptions: FakeRedemption[] = [];
  const stuck = new Set<string>();
  const fake: FakeRewards = { affiliate: true, rewards, redemptions, stuck, addOther, redeem };

  function blank(id: string, ours: boolean): FakeReward {
    return {
      id,
      title: "",
      prompt: "",
      cost: 1,
      background_color: "#9147FF",
      is_enabled: true,
      is_user_input_required: false,
      is_paused: false,
      is_in_stock: true,
      should_redemptions_skip_request_queue: false,
      max_per_stream_setting: { is_enabled: false, max_per_stream: 0 },
      max_per_user_per_stream_setting: { is_enabled: false, max_per_user_per_stream: 0 },
      global_cooldown_setting: { is_enabled: false, global_cooldown_seconds: 0 },
      image: null,
      ours,
    };
  }

  function addOther(fields: Partial<FakeReward> & { title: string; cost: number }): FakeReward {
    const reward = { ...blank(`other-reward-${++serial}`, false), ...fields, ours: false };
    rewards.set(reward.id, reward);
    return reward;
  }

  function redeem(rewardId: string, user: FakeUser, input = ""): FakeRedemption {
    const reward = rewards.get(rewardId);
    if (!reward) throw new Error(`no reward ${rewardId}`);
    const r: FakeRedemption = {
      id: `redemption-${++serial}`,
      rewardId,
      user,
      input,
      status: reward.should_redemptions_skip_request_queue ? "FULFILLED" : "UNFULFILLED",
      redeemedAt: new Date(Date.UTC(2026, 11, 18, 20, 0, serial)).toISOString(),
    };
    redemptions.push(r);
    const { is_enabled: isLimited, max_per_stream: most } = reward.max_per_stream_setting;
    if (isLimited && redemptions.filter((one) => one.rewardId === rewardId).length >= most) reward.is_in_stock = false;
    return r;
  }

  const visible = ({ ours: _ours, channel: _channel, ...reward }: FakeReward): Omit<FakeReward, "ours" | "channel"> => reward;
  const isOn = ({ channel }: FakeReward, owner: FakeTokenOwner): boolean => channel === undefined || channel === owner.user.id;
  const redemptionJson = (r: FakeRedemption, owner: FakeTokenOwner): Record<string, unknown> => {
    const reward = rewards.get(r.rewardId);
    return {
      broadcaster_id: owner.user.id,
      id: r.id,
      user_id: r.user.id,
      user_login: r.user.login,
      user_name: r.user.displayName,
      user_input: r.input,
      status: r.status,
      redeemed_at: r.redeemedAt,
      reward: { id: r.rewardId, title: reward?.title ?? "", prompt: reward?.prompt ?? "", cost: reward?.cost ?? 0 },
    };
  };

  /** Checks shared by every route: the scope, the channel and Affiliate status. */
  function gate(url: URL, owner: FakeTokenOwner, scopes: readonly string[]): HttpResponse | null {
    if (!scopes.some((s) => owner.scopes.includes(s))) return fail(401, "Missing scope: channel:manage:redemptions");
    if (url.searchParams.get("broadcaster_id") !== owner.user.id)
      return fail(401, "The ID in broadcaster_id must match the user ID found in the request's OAuth token.");
    if (!fake.affiliate) return fail(403, "The broadcaster is not a partner or affiliate.");
    return null;
  }

  /** Applies a Create or Update body. Returns an error answer, or null. */
  function apply(reward: FakeReward, body: Record<string, unknown>, creating: boolean): HttpResponse | null {
    const next = structuredClone(reward);
    if (typeof body.title === "string") next.title = body.title;
    if (typeof body.prompt === "string" && body.prompt.trim() !== "") next.prompt = body.prompt;
    else if (creating && typeof body.prompt === "string") next.prompt = "";
    if (typeof body.cost === "number") next.cost = body.cost;
    if (typeof body.background_color === "string") next.background_color = body.background_color;
    for (const key of ["is_enabled", "is_user_input_required", "should_redemptions_skip_request_queue", "is_paused"] as const)
      if (typeof body[key] === "boolean") next[key] = body[key];
    const pairs = [
      ["is_max_per_stream_enabled", "max_per_stream", next.max_per_stream_setting, "max_per_stream"],
      ["is_max_per_user_per_stream_enabled", "max_per_user_per_stream", next.max_per_user_per_stream_setting, "max_per_user_per_stream"],
      ["is_global_cooldown_enabled", "global_cooldown_seconds", next.global_cooldown_setting, "global_cooldown_seconds"],
    ] as const;
    for (const [flag, field, setting, key] of pairs) {
      if (!(flag in body) && !(field in body)) continue;
      // "If you specify one field of a pair, also specify the other; the field you omit is set to false or 0."
      const on = body[flag] === true;
      const value = typeof body[field] === "number" ? body[field] : 0;
      if (on && value < 1) return fail(400, `The ${field} field is required if ${flag} is true.`);
      setting.is_enabled = on;
      (setting as Record<string, number | boolean>)[key] = value;
    }
    if (next.title.length < 1 || next.title.length > 45) return fail(400, "The title must contain a minimum of 1 character and a maximum of 45 characters.");
    if ([...rewards.values()].some((r) => r.id !== reward.id && r.title.toLowerCase() === next.title.toLowerCase()))
      return fail(400, "CREATE_CUSTOM_REWARD_DUPLICATE_REWARD: The title must be unique (case-insensitive) amongst all of the broadcaster's custom rewards.");
    if (!Number.isInteger(next.cost) || next.cost < 1 || next.cost > 1_000_000_000) return fail(400, "The cost must be between 1 and 1,000,000,000.");
    if (!/^#[0-9A-Fa-f]{6}$/.test(next.background_color)) return fail(400, "The background_color must be in Hex format.");
    Object.assign(reward, next);
    return null;
  }

  const mineOr403 = (reward: FakeReward): HttpResponse | null =>
    reward.ours ? null : fail(403, "The ID in the Client-Id header must match the client ID used to create the custom reward.");

  twitch.route(`GET ${PATH}`, (_req, url, owner) => {
    const no = gate(url, owner, READ);
    if (no) return no;
    const ids = url.searchParams.getAll("id");
    let list = [...rewards.values()].filter((r) => isOn(r, owner)).sort((a, b) => a.id.localeCompare(b.id));
    if (url.searchParams.get("only_manageable_rewards") === "true") list = list.filter((r) => r.ours);
    if (ids.length > 0) {
      list = list.filter((r) => ids.includes(r.id));
      if (list.length === 0) return fail(404, "Not Found");
    }
    return json(200, { data: list.map(visible) });
  });

  twitch.route(`POST ${PATH}`, (req: HttpRequest, url, owner) => {
    const no = gate(url, owner, MANAGE);
    if (no) return no;
    if (rewards.size >= 50) return fail(400, "The request exceeds the maximum number of rewards allowed per channel.");
    const body = JSON.parse(req.body ?? "{}") as Record<string, unknown>;
    if (typeof body.title !== "string") return fail(400, "The title query parameter is required.");
    if (typeof body.cost !== "number") return fail(400, "The cost query parameter is required.");
    const reward = { ...blank(`reward-${++serial}`, true), channel: owner.user.id };
    const problem = apply(reward, body, true);
    if (problem) return problem;
    rewards.set(reward.id, reward);
    return json(200, { data: [visible(reward)] });
  });

  twitch.route(`PATCH ${PATH}`, (req, url, owner) => {
    const no = gate(url, owner, MANAGE);
    if (no) return no;
    const reward = rewards.get(url.searchParams.get("id") ?? "");
    if (!reward) return fail(404, "The custom reward specified in the id query parameter was not found.");
    const theirs = mineOr403(reward);
    if (theirs) return theirs;
    const problem = apply(reward, JSON.parse(req.body ?? "{}") as Record<string, unknown>, false);
    return problem ?? json(200, { data: [visible(reward)] });
  });

  twitch.route(`DELETE ${PATH}`, (_req, url, owner) => {
    const no = gate(url, owner, MANAGE);
    if (no) return no;
    const reward = rewards.get(url.searchParams.get("id") ?? "");
    if (!reward) return fail(404, "Not Found");
    const theirs = mineOr403(reward);
    if (theirs) return theirs;
    rewards.delete(reward.id);
    // "Deleting the reward starts an asynchronous update that marks the reward's UNFULFILLED redemptions as FULFILLED."
    for (const r of redemptions) if (r.rewardId === reward.id && r.status === "UNFULFILLED") r.status = "FULFILLED";
    return { status: 204, headers: {}, body: "" };
  });

  twitch.route(`GET ${PATH}/redemptions`, (_req, url, owner) => {
    const no = gate(url, owner, READ);
    if (no) return no;
    const reward = rewards.get(url.searchParams.get("reward_id") ?? "");
    if (!reward) return fail(404, "Not Found");
    const theirs = mineOr403(reward);
    if (theirs) return theirs;
    const status = url.searchParams.get("status");
    if (!status) return fail(400, "The status query parameter is required if you don't specify the id query parameter.");
    const first = Number(url.searchParams.get("first") ?? 20);
    if (first > 50) return fail(400, "The value in first is greater than 50.");
    const from = Number(url.searchParams.get("after") ?? 0);
    const list = redemptions.filter((r) => r.rewardId === reward.id && r.status === status).slice(from, from + first);
    return json(200, { data: list.map((r) => redemptionJson(r, owner)), pagination: list.length ? { cursor: String(from + list.length) } : {} });
  });

  twitch.route(`PATCH ${PATH}/redemptions`, (req, url, owner) => {
    const no = gate(url, owner, MANAGE);
    if (no) return no;
    const reward = rewards.get(url.searchParams.get("reward_id") ?? "");
    if (!reward) return fail(404, "Not Found");
    const theirs = mineOr403(reward);
    if (theirs) return theirs;
    const ids = url.searchParams.getAll("id");
    if (ids.length === 0 || ids.length > 50) return fail(400, "The id query parameter is required and must contain at least one non-empty value.");
    const status = (JSON.parse(req.body ?? "{}") as { status?: unknown }).status;
    if (status !== "FULFILLED" && status !== "CANCELED") return fail(400, "The status field is required and must be CANCELED or FULFILLED.");
    const changed = redemptions.filter((r) => ids.includes(r.id) && r.rewardId === reward.id && r.status === "UNFULFILLED" && !stuck.has(r.id));
    if (changed.length === 0)
      return fail(404, "None of the redemptions specified using the id query parameter were found among the reward's UNFULFILLED redemptions.");
    for (const r of changed) r.status = status;
    fake.onMarked?.(changed);
    return json(200, { data: changed.map((r) => redemptionJson(r, owner)) });
  });

  return fake;
}
