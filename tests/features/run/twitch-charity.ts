/** Twitch charity, as my channel has it: a campaign for a charity, which has no name of its own, and what viewers give to it. */
import { ME, PEOPLE } from "./people.js";
import type { Money } from "./donations-world.js";
import type { World } from "./world.js";

/** Twitch's own way of writing it: 1050 with 2 decimal places. */
const written = ({ value, currency }: Money) => ({ value: Math.round(value * 100), decimal_places: 2, currency });

export class TwitchCharity {
  private made = 0;
  private running: { id: string; charity: string; raised: Money; goal: number | null } | null = null;

  constructor(private readonly world: World) {
    world.twitch.route("GET /helix/charity/campaigns", () => ({
      status: 200,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ data: this.running ? [{ ...ME_THERE, ...this.now() }] : [] }),
    }));
  }

  /** What is said of it everywhere: in its events and when it is asked for. */
  private now(): Record<string, unknown> {
    const { id, charity, raised, goal } = this.running!;
    return {
      id,
      charity_name: charity,
      charity_description: "",
      charity_logo: "",
      charity_website: "https://charity.example",
      current_amount: written(raised),
      target_amount: goal === null ? null : written({ ...raised, value: goal }),
    };
  }
  private async says(what: "start" | "progress" | "stop"): Promise<void> {
    // Before the story it is only there when it is asked for.
    if (this.world.isRunning)
      await this.world.happens(`channel.charity_campaign.${what}`, { ...this.now(), [`${what}ed_at`]: new Date(this.world.time.now()).toISOString() });
  }

  async starts(charity: string, currency = "GBP"): Promise<void> {
    if (this.running?.charity === charity) return;
    this.running = { id: `campaign-${++this.made}`, charity, raised: { value: 0, currency }, goal: 500 };
    await this.says("start");
  }
  async stands(charity: string, raised: Money, goal: number | null): Promise<void> {
    if (this.running?.charity !== charity) await this.starts(charity, raised.currency);
    Object.assign(this.running!, { raised, goal });
    await this.says("progress");
  }
  async ends(): Promise<void> {
    await this.says("stop");
    this.running = null;
  }
  /** Returns what sends it once more. */
  async donates(name: string, amount: Money): Promise<() => Promise<void>> {
    if (!this.running) await this.starts("Cats Protection", amount.currency);
    const { id, charity, raised } = this.running!;
    const who = PEOPLE[name] ?? { id: String(9_000 + this.made), login: name.toLowerCase(), name };
    const event = {
      id: `gift-${++this.made}`,
      campaign_id: id,
      user_id: who.id,
      user_login: who.login,
      user_name: who.name,
      charity_name: charity,
      charity_description: "",
      charity_logo: "",
      charity_website: "https://charity.example",
      amount: written(amount),
    };
    raised.value += amount.value;
    const again = (): Promise<void> => this.world.happens("channel.charity_campaign.donate", event);
    // ShowSteward hears nothing while it is closed, and Twitch doesn't say it later.
    if (this.world.isRunning) await again();
    await this.says("progress");
    return again;
  }
}
const ME_THERE = { broadcaster_id: ME.id, broadcaster_login: ME.login, broadcaster_name: ME.name };
