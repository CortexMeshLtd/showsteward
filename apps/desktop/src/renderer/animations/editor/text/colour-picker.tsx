/**
 * S-A10's colour swatch: a fixed colour, or one of the theme's colours ("Match my theme"), which
 * follows the overlay's theme (animation-look.ts). The swatch opens a small panel: the theme's four
 * colours by name, and "Your own colour" with the system colour chooser. Escape or a click outside
 * closes it; focus goes back to the swatch.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactElement } from "react";
import { MARQUEE_THEME_COLOURS, resolveColour, THEME_COLOUR_INFO, type ColourValue } from "@showsteward/protocol";
import { Icon, spell, spelt } from "@showsteward/ui";

/** The theme the overlay uses. ShowSteward has one theme so far: Marquee. */
export const THEME_NAME = "Marquee";

export interface ColourPickerProps {
  /** Spoken: "Text colour", "Outline colour". */
  label: string;
  value: ColourValue;
  disabled?: boolean;
  onChange: (colour: ColourValue) => void;
  /** A stream of changes has ended (the colour chooser closed). */
  onSettle?: () => void;
}

/** "Accent (Marquee theme)" or "#ff5fa8". */
export function colourName(value: ColourValue): string {
  if (typeof value === "string") return value.slice(0, 7).toLowerCase();
  const info = THEME_COLOUR_INFO.find((i) => i.role === value.theme);
  return `${info?.label ?? value.theme} (${THEME_NAME} theme)`;
}

export function ColourPicker({ label, value, disabled, onChange, onSettle }: ColourPickerProps): ReactElement {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const shown = resolveColour(value);
  const role = typeof value === "string" ? null : value.theme;
  const alpha = typeof value === "string" ? (value.length === 9 ? value.slice(7) : "") : "";

  const close = (focus: boolean): void => {
    setOpen(false);
    onSettle?.();
    if (focus) trigger.current?.focus();
  };

  useLayoutEffect(() => {
    if (!open) return;
    panel.current?.querySelector<HTMLElement>("[aria-checked=true], button, input")?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: Event): void => {
      if (!box.current?.contains(event.target as Node)) close(false);
    };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  });

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
      return;
    }
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    const swatches = [...(panel.current?.querySelectorAll<HTMLButtonElement>(".tx-theme-sw") ?? [])];
    const at = swatches.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    event.preventDefault();
    swatches[(at + (event.key === "ArrowRight" ? 1 : -1) + swatches.length) % swatches.length]?.focus();
  };

  return (
    <div className="tx-colour" ref={box}>
      <button
        ref={trigger}
        type="button"
        className={open ? "sw on tx-sw" : "sw tx-sw"}
        style={{ background: shown }}
        aria-label={`${label}: ${colourName(value)}`}
        aria-haspopup="dialog"
        aria-expanded={open ? "true" : "false"}
        aria-controls={open ? id : undefined}
        disabled={disabled}
        onClick={() => (open ? close(false) : setOpen(true))}
      >
        {role && <Icon name="palette" size="sm" className="tx-sw-theme" />}
      </button>
      {open && (
        <div ref={panel} id={id} className="pop tx-pop tx-colour-pop" role="dialog" aria-label={label} onKeyDown={onKeyDown}>
          <h4>Match my theme</h4>
          <div className="row tx-theme-row" role="radiogroup" aria-label={spelt`${THEME_NAME} theme colours`}>
            {THEME_COLOUR_INFO.map((info) => (
              <button
                key={info.role}
                type="button"
                role="radio"
                aria-checked={role === info.role ? "true" : "false"}
                className={role === info.role ? "sw on tx-theme-sw" : "sw tx-theme-sw"}
                style={{ background: MARQUEE_THEME_COLOURS[info.role] }}
                title={info.label}
                aria-label={info.label}
                onClick={() => {
                  const old = typeof value === "string" ? null : value.alpha;
                  onChange(old === undefined || old === null ? { theme: info.role } : { theme: info.role, alpha: old });
                  close(true);
                }}
              />
            ))}
          </div>
          <p className="small dim">These change with your overlay theme ({THEME_NAME}).</p>
          <label className="row tx-own">
            <span className="grow">{spell("Your own colour")}</span>
            <input
              type="color"
              className="tx-colour-input"
              value={shown.slice(0, 7)}
              onChange={(e) => onChange(`${e.currentTarget.value.toLowerCase()}${alpha}`)}
              onBlur={() => onSettle?.()}
            />
          </label>
        </div>
      )}
    </div>
  );
}
