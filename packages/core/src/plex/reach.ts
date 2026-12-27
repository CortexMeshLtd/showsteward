/**
 * The best way to a server: the home network first, then its outside address, then Plex's relay, which
 * is slow (spike 0.5). The home network gets a head start; the others are only tried when it has not
 * answered by then, and lose to it if it still does.
 */
import {
  failureOf,
  isRow,
  PlexCallError,
  readSections,
  textOf,
  type ConnectionKind,
  type PlexApi,
  type PlexConnection,
  type PlexFailure,
  type PlexSection,
} from "./api.js";

/** The home network answers at once or not at all; the trial's relay and outside address gave up at 5 s. */
const KNOCK_MS: Readonly<Record<ConnectionKind, number>> = { home: 2_500, outside: 5_000, relay: 5_000 };
const HEAD_START_MS = 800;
const SECTIONS_MS = 2_500;

export type Reached = { ok: true; connection: PlexConnection; sections: PlexSection[] };
export type Missed = { ok: false; failure: PlexFailure };

export interface Target {
  machineId: string;
  token: string | null;
  /** Best first. */
  connections: readonly PlexConnection[];
}

/** Is it there? `/identity`, as in the trial. Rejects when it is not. */
export async function knock(api: PlexApi, connection: PlexConnection, target: Target): Promise<void> {
  const answer = await api.json(connection.uri, "/identity", { token: target.token, timeoutMs: KNOCK_MS[connection.kind] });
  // Another server at an address this one used to have.
  const who = isRow(answer) && isRow(answer.MediaContainer) ? textOf(answer.MediaContainer.machineIdentifier) : "";
  if (who !== "" && who !== target.machineId) throw new PlexCallError("network");
}

export async function reach(api: PlexApi, target: Target): Promise<Reached | Missed> {
  const { token } = target;
  if (!token) return { ok: false, failure: "token" };
  const failures: PlexFailure[] = [];

  /** Each way that answers, best first, until one lists its libraries too. */
  const enter = async (ways: readonly PlexConnection[]): Promise<Reached | null> => {
    const answers = ways.map(async (connection) => {
      try {
        await knock(api, connection, target);
        return { connection, sections: readSections(await api.json(connection.uri, "/library/sections", { token, timeoutMs: SECTIONS_MS })) };
      } catch (err) {
        failures.push(failureOf(err));
        return null;
      }
    });
    for (const answer of answers) {
      const open = await answer;
      if (open) return { ok: true, ...open };
    }
    return null;
  };

  const home = target.connections.filter((c) => c.kind === "home");
  const rest = target.connections.filter((c) => c.kind !== "home");
  const atHome = enter(home);
  let timer: NodeJS.Timeout | undefined;
  const early = await Promise.race([atHome, new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), HEAD_START_MS)))]);
  clearTimeout(timer);
  if (early) return early;
  const away = enter(rest);
  const found = (await atHome) ?? (await away);
  if (found) return found;
  return { ok: false, failure: failures.find((f) => f === "token" || f === "starting" || f === "forbidden") ?? "network" };
}
