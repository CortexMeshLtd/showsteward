/** What sets the event list and the tops going, besides one follow, sub, cheer, raid or donation (steps/shared): what is paid for in other ways. */
import "../donations/paying.js";
import type { Buys, Money } from "../../run/donations-world.js";
import type { Person } from "../../run/people.js";
import { Given, Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { STARTER_ALERT_IDS } from "../../../../packages/core/src/starter-rules/index.js";
import { alertsIn, inWords, lane, type Alert } from "../shared/alerts.js";
import { undoes } from "../shared/undo.js";

const pays = (world: World, { name }: { name: string }, money: Money, buys: Buys): Promise<void> => world.donations.pays("kofi", { name, money, buys });
const pounds = (value: number): Money => ({ value, currency: "GBP" });
When("{donor} becomes a member", (world: World, who: { name: string }) => pays(world, who, pounds(3), { kind: "membership", first: true }));
When("{donor}'s membership renews", (world: World, who: { name: string }) => pays(world, who, pounds(3), { kind: "membership", first: false }));
When("{donor} orders {money} from my shop", (world: World, who: { name: string }, money: Money) => pays(world, who, money, { kind: "shop-order", count: 1 }));
When("{donor} asks for a commission", (world: World, who: { name: string }) => pays(world, who, pounds(30), { kind: "commission" }));

When("{who} times out {who} for {int} minutes", (world: World, by: Person, who: Person, minutes: number) => outs(world, by, who, minutes * 60));
When("{who} bans {who}", (world: World, by: Person, who: Person) => outs(world, by, who, null));
async function outs(world: World, by: Person, who: Person, seconds: number | null): Promise<void> {
  world.onTwitch.outs(who, seconds, by);
  await world.time.settle();
}

// ------------------------------------------------------------ their alerts

Given("all my alerts are off", async (world: World) => {
  for (const id of new Set(Object.values(STARTER_ALERT_IDS))) await world.puts((client) => client.request("alerts.setEnabled", { id, enabled: false }));
});
/** Playing, or waiting for its turn. */
When("I skip {who}'s {alert} alert", async (world: World, who: Person, alert: Alert) => {
  const { running, queued } = await lane(world);
  const it = [...running, ...queued].find(({ ruleId, label }) => ruleId === STARTER_ALERT_IDS[alert] && label.includes(who.name));
  if (!it) throw new Error(`${who.name} has no ${inWords(alert)} alert to skip`);
  await world.does((client) => client.request("queues.skip", { lane: "alerts", jobId: it.jobId }));
});
When("I start the tops again", (world: World) => world.does((client) => client.request("streamWidgets.resetTops", {})));
undoes(async (world, words) => {
  if (words !== "Tops started again. Undo puts them back.") return null;
  const client = await world.client();
  return (await client.request("streamWidgets.state", {})).tops.canUndo ? () => client.request("streamWidgets.undoResetTops", {}) : null;
});
When("I hold alerts", (world: World) => world.does((client) => client.request("queues.hold", { lane: "alerts" })));
When("I clear the alerts that are waiting", (world: World) => world.does((client) => client.request("queues.clear", { lane: "alerts" })));
Then("the test {alert} plays", (world: World, alert: Alert) =>
  world.time.sees(
    () => {
      const now = alertsIn(world).filter(({ card }) => card?.alert === alert);
      if (!now.some(({ test }) => test)) throw new Error(`No test ${inWords(alert)} has played, and ${now.length} real ones`);
    },
    100,
    // After the real ones before it.
    30_000,
  ),
);
