/**
 * The rule step "Run a giveaway" (S-17; decision 68): which saved giveaway. The step keeps the giveaway's id and shows
 * its name, so renaming it doesn't break the step. One whose giveaway has been deleted says so, and the Core refuses
 * to run it until another is chosen.
 */
import type { ReactElement } from "react";
import { useTopic } from "../bridge.js";
import { SelectBox } from "../rules/rule-inputs.js";
import { stepChoices } from "./giveaways-format.js";

export function GiveawayStepPick({ value, onChange, focusKey }: { value: string; onChange: (giveaway: string) => void; focusKey?: string }): ReactElement {
  const saved = useTopic("giveaways.state")?.saved ?? null;
  if (saved && saved.length === 0)
    return (
      <span className="small muted">
        No saved giveaways yet. <a href="#giveaways/new">Make one</a>
      </span>
    );
  return <SelectBox label="Which giveaway" focusKey={focusKey} value={value} choices={stepChoices(saved ?? [], value)} onChange={onChange} />;
}
