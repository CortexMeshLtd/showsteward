/**
 * Add some chat commands (mock-up W-10): the three packs, and the two links for !discord and !socials. The
 * button adds what is ticked (`commands.addPacks`) and moves on. Opened again after adding, the packs show
 * what is there and nothing is ticked. "Import a pack file" (under the packs) opens a .showsteward-pack file from a
 * friend and shows what is inside before anything is added (commands/pack-file.tsx), as S-12's does.
 */
import { useEffect, useId, useState, type ReactElement } from "react";
import { Banner, Button, Icon } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { addCount, bangs, commandsWord, linksWanted, packsToAdd } from "../commands/command-packs-format.js";
import { PackCards, useAddPacks, useCommandPacks, useTicked } from "../commands/command-packs.js";
import { usePackFileImport } from "../commands/pack-file.js";
import { AwayNote, StepFailed, stepProblem, useStepSave } from "./look-shared.js";
import { chosenSteps } from "./setup-facts.js";
import { SetupFrame } from "./setup-frame.js";
import type { SetupStepProps } from "./setup-step.js";

/** The longest the Core takes (protocol, command-packs.ts). */
const MAX_LINK = 300;
/** The streamer's own commands shown before "and N more". */
const MINE_SHOWN = 12;

const BOXES = {
  discord: { label: "Discord invite", placeholder: "https://discord.gg/…" },
  socials: { label: "Where else to find you", placeholder: "YouTube: …, Instagram: …" },
} as const;

/** The streamer's own commands that are in no pack, shown above the packs (W-25 "The later steps know what came in"). */
function useMine(connection: ConnectionState | null, inPacks: readonly string[] | null): string[] {
  const bridge = useBridge();
  const [names, setNames] = useState<string[]>([]);
  useEffect(() => {
    if (connection !== "connected") return;
    let current = true;
    bridge.request("commands.list", {}).then(
      ({ commands }) => {
        if (current) setNames(commands.filter((c) => !c.builtIn).map((c) => c.name));
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [bridge, connection]);
  return inPacks ? names.filter((n) => !inPacks.includes(n)) : [];
}

export function CommandsStep({ connection, setup, back, done, skip }: SetupStepProps): ReactElement {
  const ids = useId();
  const { packs, problem: unread, reload } = useCommandPacks(connection);
  const add = useAddPacks();
  // Ticked as drawn the first time. Once the step has been done, nothing more is added unless it is ticked.
  const [ticked, tick] = useTicked(chosenSteps(setup).commands === "done" ? [] : ["reactions", "replies"]);
  const [links, setLinks] = useState({ discord: "", socials: "" });
  const save = useStepSave();
  const mine = useMine(connection, packs && packs.flatMap((p) => p.commands.map((c) => c.name)));
  const count = packs ? addCount(packs, ticked) : 0;
  const boxes = packs ? linksWanted(packs, ticked) : [];
  const ready = connection === "connected" && packs !== null;
  const packFile = usePackFileImport(() => void reload());

  const go = (): void =>
    void save.run(async () => {
      if (!ready) return null;
      if (count > 0) {
        const wanted = packsToAdd(packs, ticked);
        const tried = `add the packs ${wanted.join(", ")}`;
        try {
          const { problem } = await add(wanted, links);
          if (problem !== null) return { ...stepProblem("Not every command was added", tried, new Error(problem)), text: problem };
        } catch (err) {
          return stepProblem("The commands were not added", tried, err);
        }
      }
      await done();
      return null;
    });

  if (save.problem) return <StepFailed step="commands" problem={save.problem} onRetry={go} onSkip={skip} onBack={() => save.setProblem(null)} />;
  return (
    <SetupFrame
      step="commands"
      heading="Add some chat commands"
      lead="Packs are ready-made commands your viewers can type. Pick as many as you like."
      onBack={back}
      onSkip={() => void skip()}
      primary={<Button label={count > 0 ? `Add ${commandsWord(count)}` : "Continue"} variant="primary" busy={save.busy} disabled={!ready} onClick={go} />}
    >
      {unread && connection === "connected" && (
        <Banner
          tone="warn"
          title="The packs could not be loaded"
          text={unread}
          asWritten
          actions={<Button label="Try again" size="sm" onClick={() => void reload()} />}
        />
      )}
      {mine.length > 0 && (
        <div className="card">
          <b>Your commands</b>
          <div className="muted small">You already have these. They stay as they are.</div>
          <div className="row wrap pack-chips">
            {mine.slice(0, MINE_SHOWN).map((name) => (
              <span key={name} className="chip">
                <span className="mono">!{name}</span>
              </span>
            ))}
            {mine.length > MINE_SHOWN && <span className="chip">and {mine.length - MINE_SHOWN} more</span>}
          </div>
        </div>
      )}
      <div className="col setup-packs" role="group" aria-label="Packs">
        {packs && <PackCards packs={packs} ticked={ticked} look="chips" onTick={tick} />}
      </div>
      <button
        type="button"
        className="card pick pack-card pack-import"
        disabled={connection !== "connected" || packFile.choosing}
        onClick={() => void packFile.choose()}
      >
        <span className="row">
          <Icon name="download" size="lg" />
          <span className="grow">
            <b>Import a pack file</b>
            <span className="small muted">From a friend or the community. Media and settings only, never code.</span>
          </span>
        </span>
      </button>
      {packFile.dialog}
      {boxes.length > 0 && (
        <div className="card col">
          <b>Your links, for {bangs(boxes)}</b>
          <div className="grid g2">
            {boxes.map((box) => (
              <div className="field" key={box}>
                <label htmlFor={`${ids}-${box}`}>{BOXES[box].label}</label>
                <input
                  id={`${ids}-${box}`}
                  className="input"
                  placeholder={BOXES[box].placeholder}
                  maxLength={MAX_LINK}
                  autoComplete="off"
                  spellCheck="false"
                  aria-describedby={`${ids}-empty`}
                  value={links[box]}
                  onChange={(event) => {
                    const { value } = event.currentTarget;
                    setLinks((was) => ({ ...was, [box]: value }));
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.nativeEvent.isComposing) go();
                  }}
                />
              </div>
            ))}
          </div>
          <p className="small dim" id={`${ids}-empty`}>
            Leave one empty and its command stays switched off until you fill it in.
          </p>
        </div>
      )}
      <Banner
        tone="neutral"
        icon="edit"
        title="Everything here can be edited later"
        text="Rename a command, change its reply, cooldown or animation, or delete it, in Studio → Stream → Commands."
      />
      <AwayNote connection={connection} />
    </SetupFrame>
  );
}
