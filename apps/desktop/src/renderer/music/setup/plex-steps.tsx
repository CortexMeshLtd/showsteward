/**
 * The steps of connecting Plex, apart from any page's frame: signing in on plex.tv, the code to compare,
 * the list of servers and which libraries to include. S-M09 in the Studio (connect-plex.tsx) and the
 * setup wizard's W-13 (renderer/setup/music-plex-step.tsx) are drawn from them, so they work the same.
 */
import { useEffect, useRef, useState, type ReactElement } from "react";
import type { MusicLabel, PlexState } from "@showsteward/protocol";
import { Banner, Button } from "@showsteward/ui";
import { useBridge } from "../../bridge.js";
import { codeGroups, type PlexLibrary } from "./plex-format.js";
import { toInclude, type Plex } from "./use-plex.js";

export type PlexStep = "start" | "approve" | "server" | "libraries" | "connected";

/** The step what the Core says puts the streamer on. */
export function plexStep(state: PlexState): PlexStep {
  switch (state.account.status) {
    case "signed-out":
    case "needs-sign-in":
      return "start";
    case "awaiting-approval":
      return "approve";
    case "signed-in":
      if (!state.server) return "server";
      return state.libraries.some((l) => l.included) ? "connected" : "libraries";
  }
}

export const openPlex = (url: string): void => {
  // Only Plex's own pages, whatever the Core was told.
  if (isPlexPage(url)) window.open(url, "_blank", "noopener");
};
export function isPlexPage(url: string): boolean {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === "https:" && (hostname === "plex.tv" || hostname.endsWith(".plex.tv"));
  } catch {
    return false;
  }
}

/** Starts a sign-in and opens its page in the browser; `again` gives up one that is waiting, for a new code. True once it waits. */
export function usePlexSignIn(plex: Plex, say?: (why: string) => void): (options?: { again?: boolean }) => Promise<boolean> {
  const bridge = useBridge();
  return ({ again = false } = {}) =>
    plex.run(
      "sign-in",
      "Plex could not be reached",
      async () => {
        if (again) await bridge.request("plex.cancelSignIn", {});
        const next = await bridge.request("plex.signIn", {});
        plex.live.put(next);
        if (next.account.status === "awaiting-approval") openPlex(next.account.url);
      },
      say,
    );
}

/** The code to compare with the one on Plex's page: in groups, as it is 25 characters long. */
export function PlexCode({ code }: { code: string }): ReactElement {
  const groups = codeGroups(code);
  return (
    <div className="music-code" aria-label={`Code ${groups.map((group) => group.split("").join(" ")).join(", ")}`} role="img">
      {groups.map((group, i) => (
        <span key={i}>{group}</span>
      ))}
    </div>
  );
}

/** Asks Plex for the servers; by itself only once, when a page opens without a list. */
export function useFindServers(plex: Plex, state: PlexState | null, say?: (why: string) => void): () => void {
  const bridge = useBridge();
  const find = (): void =>
    void plex.run("find", "Your servers could not be listed", async () => plex.live.put(await bridge.request("plex.findServers", {})), say);
  const wanted = plex.live.connected && state?.account.status === "signed-in" && state.servers === null;
  const asked = useRef(false);
  useEffect(() => {
    if (!wanted) asked.current = false;
    else if (!asked.current) {
      asked.current = true;
      find();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `find` is new each time it draws; only a missing list asks
  }, [wanted]);
  return find;
}

export interface LibraryPicks {
  /** As they are ticked and labelled now. */
  libraries: PlexLibrary[];
  chosen: PlexLibrary[];
  /** They differ from what the Core includes. */
  changed: boolean;
  set: (key: string, change: { included?: boolean; label?: MusicLabel }) => void;
  save: () => Promise<void>;
}

/** Which libraries are ticked, until they are saved. Nothing included yet means a new server: everything is ticked to start with. */
export function useLibraryPicks(plex: Plex, state: PlexState): LibraryPicks {
  const bridge = useBridge();
  const fresh = !state.libraries.some((l) => l.included);
  const [picked, setPicked] = useState<Readonly<Record<string, { included?: boolean; label?: MusicLabel }>>>({});
  const libraries = state.libraries.map((l) => ({ ...l, included: fresh || l.included, ...picked[l.key] }));
  return {
    libraries,
    chosen: libraries.filter((l) => l.included),
    changed: libraries.some((l, i) => l.included !== state.libraries[i]!.included || l.label !== state.libraries[i]!.label),
    set: (key, change) => setPicked((was) => ({ ...was, [key]: { ...was[key], ...change } })),
    async save() {
      await bridge.request("plex.setLibraries", { libraries: toInclude(libraries) });
      await plex.live.refresh();
    },
  };
}

/** The server has no music library that can be used. */
export function NoLibraries({ plex, server }: { plex: Plex; server: string | undefined }): ReactElement {
  const bridge = useBridge();
  return (
    <Banner
      tone="warn"
      title={`There is no music on ${server ?? "this server"} that ShowSteward can see`}
      asWritten
      text="Only music libraries are listed. Add one in Plex, then look again, or go back and pick another server."
      actions={
        <Button
          label="Look again"
          size="sm"
          disabled={!plex.live.connected}
          busy={plex.busy === "look"}
          onClick={() =>
            void plex.run("look", "The libraries could not be listed", async () => {
              await bridge.request("plex.sync", {});
              await plex.live.refresh();
            })
          }
        />
      }
    />
  );
}

export function NoServers({ disabled, onAgain }: { disabled: boolean; onAgain: () => void }): ReactElement {
  return (
    <Banner
      tone="warn"
      title="Plex shows no servers for you"
      text="Is Plex Media Server set up on one of your computers, and signed in with this Plex account?"
      actions={<Button label="Look again" size="sm" disabled={disabled} onClick={onAgain} />}
    />
  );
}
