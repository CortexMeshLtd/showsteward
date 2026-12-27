/** This window's connection to the background service, for what is drawn outside the shell. Null until it is known. */
import { useEffect, useState } from "react";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";

export function useConnection(): ConnectionState | null {
  const bridge = useBridge();
  const [connection, setConnection] = useState<ConnectionState | null>(null);
  useEffect(() => {
    let current = true;
    const stop = bridge.onConnectionChange(setConnection);
    void bridge.connectionState().then((state) => {
      if (current) setConnection(state);
    });
    return () => {
      current = false;
      stop();
    };
  }, [bridge]);
  return connection;
}
