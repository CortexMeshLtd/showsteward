import { useCallback, useState, type ButtonHTMLAttributes, type MouseEvent, type ReactElement, type Ref } from "react";
import { Icon, type IconName } from "../icons/icons.js";
import { ownWords } from "../spelling.js";

export type ButtonVariant = "default" | "primary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "onClick"> {
  label: string;
  /** The label's words hold a name or a sentence from the Core: left as written (spelling.ts). */
  asWritten?: boolean;
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: IconName;
  /** Icon only: `label` becomes the accessible name (and the tooltip, if one is attached). */
  iconOnly?: boolean;
  /** A toggle button: aria-pressed reflects the state. */
  pressed?: boolean;
  /** Shows a spinner; the button keeps focus and size, and clicks are ignored until it is cleared. */
  busy?: boolean;
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void;
  ref?: Ref<HTMLButtonElement>;
}

/** The class list of a `.btn`, for links and other elements drawn as buttons. */
export function buttonClass(options: { variant?: ButtonVariant; size?: ButtonSize; iconOnly?: boolean; className?: string }): string {
  const size = options.size ?? "md";
  return ["btn", options.variant && options.variant !== "default" && options.variant, size !== "md" && size, options.iconOnly && "icon", options.className]
    .filter(Boolean)
    .join(" ");
}

/** A `<button class="btn ...">`. */
export function Button({
  label,
  asWritten,
  variant,
  size = "md",
  icon,
  iconOnly,
  pressed,
  busy,
  onClick,
  className,
  type = "button",
  ...rest
}: ButtonProps): ReactElement {
  const words = ownWords(label, asWritten);
  const iconSize = size === "lg" ? "md" : "sm";
  return (
    <button
      type={type}
      className={buttonClass({ variant, size, iconOnly, className })}
      aria-label={iconOnly ? words : undefined}
      aria-pressed={pressed === undefined ? undefined : pressed}
      aria-busy={busy ? "true" : undefined}
      aria-disabled={busy ? "true" : undefined}
      onClick={(event) => {
        if (busy) return;
        onClick?.(event);
      }}
      {...rest}
    >
      {icon && <Icon name={icon} size={iconOnly && size !== "sm" ? "md" : iconSize} />}
      {!iconOnly && <span>{words}</span>}
      {busy && <span className="spinner" aria-hidden="true" />}
    </button>
  );
}

/**
 * Busy state for a button while some work runs: `run(work)` shows the spinner until the work
 * settles (unless the component has gone by then). Returns the work's result.
 */
export function useBusy(): [busy: boolean, run: <T>(work: () => Promise<T>) => Promise<T>] {
  const [busy, setBusy] = useState(false);
  const run = useCallback(async <T,>(work: () => Promise<T>): Promise<T> => {
    setBusy(true);
    try {
      return await work();
    } finally {
      setBusy(false);
    }
  }, []);
  return [busy, run];
}
