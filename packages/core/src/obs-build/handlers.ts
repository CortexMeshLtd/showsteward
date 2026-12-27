/** Building in OBS as windows and assistants see it: the `obsBuild.*` and `obsBuilt.*` methods (decision record 20). */
import type { AppMethodHandlers } from "@showsteward/protocol";
import { IpcMethodError } from "../ipc/index.js";
import { ObsError } from "../obs/index.js";
import type { ObsBuilder } from "./builder.js";

export type ObsBuildMethod = Extract<keyof AppMethodHandlers, `obsBuild.${string}` | `obsBuilt.${string}`>;

/** OBS's failures in the window's terms: closed or busy is "try again", the rest is OBS saying no. */
function ipcError(err: unknown): unknown {
  if (!(err instanceof ObsError)) return err;
  if (err.code === "not-connected" || err.code === "timeout" || err.code === "busy") return new IpcMethodError("unavailable", err.message);
  return new IpcMethodError("bad_request", err.message);
}

const mapped =
  <A extends unknown[], R>(run: (...args: A) => Promise<R>) =>
  async (...args: A): Promise<R> => {
    try {
      return await run(...args);
    } catch (err) {
      throw ipcError(err);
    }
  };

const WITHOUT_OBS = "ShowSteward was started without OBS, so it can't build in OBS.";

export function createObsBuildHandlers(built: ObsBuilder | null): Pick<AppMethodHandlers, ObsBuildMethod> {
  const without = (): never => {
    throw new IpcMethodError("unavailable", WITHOUT_OBS);
  };
  const builder: ObsBuilder = built ?? {
    info: () => Promise.resolve({ connected: false, canvas: null, transitions: [], transition: null, kinds: [], problem: WITHOUT_OBS }),
    devices: without,
    check: without,
    build: without,
    chooseDevice: without,
    arrange: without,
    setTransition: without,
    built: () => Promise.resolve({ connected: false, rows: [], counts: { scenes: 0, sources: 0 } }),
    removeRow: without,
    undoBuild: without,
  };
  return {
    "obsBuild.info": mapped(() => builder.info()),
    "obsBuild.devices": mapped(({ kind }) => builder.devices(kind)),
    "obsBuild.check": mapped((params) => builder.check(params)),
    "obsBuild.build": mapped((params) => builder.build(params)),
    "obsBuild.chooseDevice": mapped(({ source, device, expect }) => builder.chooseDevice(source, device, expect)),
    "obsBuild.arrange": mapped((params) => builder.arrange(params)),
    "obsBuild.setTransition": mapped(({ name, durationMs, expect }) => builder.setTransition(name, durationMs, expect)),
    "obsBuilt.get": mapped(() => builder.built()),
    "obsBuilt.remove": mapped(({ row, anyway }) => builder.removeRow(row, anyway === true)),
    "obsBuilt.undo": mapped(({ build, anyway }) => builder.undoBuild(build, anyway === true)),
  };
}
