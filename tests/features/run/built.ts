/** What the build writes beside the program: here, only for a story about it. */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { collectComponents, COMPONENTS_FILE, type ComponentsFile, type ShippedComponent } from "../../../apps/desktop/src/notices/components.js";

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
export const APP = path.join(REPO, "apps", "desktop");

let shipped: Promise<ShippedComponent[]> | null = null;
/** What ShowSteward is made with, as the build lists it; read once for all these scenarios. */
export const components = (): Promise<ShippedComponent[]> => (shipped ??= collectComponents(APP));
export async function writeComponents(buildDir: string): Promise<void> {
  const file: ComponentsFile = { format: "showsteward-components", formatVersion: 1, components: await components() };
  await mkdir(buildDir, { recursive: true });
  await writeFile(path.join(buildDir, COMPONENTS_FILE), JSON.stringify(file));
}
