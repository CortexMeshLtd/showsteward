/** The warnings' state (`warnings.state`); null while the background service isn't there. */
import type { WarningsState } from "@showsteward/protocol";
import type { ConnectionState } from "../../bridge/api.js";
import { useTopic } from "../bridge.js";

export function useWarnings(connection: ConnectionState | null): WarningsState | null {
  const state = useTopic("warnings.state");
  return connection === "connected" ? state : null;
}
