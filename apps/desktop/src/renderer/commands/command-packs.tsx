/**
 * Picking command packs, shared by the setup wizard's W-10 and S-12's "Add from a pack" so the two can
 * never disagree: the packs as the Core has them (`commands.packs`), the cards to tick and adding them
 * (`commands.addPacks`). What is counted and said is in command-packs-format.ts.
 */
import { useCallback, useEffect, useId, useState, type ReactElement } from "react";
import type { AddCommandPacksResult, CommandPack, CommandPackId } from "@showsteward/protocol";
import { ArtThumb, Chip, Icon, useToaster, type ArtTone, type IconName } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { addedToast, commandsWord, freeIn } from "./command-packs-format.js";
import { failureText } from "./commands-format.js";

const PACK_ART: Readonly<Record<CommandPackId, { icon: IconName; tone: ArtTone }>> = {
  reactions: { icon: "sparkle", tone: "c" },
  replies: { icon: "chat", tone: "b" },
  "looking-after": { icon: "smile", tone: "d" },
};

export interface CommandPacksData {
  packs: CommandPack[] | null;
  /** Why they could not be read, in plain words. */
  problem: string | null;
  reload: () => Promise<void>;
}

/** The packs, read again after any change, which may take or free a word (a command, a rule, a counter, a built-in). */
export function useCommandPacks(connection: ConnectionState | null): CommandPacksData {
  const bridge = useBridge();
  const [packs, setPacks] = useState<CommandPack[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const reload = useCallback(async (): Promise<void> => {
    try {
      setPacks((await bridge.request("commands.packs", {})).packs);
      setProblem(null);
    } catch (err) {
      setProblem(failureText(err, "change"));
    }
  }, [bridge]);
  useEffect(() => {
    if (connection === "connected") void reload();
  }, [connection, reload]);
  useEffect(() => bridge.subscribe("settings.changed", () => void reload()), [bridge, reload]);
  return { packs, problem, reload };
}

/** Adds packs and says what was added. A stop part way is left to the caller (`problem`); a refusal throws. */
export function useAddPacks(): (packs: CommandPackId[], links?: { discord: string; socials: string }) => Promise<AddCommandPacksResult> {
  const bridge = useBridge();
  const toaster = useToaster();
  return async (packs, links = { discord: "", socials: "" }) => {
    const result = await bridge.request("commands.addPacks", { packs, ...links });
    if (result.problem === null) toaster.show({ kind: "done", ...addedToast(result) });
    return result;
  };
}

/** The packs' ticks: [ticked, set one]. */
export function useTicked(start: readonly CommandPackId[]): [ReadonlySet<CommandPackId>, (id: CommandPackId, on: boolean) => void] {
  const [ticked, setTicked] = useState<ReadonlySet<CommandPackId>>(() => new Set(start));
  return [ticked, (id, on) => setTicked((was) => new Set(on ? [...was, id] : [...was].filter((x) => x !== id)))];
}

export interface PackCardsProps {
  packs: readonly CommandPack[];
  ticked: ReadonlySet<CommandPackId>;
  onTick: (id: CommandPackId, on: boolean) => void;
  /** "chips": W-10, each command as a chip. "lines": S-12's dialog, the names on one line. */
  look: "chips" | "lines";
}

/** The packs as cards to tick. A pack whose words are all taken has nothing to add, so it can't be ticked. */
export function PackCards({ packs, ticked, onTick, look }: PackCardsProps): ReactElement {
  return (
    <>
      {packs.map((pack) => (
        <PackCard key={pack.id} pack={pack} on={ticked.has(pack.id) && freeIn(pack) > 0} onTick={(on) => onTick(pack.id, on)} look={look} />
      ))}
    </>
  );
}

function PackCard({ pack, on, onTick, look }: { pack: CommandPack; on: boolean; onTick: (on: boolean) => void; look: "chips" | "lines" }): ReactElement {
  const ids = useId();
  const all = pack.commands.length;
  const there = all - freeIn(pack);
  const full = there === all;
  const art = PACK_ART[pack.id];
  return (
    <button
      type="button"
      className={["card pick pack-card", on && "on", full && "is-full"].filter(Boolean).join(" ")}
      aria-pressed={on}
      aria-disabled={full ? "true" : undefined}
      aria-labelledby={`${ids}-name`}
      aria-describedby={`${ids}-about ${ids}-there`}
      onClick={() => {
        if (!full) onTick(!on);
      }}
    >
      <span className="row">
        {look === "chips" ? <Icon name={art.icon} /> : <ArtThumb icon={art.icon} tone={art.tone} width={56} />}
        <span className="grow">
          <b id={`${ids}-name`}>{pack.name}</b>
          <span className="muted small" id={`${ids}-about`}>
            {look === "chips" ? pack.text : `${pack.commands.map((c) => `!${c.name}`).join(", ")} · built in`}
          </span>
        </span>
        {look === "chips" && (full ? <Chip tone="good">Added</Chip> : <Chip>{commandsWord(all)}</Chip>)}
      </span>
      {look === "chips" ? (
        <span className="row wrap pack-chips" id={`${ids}-there`}>
          {pack.commands.map((c) => (
            <Chip key={c.name} className={c.taken ? "pack-there" : undefined} icon={c.taken ? "check" : undefined}>
              <span className="mono">!{c.name}</span>
              {c.taken && <span className={full ? "sr-only" : undefined}>already there</span>}
            </Chip>
          ))}
        </span>
      ) : (
        <span className="small dim pack-there-line" id={`${ids}-there`}>
          {there === 0 ? commandsWord(all) : full ? `All ${all} already added` : `${there} of ${all} already added`}
        </span>
      )}
    </button>
  );
}
