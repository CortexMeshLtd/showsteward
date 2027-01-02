/** Quitting from the tray icon while a backup is being made or is due, as the window program does it (window/backup-quit.ts). */
import { expect } from "vitest";
import { backupQuitWords, createBackupQuitGate, type BackupQuitAnswer } from "../../../../apps/desktop/src/window/backup-quit.js";
import { appSleep } from "../../run/app-sleep.js";
import { at } from "../../run/steps.js";
import { alsoAsked, type Question } from "../../run/telling.js";
import type { World } from "../../run/world.js";

const { When, Then } = at("core");

interface Quitting {
  question: Question | null;
  /** Nothing holds it any more. */
  goesOn: boolean;
}
const quitting = new WeakMap<World, Quitting>();
alsoAsked((world) => Promise.resolve([quitting.get(world)?.question ?? []].flat()));

When("I quit ShowSteward from the tray icon", async (world: World) => {
  const client = await world.client();
  const now: Quitting = { question: null, goesOn: false };
  quitting.set(world, now);
  const gate = createBackupQuitGate({
    state: () => client.request("backups.get", {}),
    begin: () => client.request("backups.runNow", {}),
    ask: (about) =>
      new Promise<BackupQuitAnswer>((answered) => {
        const { message, detail, wait, close } = backupQuitWords(about);
        const says = (answer: BackupQuitAnswer) => () => {
          now.question = null;
          answered(answer);
          return Promise.resolve();
        };
        now.question = { asks: message, why: detail, answers: { [wait]: says("wait"), [close]: says("close") } };
      }),
    sleep: appSleep,
  });
  void gate().then(() => (now.goesOn = true));
  await world.time.settle();
});
Then("ShowSteward is still open, and waits for the backup", async (world: World) => {
  await world.time.advance(5_000);
  expect(quitting.get(world)).toEqual({ question: null, goesOn: false });
});
Then("ShowSteward closes by itself", async (world: World) => {
  await world.time.sees(() => expect(quitting.get(world)?.goesOn, "nothing holds it any more").toBe(true), 100, 5_000);
  await world.closeShowSteward();
});
