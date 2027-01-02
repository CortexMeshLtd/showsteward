/** Discord in a scenario: made up, and what has arrived in my channel there. Nothing here can reach the real one. */
import { createFakeDiscord, type FakePost, type FakeWebhook } from "../../../packages/core/src/discord/testing.js";
import type { CoreDeps } from "../../../packages/core/src/app/core-deps.js";
import type { World } from "./world.js";

export class DiscordWorld {
  readonly it = createFakeDiscord();
  /** What ShowSteward has in place of the real one. */
  readonly instead: Partial<CoreDeps> = { discord: { fake: "http://fake.discord" }, discordHttp: this.it.http };
  /** The webhook I made for it last. */
  mine: FakeWebhook | null = null;
  /** How many posts there were before the story, and how many of all have been read. */
  private before = 0;
  private read = 0;

  constructor(private readonly world: World) {}

  /** I make a webhook in my channel's settings. */
  makeWebhook(name = "Stream alerts"): FakeWebhook {
    return (this.mine = this.it.addWebhook(name));
  }
  /** Connected before the story: the post that says so has been read. */
  async isConnected(webhook?: string): Promise<void> {
    const { address } = this.makeWebhook(webhook);
    const client = await this.world.client();
    const answer = await this.world.time.during(client.request("discord.connect", { address }));
    if (!answer.ok) throw new Error(`Discord isn't connected: ${answer.reason}`);
    this.before = this.read = this.it.posts().length;
  }
  /** Every post of the story. */
  posts(): FakePost[] {
    return this.it.posts().slice(this.before);
  }
  /** Those that nobody has read yet, and now somebody has. */
  arrived(): FakePost[] {
    const posts = this.it.posts().slice(this.read);
    this.read += posts.length;
    return posts;
  }
  /** While this is done, nothing gets to it. */
  async unheard(done: () => Promise<void>): Promise<void> {
    const { away } = this.it;
    this.it.away = true;
    await done();
    this.it.away = away;
  }
}
