/** What people did before the story, as Twitch tells of it: "subscribed at tier 1", "announced "hello" in green". */
import type { Person } from "../../run/people.js";
import { personCalled } from "../../run/people.js";
import { Given, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { chatNotice, gifts, raids } from "../shared/support.js";

type Does = (world: World, who: Person, found: string[]) => Promise<void>;
const DID: [RegExp, Does][] = [
  [/^followed me$/, (world, who) => world.happens("channel.follow", { ...user(who), followed_at: new Date(world.time.now()).toISOString() })],
  [/^subscribed at tier (\d)$/, (world, who, [tier]) => world.happens("channel.subscribe", { ...user(who), tier: `${tier}000`, is_gift: false })],
  [/^gifted (\d+) subs$/, (world, who, [count]) => gifts(world, who, Number(count))],
  [/^raided me with (\d+) viewers$/, (world, who, [viewers]) => raids(world, who, Number(viewers))],
  [/^said "(.+)", their first message ever$/, (world, who, [text]) => world.says(who, text!)],
  [
    /^announced "(.+)" in (\w+)$/,
    async (world, who, [text, colour]) => {
      const badges = who.badges.map((badge) => ({ set_id: badge, id: "1", info: "" }));
      await chatNotice(world, who, "announcement", { announcement: { color: colour!.toUpperCase() }, badges }, text);
    },
  ],
  [/^highlighted "(.+)" with points$/, (world, who, [text]) => world.onTwitch.says(who, text!, undefined, true)],
];
const user = (who: Person): Record<string, string> => ({ user_id: who.id, user_login: who.login, user_name: who.name });
Given("these people did this:", async (world: World, { rows }: Under) => {
  // Whoever the table doesn't say it of has chatted before all of this.
  for (const { who = "", did = "" } of rows) if (/^(announced|highlighted) /.test(did)) await world.says(personCalled(who), "good evening");
  for (const { who = "", did = "" } of rows) {
    const [does, found] =
      DID.flatMap(([words, does]): [Does, string[]][] => {
        const match = words.exec(did);
        return match ? [[does, match.slice(1)]] : [];
      })[0] ?? [];
    if (!does || !found) throw new Error(`Say what "${did}" is, in steps/chat/what-people-did.ts`);
    await does(world, personCalled(who), found);
  }
});
