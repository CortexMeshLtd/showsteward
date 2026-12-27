/**
 * Plain-English diagnosis of a failed OBS connection, each with a fix, and the OBS version rule
 * (decision record 21: OBS 33 and later supported, OBS 32 allowed with a warning, older refused).
 * Menu names are OBS's own, so the streamer can find them.
 */
import type { ConnectFailureKind } from "./client.js";

export type ObsProblemCode =
  | "not-running"
  | "server-off"
  /** Refused, and ShowSteward cannot tell whether OBS is closed or its server is off. */
  | "not-reachable"
  | "password-needed"
  | "wrong-password"
  | "port-in-use"
  | "too-old"
  /** Anything else: OBS answered oddly or closed during the handshake. */
  | "unexpected";

export interface ObsProblem {
  code: ObsProblemCode;
  /** What is wrong, in plain words. */
  message: string;
  /** What to do about it. */
  fix: string;
}

/** Where the password came from: OBS's own settings file, typed into ShowSteward, or none. */
export type PasswordSource = "obs" | "typed" | "none";

export interface DiagnosisContext {
  port: number;
  passwordSource: PasswordSource;
  /** What OBS's settings file says about the server: true on, false off, null unknown or no file. */
  serverEnabledInFile: boolean | null;
  /** From the process probe; null when it could not tell. */
  obsRunning: boolean | null;
}

const OPEN_SERVER_SETTINGS = "In OBS, open the Tools menu and choose WebSocket Server Settings";
const SHOW_CONNECT_INFO = `${OPEN_SERVER_SETTINGS}, click Show Connect Info, and copy the server password into ShowSteward's OBS settings.`;

export const OBS_32_WARNING = "You are on OBS 32. Some things may not work. Updating OBS is recommended.";
export const TOO_OLD_MESSAGE = "Your OBS is too old.";

/** The first OBS version that is fully supported, and the oldest that is allowed. */
export const SUPPORTED_OBS_MAJOR = 33;
export const OLDEST_ALLOWED_OBS_MAJOR = 32;

export type VersionVerdict = "supported" | "warning" | "too-old";

/** Judges OBS's own version ("33.0.3"). A version that cannot be read is given the benefit of the doubt. */
export function judgeObsVersion(major: number | null): VersionVerdict {
  if (major === null || major >= SUPPORTED_OBS_MAJOR) return "supported";
  return major >= OLDEST_ALLOWED_OBS_MAJOR ? "warning" : "too-old";
}

export function tooOldProblem(obsVersion: string): ObsProblem {
  return {
    code: "too-old",
    message: TOO_OLD_MESSAGE,
    fix: `You have OBS ${obsVersion}. ShowSteward needs OBS ${OLDEST_ALLOWED_OBS_MAJOR} or later, and works best with OBS ${SUPPORTED_OBS_MAJOR} or later. Updating is free and keeps your scenes and settings.`,
  };
}

export function diagnose(kind: ConnectFailureKind, ctx: DiagnosisContext): ObsProblem {
  switch (kind) {
    case "refused":
      if (ctx.serverEnabledInFile === false) {
        return {
          code: "server-off",
          message: "OBS's remote control (its WebSocket server) is switched off, so ShowSteward cannot connect.",
          fix: `${OPEN_SERVER_SETTINGS}, tick Enable WebSocket server, and click OK. ShowSteward connects by itself after that.`,
        };
      }
      if (ctx.obsRunning === false) {
        return { code: "not-running", message: "OBS is not open.", fix: "Open OBS. ShowSteward connects by itself when it starts." };
      }
      if (ctx.obsRunning === true) {
        return {
          code: "server-off",
          message: `OBS is open, but its remote control (its WebSocket server) is not answering on port ${ctx.port}.`,
          fix: `${OPEN_SERVER_SETTINGS}, make sure Enable WebSocket server is ticked and the server port is ${ctx.port}, and click OK.`,
        };
      }
      return {
        code: "not-reachable",
        message: "ShowSteward cannot reach OBS. Either OBS is not open, or its remote control (its WebSocket server) is switched off.",
        fix: `Open OBS. If it is already open, ${OPEN_SERVER_SETTINGS.charAt(0).toLowerCase()}${OPEN_SERVER_SETTINGS.slice(1)} and tick Enable WebSocket server.`,
      };
    case "not-obs":
      return {
        code: "port-in-use",
        message: `Another program on this computer is using port ${ctx.port}, so ShowSteward cannot reach OBS there.`,
        fix: `${OPEN_SERVER_SETTINGS}, change the server port to a free number such as 4466, and click OK. ShowSteward picks up the new port by itself.`,
      };
    case "password-needed":
      return {
        code: "password-needed",
        message: "OBS asks for a password, and ShowSteward could not find it in OBS's settings.",
        fix: SHOW_CONNECT_INFO,
      };
    case "wrong-password":
      return ctx.passwordSource === "typed"
        ? { code: "wrong-password", message: "OBS did not accept the password typed into ShowSteward.", fix: SHOW_CONNECT_INFO }
        : {
            code: "wrong-password",
            message: "OBS did not accept the password saved in its own settings. It may have been changed while OBS was open.",
            fix: `Restart OBS. If that does not help: ${SHOW_CONNECT_INFO.charAt(0).toLowerCase()}${SHOW_CONNECT_INFO.slice(1)}`,
          };
    case "rpc-unsupported":
      return {
        code: "too-old",
        message: "This OBS speaks a version of the remote control that ShowSteward does not understand.",
        fix: "Update OBS to the latest version from obsproject.com, and update ShowSteward too.",
      };
    case "closed":
    case "other":
      return {
        code: "unexpected",
        message: "OBS closed the connection before it was ready. This happens while OBS is starting or closing.",
        fix: "Wait a moment: ShowSteward tries again by itself. If this keeps happening, restart OBS.",
      };
  }
}
