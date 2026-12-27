/**
 * The rule step "Spin a wheel" (S-17; decision record 58): which wheel. The step keeps the wheel's id
 * and shows its name, so renaming the wheel doesn't break the step, and a new wheel given the old name
 * isn't spun instead (WHEEL4-7, lesson 93). A step from an older rule or an assistant names the wheel;
 * it shows as that wheel, and the Core moves it to the id when the wheel is renamed.
 */
import { useEffect, useState, type ReactElement } from "react";
import { useBridge } from "../bridge.js";
import { SelectBox, TextBox } from "../rules/rule-inputs.js";
import { wheelStepChoices } from "./wheels-format.js";

export function WheelStepPick({ value, onChange, focusKey }: { value: string; onChange: (wheel: string) => void; focusKey?: string }): ReactElement {
  const bridge = useBridge();
  const [wheels, setWheels] = useState<{ id: string; name: string }[] | null>(null);
  useEffect(() => {
    let live = true;
    void bridge.request("wheels.get", {}).then(
      (state) => live && setWheels(state.wheels.map((e) => ({ id: e.wheel.id, name: e.wheel.name }))),
      () => live && setWheels(null),
    );
    return () => {
      live = false;
    };
  }, [bridge]);
  // The background service isn't there, or there are no wheels yet: the name can still be written.
  if (!wheels || wheels.length === 0) return <TextBox label="Wheel's name" focusKey={focusKey} value={value} placeholder="Forfeits" onChange={onChange} />;
  const { shown, choices } = wheelStepChoices(wheels, value);
  return <SelectBox label="Which wheel" focusKey={focusKey} value={shown} choices={choices} onChange={onChange} />;
}
