/**
 * ShowSteward's own plugins on this PC (decision 44): the Stream Deck and Loupedeck plugins connect
 * by themselves, with nothing to paste, type or approve.
 *
 * While it runs, the Core writes a connection file to a fixed place in the user's own folders (the
 * Core's app/data-root.ts says where), whichever data folder it uses: the Remote API's loopback
 * port, the Core's process id and a key made fresh at each start. A plugin reads it, says which app
 * it is, and may look, control and moderate. The key works on the loopback listener only. It is
 * read from a file rather than left out because a web page can reach 127.0.0.1 but can't read a file.
 */
import { z } from "zod";
import { localAppIdSchema, type LocalAppId } from "./remote-api.js";
import { looksLikeRemoteToken } from "./remote-client.js";

/** The connection file's name. On a Mac its folder is the data folder too, so no data file may have this name. */
export const LOCAL_CONNECTION_FILE = "local-connection.json";
/** Overrides the connection file's folder, for the Core and the plugins: tests and throwaway copies. */
export const CONNECTION_DIR_ENV = "SHOWSTEWARD_CONNECTION_DIR";

/** What the connection file holds. The key is a secret: never logged, shown or sent to a window. */
export const localConnectionSchema = z.object({
  pid: z.number().int().positive(),
  port: z.number().int().min(1).max(65535),
  key: z.string().refine(looksLikeRemoteToken, "not a key"),
});
export type LocalConnection = z.output<typeof localConnectionSchema>;

/** Reads the connection file's text; null for anything that isn't one. */
export function parseLocalConnection(text: string): LocalConnection | null {
  try {
    const parsed = localConnectionSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export interface LocalApp {
  id: LocalAppId;
  version: string;
}

/** How an app says what it is, "loupedeck.1.1.0": in the header, or in a feed's subprotocol, so no "/" or space. */
export const localAppText = (app: LocalApp): string => `${app.id}.${app.version}`;

/** Reads `localAppText`; null for an app ShowSteward doesn't know, or none. */
export function parseLocalApp(text: string | null | undefined): LocalApp | null {
  const match = /^([a-z-]{1,32})\.(\d{1,6}(?:\.\d{1,6}){0,3})$/.exec(text ?? "");
  const id = localAppIdSchema.safeParse(match?.[1]);
  return id.success ? { id: id.data, version: match![2]! } : null;
}
