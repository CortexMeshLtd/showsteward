/**
 * Twitch's own polls and predictions: what my channel has asked its viewers there, and what they answered. ShowSteward asks for
 * them, starts and ends them as it does with the real one (https://dev.twitch.tv/docs/api/reference/#create-poll and
 * #create-prediction), and is told of each change (channel.poll.* and channel.prediction.*, version 1). Twitch runs one of each at a time.
 */
import type { HttpResponse } from "../../../packages/core/src/ports/index.js";
import type { World } from "./world.js";

interface Choice {
  id: string;
  title: string;
}
export interface TwitchPoll {
  id: string;
  /** Whose it is, by the channel's id. */
  channel: string;
  title: string;
  choices: (Choice & { votes: number; byPoints: number })[];
  status: "ACTIVE" | "COMPLETED" | "TERMINATED" | "ARCHIVED" | "MODERATED";
  /** Channel points for each extra vote; null for none. */
  points: number | null;
  /** In seconds. */
  duration: number;
  startedAt: number;
  endedAt: number | null;
}
export interface TwitchPrediction {
  id: string;
  channel: string;
  title: string;
  outcomes: (Choice & { points: number; people: number })[];
  status: "ACTIVE" | "LOCKED" | "RESOLVED" | "CANCELED";
  winner: string | null;
  /** In seconds. */
  window: number;
  startedAt: number;
  lockedAt: number | null;
  endedAt: number | null;
}
export type Kind = "poll" | "prediction";

const answer = (status: number, body: unknown): HttpResponse => ({ status, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const no = (status: number, message: string): HttpResponse => answer(status, { error: status === 400 ? "Bad Request" : "Error", status, message });
const iso = (at: number | null): string | null => (at === null ? null : new Date(at).toISOString());

export class PollsWorld {
  /** Oldest first. */
  readonly polls: TwitchPoll[] = [];
  readonly predictions: TwitchPrediction[] = [];
  /** Who won the most of a prediction, and how much, where a scenario says. */
  mostWon = { name: "alexplays", points: null as number | null };
  private serial = 0;

  constructor(private readonly world: World) {
    this.answers();
  }

  get poll(): TwitchPoll | undefined {
    return this.mine(this.polls).find(({ status }) => status === "ACTIVE");
  }
  get prediction(): TwitchPrediction | undefined {
    return this.mine(this.predictions).find(({ status }) => status === "ACTIVE" || status === "LOCKED");
  }
  /** Those of the channel I am signed in to now. */
  private mine<T extends { channel: string }>(all: readonly T[]): T[] {
    return all.filter(({ channel }) => channel === this.world.onTwitch.me.id);
  }
  /** ShowSteward has asked to be told of them, which it does a moment after the rest. */
  async isHeard(): Promise<void> {
    await this.world.core();
    const { events, onTwitch, time } = this.world;
    const asked = (): boolean => events.subscriptions().some(({ type }) => type === "channel.prediction.end");
    if (onTwitch.isIn && !events.offline) for (let i = 0; i < 20 && !asked(); i++) await time.advance(250);
  }
  /** The last of this name: the same can be asked again. */
  called(kind: Kind, title: string): TwitchPoll | TwitchPrediction | undefined {
    return (kind === "poll" ? this.polls : this.predictions).findLast((one) => one.title === title);
  }

  // ------------------------------------------------------------ what happens on Twitch

  /** `startedAt`: one there was before, which nobody is told of. */
  startsPoll(
    title: string,
    choices: string[],
    { duration = 120, points = null, startedAt }: { duration?: number; points?: number | null; startedAt?: number } = {},
  ): TwitchPoll {
    const id = `poll-${++this.serial}`;
    const poll: TwitchPoll = {
      ...{ id, channel: this.world.onTwitch.me.id, title, points, duration, status: "ACTIVE", endedAt: null },
      choices: choices.map((choice, i) => ({ id: `${id}-${i + 1}`, title: choice, votes: 0, byPoints: 0 })),
      startedAt: startedAt ?? this.world.time.now(),
    };
    this.polls.push(poll);
    if (startedAt !== undefined) {
      poll.status = "COMPLETED";
      poll.endedAt = startedAt + duration * 1_000;
      return poll;
    }
    this.tells("channel.poll.begin", this.pollEvent(poll, "begin"));
    setTimeout(() => this.endsPoll(poll, "COMPLETED"), duration * 1_000);
    return poll;
  }
  votes(title: string, votes = 1): void {
    const { poll } = this;
    const choice = poll?.choices.find((one) => one.title === title);
    if (!poll || !choice) throw new Error(`Nobody can vote for "${title}". The poll has: ${poll?.choices.map((one) => one.title).join(" · ") ?? "ended"}`);
    choice.votes += votes;
    this.tells("channel.poll.progress", this.pollEvent(poll, "progress"));
  }
  /** `silent`: Twitch doesn't tell of it. */
  endsPoll(poll: TwitchPoll, status: Exclude<TwitchPoll["status"], "ACTIVE">, silent = false): void {
    if (poll.status !== "ACTIVE") return;
    poll.status = status;
    poll.endedAt = this.world.time.now();
    // Its reference has no word for a poll that was taken down: this is the one its list of polls has.
    if (!silent) this.tells("channel.poll.end", this.pollEvent(poll, "end"));
  }

  startsPrediction(title: string, outcomes: string[], window = 60): TwitchPrediction {
    const id = `prediction-${++this.serial}`;
    const prediction: TwitchPrediction = {
      ...{ id, channel: this.world.onTwitch.me.id, title, window, status: "ACTIVE", winner: null, lockedAt: null, endedAt: null },
      outcomes: outcomes.map((outcome, i) => ({ id: `${id}-${i + 1}`, title: outcome, points: 0, people: 0 })),
      startedAt: this.world.time.now(),
    };
    this.predictions.push(prediction);
    this.tells("channel.prediction.begin", this.predictionEvent(prediction, "begin"));
    setTimeout(() => this.locks(prediction), window * 1_000);
    return prediction;
  }
  predicts(title: string, points: number, people = 1): void {
    const { prediction } = this;
    const outcome = prediction?.status === "ACTIVE" ? prediction.outcomes.find((one) => one.title === title) : undefined;
    if (!prediction || !outcome) throw new Error(`Nobody can put points on "${title}"`);
    outcome.points += points;
    outcome.people += people;
    this.tells("channel.prediction.progress", this.predictionEvent(prediction, "progress"));
  }
  locks(prediction: TwitchPrediction): void {
    if (prediction.status !== "ACTIVE") return;
    prediction.status = "LOCKED";
    prediction.lockedAt = this.world.time.now();
    this.tells("channel.prediction.lock", this.predictionEvent(prediction, "lock"));
  }
  private endsPrediction(prediction: TwitchPrediction, winner: string | null): void {
    prediction.status = winner === null ? "CANCELED" : "RESOLVED";
    prediction.winner = winner;
    prediction.endedAt = this.world.time.now();
    this.tells("channel.prediction.end", this.predictionEvent(prediction, "end"));
  }

  /** After the answer to what brought it about, as it is there. */
  private tells(type: string, event: Record<string, unknown>): void {
    const { events, onTwitch } = this.world;
    setImmediate(() => {
      if (events.subscriptions().some((one) => one.type === type)) events.notify(type, { ...onTwitch.channel, ...event });
    });
  }
  private pollEvent(poll: TwitchPoll, phase: "begin" | "progress" | "end"): Record<string, unknown> {
    const ends = poll.startedAt + poll.duration * 1_000;
    return {
      id: poll.id,
      title: poll.title,
      choices: poll.choices.map(({ id, title, votes, byPoints }) => ({
        ...{ id, title },
        ...(phase === "begin" ? {} : { bits_votes: 0, channel_points_votes: byPoints, votes }),
      })),
      bits_voting: { is_enabled: false, amount_per_vote: 0 },
      channel_points_voting: { is_enabled: poll.points !== null, amount_per_vote: poll.points ?? 0 },
      started_at: iso(poll.startedAt),
      ...(phase === "end" ? { status: poll.status.toLowerCase(), ended_at: iso(poll.endedAt) } : { ends_at: iso(ends) }),
    };
  }
  private outcomesOf({ outcomes, status, winner }: TwitchPrediction): Record<string, unknown>[] {
    const { name, points: won } = this.mostWon;
    return outcomes.map(({ id, title, points, people }, i) => ({
      ...{ id, title, color: outcomes.length === 2 && i === 1 ? "pink" : "blue", users: people, channel_points: points },
      top_predictors:
        status === "RESOLVED" && winner === id && people > 0
          ? [{ user_id: "7001", user_login: name.toLowerCase(), user_name: name, channel_points_used: won ?? points, channel_points_won: won ?? points }]
          : [],
    }));
  }
  private predictionEvent(prediction: TwitchPrediction, phase: "begin" | "progress" | "lock" | "end"): Record<string, unknown> {
    const { id, title, startedAt, window, lockedAt, endedAt, winner, status } = prediction;
    return {
      ...{ id, title, started_at: iso(startedAt) },
      outcomes:
        phase === "begin" ? prediction.outcomes.map(({ id, title }, i) => ({ id, title, color: i === 1 ? "pink" : "blue" })) : this.outcomesOf(prediction),
      ...(phase === "lock" ? { locked_at: iso(lockedAt) } : {}),
      ...(phase === "end"
        ? { status: status.toLowerCase(), winning_outcome_id: winner ?? "", ended_at: iso(endedAt) }
        : phase === "lock"
          ? {}
          : { locks_at: iso(startedAt + window * 1_000) }),
    };
  }

  // ------------------------------------------------------------ how Twitch answers

  private pollRow(poll: TwitchPoll): Record<string, unknown> {
    const { me } = this.world.onTwitch;
    return {
      ...{ id: poll.id, broadcaster_id: me.id, broadcaster_name: me.name, broadcaster_login: me.login, title: poll.title },
      choices: poll.choices.map(({ id, title, votes, byPoints }) => ({ id, title, votes, channel_points_votes: byPoints, bits_votes: 0 })),
      ...{ bits_voting_enabled: false, bits_per_vote: 0 },
      ...{ channel_points_voting_enabled: poll.points !== null, channel_points_per_vote: poll.points ?? 0 },
      ...{ status: poll.status, duration: poll.duration, started_at: iso(poll.startedAt), ended_at: iso(poll.endedAt) },
    };
  }
  private predictionRow(prediction: TwitchPrediction): Record<string, unknown> {
    const { me } = this.world.onTwitch;
    const { id, title, winner, window, status, startedAt, endedAt, lockedAt } = prediction;
    return {
      ...{ id, broadcaster_id: me.id, broadcaster_name: me.name, broadcaster_login: me.login, title, winning_outcome_id: winner },
      outcomes: this.outcomesOf(prediction).map((one) => ({ ...one, color: String(one.color).toUpperCase() })),
      ...{ prediction_window: window, status, created_at: iso(startedAt), ended_at: iso(endedAt), locked_at: iso(lockedAt) },
    };
  }
  private answers(): void {
    const { twitch, onTwitch } = this.world;
    type Asked = { query: URLSearchParams; body: Record<string, unknown> };
    const route = (method: string, what: "polls" | "predictions", handler: (asked: Asked) => HttpResponse): void =>
      twitch.route(`${method} /helix/${what}`, (req, url, owner) => {
        const scopes = [`channel:manage:${what}`, ...(method === "GET" ? [`channel:read:${what}`] : [])];
        if (!scopes.some((scope) => owner.scopes.includes(scope))) return no(401, `Missing scope: ${scopes.join(" or ")}`);
        const body = req.body ? (JSON.parse(req.body) as Record<string, unknown>) : {};
        if ((url.searchParams.get("broadcaster_id") ?? body.broadcaster_id) !== onTwitch.me.id)
          return no(401, "The ID in broadcaster_id must match the user ID found in the request's OAuth token.");
        if (onTwitch.type === "") return no(403, "The broadcaster is not a partner or affiliate.");
        return handler({ query: url.searchParams, body });
      });
    const newest = <T>(all: readonly T[], { query }: Asked): T[] => all.toReversed().slice(0, Number(query.get("first") ?? 20));
    const titles = (all: unknown): string[] => (all as { title: string }[]).map(({ title }) => title);

    route("GET", "polls", (asked) => answer(200, { data: newest(this.mine(this.polls), asked).map((one) => this.pollRow(one)), pagination: {} }));
    route("POST", "polls", ({ body }) => {
      if (this.poll) return no(400, "The broadcaster already has a poll that's running; you may not create another poll until the current poll completes.");
      const points = body.channel_points_voting_enabled === true ? Number(body.channel_points_per_vote) : null;
      return answer(200, { data: [this.pollRow(this.startsPoll(String(body.title), titles(body.choices), { duration: Number(body.duration), points }))] });
    });
    route("PATCH", "polls", ({ body }) => {
      const poll = this.polls.find(({ id }) => id === body.id);
      if (!poll) return no(404, "The poll was not found.");
      if (poll.status !== "ACTIVE") return no(400, "The poll must be active to terminate or archive it.");
      this.endsPoll(poll, body.status === "ARCHIVED" ? "ARCHIVED" : "TERMINATED");
      return answer(200, { data: [this.pollRow(poll)] });
    });

    route("GET", "predictions", (asked) =>
      answer(200, { data: newest(this.mine(this.predictions), asked).map((one) => this.predictionRow(one)), pagination: {} }),
    );
    route("POST", "predictions", ({ body }) => {
      if (this.prediction) return no(400, "The broadcaster already has a prediction that's running.");
      return answer(200, { data: [this.predictionRow(this.startsPrediction(String(body.title), titles(body.outcomes), Number(body.prediction_window)))] });
    });
    route("PATCH", "predictions", ({ body }) => {
      const prediction = this.predictions.find(({ id }) => id === body.id);
      if (!prediction) return no(404, "The prediction was not found.");
      const { status } = prediction;
      if (status === "RESOLVED" || status === "CANCELED") return no(400, "The prediction has ended already.");
      if (body.status === "LOCKED") this.locks(prediction);
      else if (body.status === "CANCELED") this.endsPrediction(prediction, null);
      else if (prediction.outcomes.some(({ id }) => id === body.winning_outcome_id)) this.endsPrediction(prediction, String(body.winning_outcome_id));
      else return no(400, "The winning_outcome_id field is required when the status is RESOLVED.");
      return answer(200, { data: [this.predictionRow(prediction)] });
    });
  }
}
