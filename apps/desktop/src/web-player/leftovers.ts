/** Sign-ins left on disk by web player sites that are gone: ones removed while this process was not listening. */
import { readdir, rm } from "node:fs/promises";
import path from "node:path";

/** The start of a site's partition name (site-session.ts), which Electron makes its folder's name. */
export const SITE_PARTITION = "web-player-";

/** Deletes the folder of every site that is not one of `sites`, from Electron's "Partitions" folder. */
export async function clearLeftovers(partitions: string, sites: readonly string[]): Promise<void> {
  const known = new Set(sites.map((id) => `${SITE_PARTITION}${id}`.toLowerCase()));
  const found = await readdir(partitions).catch(() => []); // no site was ever opened
  const gone = found.filter((name) => name.startsWith(SITE_PARTITION) && !known.has(name.toLowerCase()));
  await Promise.all(gone.map((name) => rm(path.join(partitions, name), { recursive: true, force: true, maxRetries: 3 })));
}
