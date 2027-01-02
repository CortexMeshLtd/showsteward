/** The Studio's own box to choose a file in: one I have in Your files, or one of my computer's, which "Add a …" in it brings in first. */
import { expect } from "vitest";
import { whereIs } from "./my-files.js";
import type { World } from "./world.js";

/** Whether it was chosen there: where the computer's own window is what is open, it wasn't. */
export async function pickedInTheStudio(world: World, name: string): Promise<boolean> {
  if (!world.windows.isOpen() || world.windows.computer.isAsking) return false;
  const { page } = world.windows.front();
  const box = page.locator("dialog.as-picker:modal");
  if ((await box.count()) === 0) return false;
  const row = box.locator("button[aria-pressed]").filter({ has: page.getByText(name, { exact: true }) });
  if ((await row.count()) > 0) await row.click();
  else {
    const file = await whereIs(world, name);
    await box.getByRole("button", { name: /^Add a / }).click();
    await world.time.sees(() => expect(world.windows.computer.isAsking, "a window of the computer's to choose a file in").toBe(true), 50);
    void world.windows.computer.choose(file);
    // A video is converted first, which takes a while.
    await world.time.sees(async () => expect(await box.locator("button[aria-pressed=true]").count(), `"${name}" is added`).toBe(1), 1_000, 3 * 60_000);
  }
  await world.moment();
  await box.getByRole("button", { name: "Use this one" }).click();
  await world.moment();
  return true;
}
