/**
 * The streamer's own order of the channel point rewards (decision 109), in the settings area `reward-order`. Twitch has none that an
 * app can read or change: Get Custom Reward answers by id, which nobody chose. So ShowSteward keeps the ids in the order the streamer
 * puts them in, for its own lists. What isn't on Twitch any more stays in it unseen: it may be another channel's, which this copy
 * uses too.
 */
import type { Logger } from "../ports/index.js";
import { defineArea, type Settings } from "../settings/index.js";

export interface RewardOrderSettings {
  /** Rewards' ids on Twitch, the first on top. */
  order: string[];
}

/** Ten channels' worth. The oldest that nothing has been seen of go first. */
const MOST = 500;

export const rewardOrderArea = defineArea<RewardOrderSettings>({
  name: "reward-order",
  version: 1,
  defaults: { order: [] },
  parse(data) {
    if (typeof data !== "object" || data === null || Array.isArray(data)) throw new Error("the order of the rewards must be an object");
    const { order = [] } = data as { order?: unknown };
    if (!Array.isArray(order) || !order.every((id): id is string => typeof id === "string" && id !== "" && id.length <= 64))
      throw new Error("order must be a list of reward ids");
    return { order: [...new Set(order)].slice(0, MOST) };
  },
});

interface Ordered {
  id: string;
  title: string;
  cost: number;
}

export interface RewardOrder {
  /** These in the streamer's order. Those that have no place yet come last, the cheapest first. */
  arrange<T extends Ordered>(rewards: readonly T[]): T[];
  /** They are on Twitch: each that has no place yet gets the last. */
  seen(rewards: readonly Ordered[]): Promise<void>;
  /** Straight after this one, when it has a place; or else last. */
  add(id: string, after?: string): Promise<void>;
  drop(id: string): Promise<void>;
  /** In front of this one; null: last. */
  move(id: string, before: string | null): Promise<void>;
  /** The order was changed: here, or with another profile or a backup. Not for new ones that got the last places. */
  subscribe(listener: () => void): () => void;
}

export function createRewardOrder({ settings, logger }: { settings: Pick<Settings, "get" | "update" | "subscribe">; logger: Logger }): RewardOrder {
  const log = logger.child("reward-order");
  const now = (): readonly string[] => settings.get(rewardOrderArea).order;

  const save = async (change: (order: readonly string[]) => string[]): Promise<void> => {
    await settings.update(rewardOrderArea, ({ order }) => ({ order: change(order).slice(-MOST) }));
  };
  /** What Twitch has done is done, whether or not its place could be kept. */
  const keep = async (change: (order: readonly string[]) => string[]): Promise<void> => {
    try {
      await save(change);
    } catch (err) {
      log.warn("the order of the rewards could not be saved", { error: err instanceof Error ? err.message : String(err) });
    }
  };
  function arrange<T extends Ordered>(rewards: readonly T[]): T[] {
    const places = new Map(now().map((id, i) => [id, i]));
    const place = ({ id }: T): number => places.get(id) ?? places.size;
    return [...rewards].sort((a, b) => place(a) - place(b) || a.cost - b.cost || a.title.localeCompare(b.title, "en-GB", { sensitivity: "base" }));
  }

  return {
    arrange,
    async seen(rewards) {
      const known = new Set(now());
      const more = arrange(rewards.filter(({ id }) => !known.has(id))).map(({ id }) => id);
      if (more.length > 0) await keep((order) => [...order, ...more.filter((id) => !order.includes(id))]);
    },
    add: (id, after) =>
      keep((order) => {
        const others = order.filter((one) => one !== id);
        const at = after === undefined ? -1 : others.indexOf(after);
        others.splice(at < 0 ? others.length : at + 1, 0, id);
        return others;
      }),
    drop: (id) => keep((order) => order.filter((one) => one !== id)),
    move: (id, before) =>
      save((order) => {
        const others = order.filter((one) => one !== id);
        const at = before === null ? -1 : others.indexOf(before);
        others.splice(at < 0 ? others.length : at, 0, id);
        return others;
      }),
    subscribe(listener) {
      let was = now();
      return settings.subscribe(rewardOrderArea, () => {
        const is = now();
        const same = was.every((id, i) => is[i] === id);
        was = is;
        if (!same) listener();
      });
    },
  };
}
