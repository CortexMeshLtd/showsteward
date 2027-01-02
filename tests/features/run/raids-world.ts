/** Other channels on Twitch, live or not, and my raids on them, as Twitch has them. */
import { createFakeRaids, type FakeRaidChannel, type FakeRaids, type FakeTwitch } from "../../../packages/core/src/twitch-fake/index.js";
import { systemClock } from "../../../packages/core/src/ports/index.js";
import { ME, personCalled, type Person } from "./people.js";
import type { World } from "./world.js";

/** What it answers that nothing else here does for other channels. Who people are is TwitchWorld's. */
const ITS_OWN = ["streams", "streams/followed", "channels", "search/channels", "raids"].map((path) => `/helix/${path}`);

export class RaidsWorld {
  private made: FakeRaids | null = null;
  language = "en";
  tags: string[] = [];
  /** By Twitch's own ids for them. */
  labels: string[] = [];
  constructor(private readonly world: World) {}

  /** From the first story of another channel on: until then the other stand-ins answer. */
  get it(): FakeRaids {
    if (this.made) return this.made;
    const { twitch } = this.world;
    const some = {
      route: (key: string, handler: Parameters<FakeTwitch["route"]>[1]) => {
        if (ITS_OWN.includes(key.split(" ")[1]!)) twitch.route(key, handler);
      },
    } as FakeTwitch;
    this.made = createFakeRaids(some, systemClock);
    this.made.state.channels.push(this.mine());
    return this.made;
  }
  /** My own channel, always as it is now. */
  private mine(): FakeRaidChannel {
    const { stats } = this.world;
    const own = (): { language: string; tags: string[]; labels: string[] } => this;
    return {
      id: ME.id,
      login: ME.login,
      name: ME.name,
      get labels() {
        return own().labels;
      },
      get gameId() {
        return stats.categoryId(stats.state.category);
      },
      get game() {
        return stats.state.category;
      },
      get language() {
        return own().language;
      },
      get tags() {
        return own().tags;
      },
      get title() {
        return stats.state.title;
      },
      get stream() {
        const { stream, title } = stats.state;
        return stream && { ...stream, title };
      },
    };
  }
  /** Another channel, there from now on, live or not. */
  channel(name: string): FakeRaidChannel & { who: Person } {
    const who = personCalled(name);
    const { channels } = this.it.state;
    let one = channels.find(({ id }) => id === who.id);
    if (!one)
      channels.push((one = { id: who.id, login: who.login, name: who.name, gameId: "", game: "", language: "en", tags: null, labels: [], stream: null }));
    return Object.assign(one, { who });
  }
}
