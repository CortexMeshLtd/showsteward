/**
 * Is your stream family friendly? (mock-up W-26). Continue switches the whole lot on or leaves chat as it
 * is (`chatFilters.setFamily`, S-34's switch). Opened again it shows what is set now, and Continue changes
 * nothing that was not picked anew.
 */
import { useId, useState, type ReactElement } from "react";
import { CHAT_FILTER_IDS, SWEAR_LEVELS, type ChatFiltersState, type SwearLevel } from "@showsteward/protocol";
import { Button, Icon, Segmented, type IconName } from "@showsteward/ui";
import { useBridge, useTopic } from "../bridge.js";
import { countWords } from "../music/music-format.js";
import { AwayNote, StepFailed, stepProblem, useStepSave } from "./look-shared.js";
import { chosenSteps } from "./setup-facts.js";
import { SetupFrame } from "./setup-frame.js";
import type { SetupStepProps } from "./setup-step.js";

const CARDS: readonly { yes: boolean; icon: IconName; title: string; text: string }[] = [
  { yes: true, icon: "smile", title: "Yes, keep it clean", text: "Takes swearing, links, shouting and emote spam out of chat." },
  { yes: false, icon: "chat", title: "No, leave chat as it is", text: "Nothing is filtered. Your Twitch settings stay as they are." },
];

const LEVELS: Readonly<Record<SwearLevel, string>> = {
  strong: "Strong words",
  everyday: "Strong and everyday",
  everything: 'Everything, "damn" too',
};

const DOES = [
  "Messages that break the rules are deleted. People who keep going get a short time-out.",
  "Links are blocked, apart from YouTube, Twitch clips and your own.",
  "Swear words on your overlay and in alerts are covered with stars.",
  "Twitch's own AutoMod is made stricter, and the strongest words go on Twitch's blocked list.",
] as const;

/** What "No" leaves on, or puts back, when that is not simply nothing. */
function staysWords({ family, settings }: ChatFiltersState): string | null {
  if (family.on) return "What family friendly changed goes back to how it was.";
  const on = CHAT_FILTER_IDS.filter((id) => settings[id].on).length;
  return on > 0 ? `The ${countWords(on, "filter")} you switched on yourself ${on === 1 ? "stays" : "stay"} on.` : null;
}

export function FamilyStep({ connection, setup, back, done, skip }: SetupStepProps): ReactElement {
  const bridge = useBridge();
  const ids = useId();
  const filters = useTopic("chatFilters.state");
  const [picked, setPicked] = useState<boolean | null>(null);
  const [level, setLevel] = useState<SwearLevel | null>(null);
  const save = useStepSave();
  const isOn = filters?.family.on ?? false;
  const now = filters?.settings.swearing.level ?? "everyday";
  // "Yes" as drawn the first time. Once the step has been done, what is set.
  const yes = picked ?? (isOn || chosenSteps(setup).family !== "done");
  const strict = level ?? now;
  const stays = filters && staysWords(filters);

  const go = (): void =>
    void save.run(async () => {
      if (!filters) return null;
      if (yes ? !isOn || strict !== now : isOn) {
        try {
          await bridge.request("chatFilters.setFamily", yes ? { on: true, level: strict } : { on: false });
        } catch (err) {
          return stepProblem("Your choice was not saved", `switch family friendly ${yes ? "on" : "off"}`, err);
        }
      }
      await done();
      return null;
    });

  if (save.problem) return <StepFailed step="family" problem={save.problem} onRetry={go} onSkip={skip} onBack={() => save.setProblem(null)} />;
  return (
    <SetupFrame
      step="family"
      heading="Is your stream family friendly?"
      lead="For streams that children may watch, or if you would rather keep it clean."
      onBack={back}
      onSkip={() => void skip()}
      primary={<Button label="Continue" variant="primary" busy={save.busy} disabled={connection !== "connected" || !filters} onClick={go} />}
    >
      <div className="grid g2" role="radiogroup" aria-label="Is your stream family friendly?">
        {CARDS.map((card) => (
          <label key={card.title} className="card pick setup-pick">
            <input
              type="radio"
              className="sr-only"
              name={`${ids}-family`}
              checked={yes === card.yes}
              aria-label={card.title}
              aria-describedby={`${ids}-${String(card.yes)}`}
              onChange={() => setPicked(card.yes)}
            />
            <Icon name={card.icon} size="lg" />
            <span className="grow" id={`${ids}-${String(card.yes)}`}>
              <b>{card.title}</b>
              <span className="muted small">{card.text}</span>
              {!card.yes && stays && <span className="small setup-pick-more">{stays}</span>}
            </span>
          </label>
        ))}
      </div>
      {yes && (
        <div className="card col left">
          <b>How strict about swearing?</b>
          <Segmented
            label="How strict about swearing"
            options={SWEAR_LEVELS.map((l) => ({ label: LEVELS[l] }))}
            value={SWEAR_LEVELS.indexOf(strict)}
            onChange={(i) => setLevel(SWEAR_LEVELS[i] ?? "everyday")}
            className="setup-strict"
          />
          <div className="tick-list" role="list">
            {DOES.map((line) => (
              <div key={line} role="listitem">
                <Icon name="check" size="sm" className="ok" />
                <span className="grow">{line}</span>
              </div>
            ))}
          </div>
          {filters?.connected === false && <p className="small muted">Twitch isn&apos;t connected yet. Covering starts now, and the rest as soon as it is.</p>}
        </div>
      )}
      <p className="small dim">Your own messages and your mods&apos; are never touched. Change any of it in Studio → Stream → Chat filters.</p>
      <AwayNote connection={connection} />
    </SetupFrame>
  );
}
