import { cloneElement, useId, useState, type CSSProperties, type InputHTMLAttributes, type ReactElement } from "react";
import { Icon } from "../icons/icons.js";
import { spell } from "../spelling.js";

/** The `--v` custom property a `.slider` paints its filled part from (CSSOM, which the CSP allows). */
export function sliderFill(value: number, min: number, max: number): CSSProperties {
  const pct = max > min ? ((value - min) / (max - min)) * 100 : 0;
  return { "--v": `${Math.min(100, Math.max(0, pct))}%` } as CSSProperties;
}

/** A `.slider` (native range input) whose filled part follows its value. */
export function Slider({ className = "slider", min = 0, max = 100, defaultValue, onChange, ...rest }: InputHTMLAttributes<HTMLInputElement>): ReactElement {
  const [value, setValue] = useState(Number(rest.value ?? defaultValue ?? min));
  return (
    <input
      type="range"
      className={className}
      min={min}
      max={max}
      defaultValue={defaultValue}
      style={sliderFill(Number(rest.value ?? value), Number(min), Number(max))}
      onChange={(event) => {
        setValue(Number(event.currentTarget.value));
        onChange?.(event);
      }}
      {...rest}
    />
  );
}

/** What a control in a field gets from it. */
interface ControlProps {
  id?: string;
  "aria-invalid"?: boolean | "true" | "false";
  "aria-describedby"?: string;
}

export interface FieldProps {
  label: string;
  /** The input, select or textarea. */
  children: ReactElement<ControlProps>;
  help?: string;
  /** Shown in place of the help text, and marks the control invalid. */
  error?: string;
}

/** A `.field`: label tied to the control, help or error tied by aria-describedby. */
export function Field({ label, children, help, error }: FieldProps): ReactElement {
  const auto = useId();
  const id = children.props.id ?? `field-${auto}`;
  const messageId = `msg-${auto}`;
  const text = error ?? help;
  const control = cloneElement(children, {
    id,
    "aria-invalid": error ? "true" : undefined,
    "aria-describedby": text ? messageId : undefined,
  });
  return (
    <div className="field">
      <label htmlFor={id}>{spell(label)}</label>
      {control}
      {error ? (
        <span className="error" id={messageId}>
          <Icon name="alert" size="sm" />
          {error}
        </span>
      ) : help ? (
        <span className="help" id={messageId}>
          {spell(help)}
        </span>
      ) : null}
    </div>
  );
}
