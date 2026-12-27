/** Wording for the dashboard's connection, health and update states. Pure. */
import type { ConnectionState, UpdateAction, UpdateSnapshot, UpdatesOffReason } from "../../bridge/api.js";
import { timeOfDay } from "../clock.js";

export function duration(seconds: number): string {
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h} h ${m} min` : m > 0 ? `${m} min ${s % 60} s` : `${s} s`;
}

export function clockTime(epochMs: number): string {
  return timeOfDay(epochMs, true);
}

/** What the top-bar pill and the banner say while the window is not connected to the Core. */
export const CONNECTION_LOOK: Readonly<
  Record<Exclude<ConnectionState, "connected">, { pill: string; tone: "warn" | "bad"; title: string; text: string; busy: boolean }>
> = {
  connecting: {
    pill: "Reconnecting…",
    tone: "warn",
    title: "The background service is not answering",
    text: "ShowSteward keeps trying to reconnect by itself. Overlays already in OBS keep their last state.",
    busy: true,
  },
  incompatible: {
    pill: "Version mismatch",
    tone: "bad",
    title: "This window and the background service are different versions",
    text: "Quit ShowSteward from the tray icon and open it again to finish updating.",
    busy: false,
  },
  closed: {
    pill: "Disconnected",
    tone: "bad",
    title: "The background service has stopped",
    text: "Open ShowSteward again to start it. Overlays stop showing new alerts until then.",
    busy: false,
  },
};

/** What the Updates card shows for one update state. `action`: the one button, if any. */
export interface UpdateLook {
  title: string;
  text: string;
  tone: "neutral" | "good" | "warn" | "bad" | "info";
  action: { kind: UpdateAction; label: string } | null;
  /** X-09's second choice beside the action: "When I next quit". */
  secondary: { kind: UpdateAction; label: string } | null;
  busy: boolean;
  /** 0 to 1 while downloading (or paused). */
  progress: number | null;
  /** X-09: an update is on its way, so "What's new" is worth a link. */
  whatsNew: boolean;
}

/** Why updating is off, in words: title, text, tone. */
const OFF_LOOK: Readonly<Record<UpdatesOffReason, readonly [string, string, UpdateLook["tone"]]>> = {
  development: ["Updates are off", "This copy runs from source, so it does not update itself.", "neutral"],
  "no-feed": ["Updates are off in this build", "This build has no update address. Install new versions by hand.", "neutral"],
  "unsigned-mac": [
    "This Mac build cannot update itself",
    "macOS installs updates only into apps signed by their developer, and this build is unsigned. Install new versions by hand.",
    "neutral",
  ],
  "bad-feed": ["Updates are off", "The update address set for this copy is not a usable https address.", "warn"],
};

const CHECK_AGAIN = { kind: "check", label: "Check for updates" } as const;
const TRY_AGAIN = { kind: "check", label: "Try again" } as const;

export function updateLook({ current, state, live, deferred }: UpdateSnapshot): UpdateLook {
  const look = (title: string, text: string, tone: UpdateLook["tone"], action: UpdateLook["action"] = null, busy = false): UpdateLook => ({
    title,
    text,
    tone,
    action,
    secondary: null,
    busy,
    progress: null,
    whatsNew: false,
  });
  switch (state.kind) {
    case "off": {
      const [title, text, tone] = OFF_LOOK[state.reason];
      return look(title, text, tone);
    }
    case "idle":
      return look("Not checked yet", `This is version ${current}.`, "neutral", CHECK_AGAIN);
    case "checking":
      return look("Checking for updates…", `This is version ${current}.`, "info", null, true);
    case "up-to-date":
      return look("ShowSteward is up to date", `Version ${current}, checked at ${clockTime(state.checkedAt)}.`, "good", CHECK_AGAIN);
    case "out":
      return {
        ...look(
          `Version ${state.version} is out`,
          `This is version ${current}, a test copy that isn't signed, so it never installs an update by itself. Install the new version by hand.`,
          "info",
          CHECK_AGAIN,
        ),
        whatsNew: true,
      };
    case "downloading":
      return {
        ...look(
          `Downloading version ${state.version}`,
          `${state.percent}% downloaded. You can carry on as normal.`,
          "info",
          { kind: "pause", label: "Pause" },
          true,
        ),
        progress: state.percent / 100,
        whatsNew: true,
      };
    case "paused":
      return {
        ...look(`Download paused: version ${state.version}`, `${state.percent}% downloaded. Resume when it suits you.`, "neutral", {
          kind: "resume",
          label: "Resume",
        }),
        progress: state.percent / 100,
        whatsNew: true,
      };
    case "ready":
      // X-09: never a restart while live; the update waits, with no countdown and nothing to dismiss.
      if (live)
        return {
          ...look(
            "ShowSteward never restarts while you are live",
            deferred
              ? `Version ${state.version} is ready and will wait. It installs after your stream ends, the next time you quit ShowSteward.`
              : `Version ${state.version} is ready and will wait until your stream ends. Then you choose when it installs.`,
            "good",
          ),
          whatsNew: true,
        };
      if (deferred)
        return {
          ...look(`Update ready: ${state.version}`, "It installs when you next quit ShowSteward. Your layout, queue and sign-ins are kept.", "info", {
            kind: "install",
            label: "Restart and update",
          }),
          whatsNew: true,
        };
      return {
        ...look(
          `Update ready: ${state.version}`,
          "ShowSteward restarts in a few seconds when you choose. Overlays, alerts and music stop briefly; your layout, queue and sign-ins are kept.",
          "info",
          { kind: "install", label: "Restart and update" },
        ),
        secondary: { kind: "later", label: "When I next quit" },
        whatsNew: true,
      };
    case "installing":
      return look(`Installing version ${state.version}…`, "ShowSteward closes and opens again by itself.", "info", null, true);
    case "error":
      switch (state.during) {
        case "check":
          return look(
            "The update check did not work",
            "ShowSteward could not reach the update server. It tries again when you next open a window.",
            "warn",
            TRY_AGAIN,
          );
        case "download":
          return look("The update did not download", "ShowSteward tries again when you next open a window.", "warn", TRY_AGAIN);
        case "verify":
          return look(
            "The update was refused",
            `The file on the update server isn't the genuine new version, so it won't be installed. ShowSteward is still on version ${current}.`,
            "bad",
            TRY_AGAIN,
          );
        case "install":
          return look("The update was not installed", `ShowSteward is still on version ${current} and running as before.`, "bad", TRY_AGAIN);
      }
  }
}
