/**
 * What the relay hands the page (page.ts renders it as JSON in `<script type="application/json" id="mv-options">`),
 * read with zod like any other input. A page whose options don't pass shows nothing it can't back.
 */
import { modLoginSchema, mvPageOptionsSchema, type MvPageOptions } from "@showsteward/protocol/modview";

export type PageOptions = MvPageOptions;

export function readOptions(text: string | null | undefined): PageOptions | null {
  if (!text) return null;
  try {
    const parsed = mvPageOptionsSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** The page's own addresses: /mods, /mods/<channel>, /mods/<channel>/<area>. */
export interface Route {
  channel: string | null;
  area: string | null;
}

export function readPath(pathname: string): Route {
  const parts = pathname
    .replace(/^\/mods\/?/, "")
    .split("/")
    .filter((part) => part !== "");
  const channel = parts[0] !== undefined && modLoginSchema.safeParse(parts[0].toLowerCase()).success ? parts[0].toLowerCase() : null;
  const area = channel !== null && parts[1] !== undefined && /^[a-z]{1,20}$/.test(parts[1]) ? parts[1] : null;
  return { channel, area };
}

export const pathFor = (route: Route): string =>
  route.channel === null ? "/mods" : route.area === null || route.area === "home" ? `/mods/${route.channel}` : `/mods/${route.channel}/${route.area}`;
