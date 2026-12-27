/** S-O06: one part's settings in the theme editor: its colours, its text, its shape and its background. */
import { useId, useMemo, useRef, useState, type ReactElement, type ReactNode } from "react";
import {
  coloursInTheme,
  OWN_THEME_PART_LABELS,
  OWN_THEME_PARTS,
  OWN_THEME_RANGES,
  type OwnTheme,
  type OwnThemeFont,
  type OwnThemePart,
  type OwnThemePartStyle,
} from "@showsteward/protocol";
import { Icon, Segmented, Slider, spell, spelt } from "@showsteward/ui";
import { MenuButton, type MenuItem } from "../commands/commands-ui.js";
import { copyPart, fontChoices, parseHex, PART_ICONS, setPart, type ThemeDraft } from "./own-themes-format.js";
import type { ChangeTheme } from "./use-theme-draft.js";

const SHADOWS = ["none", "soft", "glow", "hard"] as const;
const SHADOW_NAMES = { none: "None", soft: "Soft", glow: "Glow", hard: "Hard" } as const;
const FILLS = ["none", "colour", "gradient", "picture"] as const;
const FILL_NAMES = { none: "None", colour: "Colour", gradient: "Gradient", picture: "Picture" } as const;
const FITS = ["fill", "tile"] as const;

type ColourKey = "text" | "accent" | "borderColour" | "colour" | "top" | "bottom";

export function PartSettings({
  part,
  draft,
  saved,
  origin,
  madeFrom,
  filesRoute,
  change,
  toast,
}: {
  part: OwnThemePart;
  draft: ThemeDraft;
  saved: ThemeDraft;
  origin: OwnTheme["origin"];
  madeFrom: string | null;
  filesRoute: string;
  change: ChangeTheme;
  toast: (title: string) => void;
}): ReactElement {
  const ids = useId();
  const style = draft.parts[part];
  const label = OWN_THEME_PART_LABELS[part];

  const [active, setActive] = useState<ColourKey>("accent");
  const colours = useMemo(() => coloursInTheme(draft.parts), [draft.parts]);
  const fonts = fontChoices(draft.font);

  const set = <K extends keyof OwnThemePartStyle>(key: K, value: OwnThemePartStyle[K], what: string): void =>
    change(`${label} ${what}`, (d) => ({ ...d, parts: setPart(d.parts, part, key, value) }), `${part}.${key}`);

  const colour = (key: ColourKey, what: string, aria: string): ReactElement => (
    <ColourField value={style[key]} label={aria} onFocus={() => setActive(key)} onChange={(v) => set(key, v, what)} />
  );

  /** The "…" menu: copy another part's settings, or put this part back. */
  const partMenu = (): MenuItem[] => [
    ...OWN_THEME_PARTS.filter((p) => p !== part).map((from): MenuItem => ({
      label: OWN_THEME_PART_LABELS[from],
      onSelect: () => {
        change(`${label} copied from ${OWN_THEME_PART_LABELS[from]}`, (d) => ({ ...d, parts: copyPart(d.parts, part, from) }));
        toast(`Copied the style of ${OWN_THEME_PART_LABELS[from]}. Undo puts it back.`);
      },
    })),
    {
      label: "Back to how it was saved",
      icon: "history",
      divider: true,
      onSelect: () => {
        change(`${label} back to how it was saved`, (d) => ({ ...d, parts: { ...d.parts, [part]: saved.parts[part] } }));
        toast("Back to how it was when you last saved");
      },
    },
    {
      label: madeFrom ? `Back to ${madeFrom}'s style` : "Back to how it started",
      icon: "refresh",
      onSelect: () => {
        change(`${label} back to ${madeFrom ?? "how it started"}`, (d) => ({ ...d, parts: { ...d.parts, [part]: origin[part] } }));
        toast(madeFrom ? `Back to ${madeFrom}'s style for this part` : "Back to how this part started");
      },
    },
  ];

  const head = (
    <div className="te-set-h">
      <Icon name={PART_ICONS[part]} />
      <h3 className="grow">{label}</h3>
      <MenuButton
        label={`Copy or reset ${label}`}
        heading="Copy settings from"
        trigger={
          <button type="button" className="btn ghost icon sm" title="Copy or reset this part" aria-label={`Copy or reset ${label}`}>
            <Icon name="more" size="sm" />
          </button>
        }
        items={partMenu}
      />
    </div>
  );

  const colourProps = (
    <>
      <h4>{spell("Colours")}</h4>
      <Prop label="Text">{colour("text", spell("text colour"), spell("Text colour"))}</Prop>
      <Prop label="Accent">{colour("accent", spell("accent colour"), spell("Accent colour"))}</Prop>
      <Prop label="In this theme" title={spell("Colours already used in this theme. Click one to use it.")}>
        <div className="row te-theme-colours">
          {colours.map((c) => (
            <button
              key={c}
              type="button"
              className="te-sw te-sw-sm"
              style={{ background: c }}
              title={c}
              aria-label={`Use ${c}`}
              onClick={() => set(active, c.toLowerCase(), "colour")}
            />
          ))}
        </div>
      </Prop>
      <h4>Text</h4>
      <Prop label="Font" htmlFor={`${ids}-font`}>
        <select
          id={`${ids}-font`}
          className="select"
          value={style.font === "own" && !fonts.own ? "nunito" : style.font}
          onChange={(e) => set("font", e.currentTarget.value as OwnThemeFont, "font")}
        >
          <optgroup label="Built-in">
            {fonts.builtIn.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </optgroup>
          {fonts.own && (
            <optgroup label="This theme's own">
              <option value="own">{fonts.own.label}</option>
            </optgroup>
          )}
        </select>
      </Prop>
      <Prop label="Size">
        <RangeField value={style.size} range={OWN_THEME_RANGES.size} unit="%" label={`${label} text size`} onChange={(v) => set("size", v, "text size")} />
      </Prop>
    </>
  );

  const shapeProps = (
    <>
      <h4>Shape</h4>
      <Prop label="Corners">
        <RangeField
          value={style.corners}
          range={OWN_THEME_RANGES.corners}
          unit=" px"
          label={`${label} corners`}
          onChange={(v) => set("corners", v, "corners")}
        />
      </Prop>
      <Prop label="Border">
        <RangeField
          value={style.borderWidth}
          range={OWN_THEME_RANGES.border}
          unit=" px"
          label={`${label} border width`}
          onChange={(v) => set("borderWidth", v, "border width")}
        >
          <ColourSwatch
            value={style.borderColour}
            label={spell("Border colour")}
            onFocus={() => setActive("borderColour")}
            onChange={(v) => set("borderColour", v, spell("border colour"))}
          />
        </RangeField>
      </Prop>
      <Prop label="Shadow">
        <Segmented
          label={`${label} shadow`}
          options={SHADOWS.map((s) => ({ label: SHADOW_NAMES[s] }))}
          value={SHADOWS.indexOf(style.shadow)}
          onChange={(i) => set("shadow", SHADOWS[i]!, "shadow")}
        />
      </Prop>
      <h4>Background</h4>
      <Prop label="Fill" stack>
        <Segmented
          label={`${label} background`}
          options={FILLS.map((f) => ({ label: FILL_NAMES[f] }))}
          value={FILLS.indexOf(style.fill)}
          onChange={(i) => set("fill", FILLS[i]!, "background")}
        />
      </Prop>
      {style.fill === "colour" && <Prop label={spell("Colour")}>{colour("colour", spell("background colour"), spell("Background colour"))}</Prop>}
      {style.fill === "gradient" && (
        <Prop label={spell("Colours")}>
          <div className="te-clr">
            <ColourSwatch value={style.top} label={spell("Top colour")} onFocus={() => setActive("top")} onChange={(v) => set("top", v, spell("top colour"))} />
            <ColourSwatch
              value={style.bottom}
              label={spell("Bottom colour")}
              onFocus={() => setActive("bottom")}
              onChange={(v) => set("bottom", v, spell("bottom colour"))}
            />
            <span className="small dim">top to bottom</span>
          </div>
        </Prop>
      )}
      {style.fill === "picture" && (
        <>
          <Prop label="Picture">
            {draft.picture ? (
              <div className="row te-pic-row">
                <img className="te-fthumb" src={`/assets/${encodeURIComponent(draft.picture.asset)}`} alt="" />
                <span className="truncate small grow">{draft.picture.name}</span>
                <a className="small" href={filesRoute}>
                  Change
                </a>
              </div>
            ) : (
              <div className="row te-pic-row">
                <span className="small muted grow">No picture yet</span>
                <a className="small" href={filesRoute}>
                  Add one
                </a>
              </div>
            )}
          </Prop>
          <Prop label="Fit">
            <Segmented
              label={`${label} picture fit`}
              options={FITS.map((f) => ({ label: f === "fill" ? "Fill" : "Tile" }))}
              value={FITS.indexOf(style.fit)}
              onChange={(i) => set("fit", FITS[i]!, "picture fit")}
            />
          </Prop>
        </>
      )}
      {style.fill !== "none" && (
        <Prop label="Opacity">
          <RangeField
            value={style.opacity}
            range={OWN_THEME_RANGES.opacity}
            unit="%"
            label={`${label} background opacity`}
            onChange={(v) => set("opacity", v, "background opacity")}
          />
        </Prop>
      )}
    </>
  );

  return (
    <>
      {head}
      <div className="te-props-cols">
        <div className="te-props">{colourProps}</div>
        <div className="te-props">{shapeProps}</div>
      </div>
    </>
  );
}

function Prop({
  label,
  htmlFor,
  title,
  stack,
  children,
}: {
  label: string;
  htmlFor?: string;
  title?: string;
  stack?: boolean;
  children: ReactNode;
}): ReactElement {
  return (
    <div className={`te-prop${stack ? " stack" : ""}`}>
      {htmlFor ? (
        <label htmlFor={htmlFor} title={title}>
          {label}
        </label>
      ) : (
        <span className="te-prop-label" title={title}>
          {label}
        </span>
      )}
      <div className="te-prop-value">{children}</div>
    </div>
  );
}

/** A colour box (opens the system's colour picker) and the colour as text, which takes any colour typed. */
function ColourField({ value, label, onChange, onFocus }: { value: string; label: string; onChange: (v: string) => void; onFocus: () => void }): ReactElement {
  const [typed, setTyped] = useState<string | null>(null);
  const commit = (): void => {
    if (typed === null) return;
    const hex = parseHex(typed);
    if (hex) onChange(hex);
    setTyped(null);
  };
  return (
    <div className="te-clr">
      <ColourSwatch value={value} label={label} onChange={onChange} onFocus={onFocus} />
      <input
        className="input te-hex"
        aria-label={label}
        value={typed ?? value.toUpperCase()}
        spellCheck={false}
        maxLength={7}
        aria-invalid={typed !== null && parseHex(typed) === null}
        onFocus={onFocus}
        onChange={(e) => setTyped(e.currentTarget.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          if (e.key === "Escape" && typed !== null) {
            e.preventDefault();
            e.stopPropagation();
            setTyped(null);
          }
        }}
      />
    </div>
  );
}

function ColourSwatch({
  value,
  label,
  onChange,
  onFocus,
}: {
  value: string;
  label: string;
  onChange: (v: string) => void;
  onFocus?: () => void;
}): ReactElement {
  const input = useRef<HTMLInputElement>(null);
  return (
    <span className="te-sw-wrap">
      <button
        type="button"
        className="te-sw"
        style={{ background: value }}
        title={spelt`${label}: ${value.toUpperCase()}. Pick a colour`}
        aria-label={`${label}, ${value.toUpperCase()}`}
        onFocus={onFocus}
        onClick={() => input.current?.click()}
      />
      <input
        ref={input}
        type="color"
        className="te-colour-input"
        tabIndex={-1}
        aria-hidden="true"
        value={value}
        onChange={(e) => onChange(e.currentTarget.value.toLowerCase())}
      />
    </span>
  );
}

function RangeField({
  value,
  range,
  unit,
  label,
  onChange,
  children,
}: {
  value: number;
  range: { min: number; max: number };
  unit: string;
  label: string;
  onChange: (v: number) => void;
  children?: ReactNode;
}): ReactElement {
  return (
    <div className="row te-range">
      <Slider
        className="slider accent"
        min={range.min}
        max={range.max}
        value={value}
        aria-label={label}
        onChange={(e) => onChange(Number(e.currentTarget.value))}
      />
      <span className="te-pval">
        {value}
        {unit}
      </span>
      {children}
    </div>
  );
}
