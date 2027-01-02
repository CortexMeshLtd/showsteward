/** The mixer from elsewhere: my keyboard, my deck and my assistant. And an alert's sound by whose it is. */
import { expect } from "vitest";
import { alsoHeard } from "../../run/hearing.js";
import { asksTo, type Ask } from "../../run/assistant-asks.js";
import { exeOf } from "../../run/mixer-world.js";
import { Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { mixerNow, mixerSound } from "../shared/mixer.js";

When("I press the hotkey for {string}", (world: World, name: string) => world.decks.keyboard.press(name));
When("I press {string} for {string} on my deck", (world: World, name: string, sound: string) => world.decks.phone.press(`${name}: ${sound}`));

// ------------------------------------------------------------ my assistant

const changes = (args: Record<string, unknown>): Omit<Ask, "tool"> => ({ args });
asksTo(/^Turn the (.+) (?:up|down) to (\d+)$/, "change_mixer", (_world, _rows, sound, volume) => changes({ sound, volume: Number(volume) }));
asksTo(/^(Mute|Unmute) the (.+)$/, "change_mixer", (_world, _rows, how, sound) => changes({ sound, muted: how === "Mute" }));
asksTo(/^Make (.+) one of my games$/, "change_mixer", async (world, _rows, name) => {
  world.mixer.opens(name);
  const { apps } = await mixerSound(world, "Game");
  return changes({ sound: "Game", apps: [...apps.map(({ exe }) => exe), name] });
});
asksTo(/^Add (Google Chrome|Discord)$/, "change_mixer", (world, _rows, name) => {
  world.mixer.opens(name);
  return changes({ addApp: exeOf(name) });
});
asksTo(/^Switch the mixer (on|off)$/, "change_mixer", (_world, _rows, how) => changes({ on: how === "on" }));
/** No tool of its own has it, and by the action's name is the one way left. */
asksTo(/^Record 5 seconds of the Microphone$/, "run_action", () => changes({ action: "mixer.sample", what: "mic" }));
asksTo(/^Let the (.+) be heard in the scene$/, "change_mixer", async (world, _rows, sound) => {
  const { scenes, onAir } = await mixerNow(world);
  return changes({ sound, heardIn: [{ scene: scenes.find(({ uuid }) => uuid === onAir)!.name, heard: true }] });
});

// ------------------------------------------------------------ alerts and commands

/** "Kettle_Kat's follow alert": what sounds while it is shown, beside the sounds that are files of mine. */
alsoHeard(async (world, who) => {
  if (who !== "viewers" || !world.isRunning) return [];
  const { assets } = await (await world.client()).request("assets.list", { kind: "sound", origin: "mine" });
  const mine = new Set(assets.map(({ id }) => id));
  const [sound] = world.overlay.sounds().filter(({ asset }) => !mine.has(asset));
  return world.overlay.shows().flatMap(({ play }) => {
    if (!sound || play?.lane !== "alerts" || !play.card) return [];
    return [{ name: `${play.card.values.user}'s ${play.card.alert} alert`, loud: Math.round(sound.loud * 100) }];
  });
});
Then("the command {string} runs", async (world: World, name: string) => {
  const { id } = await world.commands.now(name);
  await world.time.sees(() => expect({ [name]: world.rules.timesRun(id).now }).toEqual({ [name]: 1 }), 100, 2_000);
});
