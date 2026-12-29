/**
 * S-19 Appearance (Studio, App): how ShowSteward looks on this screen. The Core keeps it (area "appearance");
 * every window follows it at once (appearance.ts), and it is kept across restarts. None of it reaches the
 * overlay: what viewers see lives in Themes.
 */
import { useId, useState, type ReactElement } from "react";
import {
  ACCENTS,
  APPEARANCE_DENSITIES,
  APPEARANCE_THEMES,
  APPEARANCE_WORDS,
  CHAT_TEXT_SIZES,
  readAppearance,
  REDUCE_MOTION,
  TEXT_SIZE,
  type Appearance,
} from "@showsteward/protocol";
import { PageColumns, PageHeader, Segmented, SettingRow, sliderFill, spell, Switch, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { applyAppearance } from "../appearance.js";
import { useDelayedSave } from "../shell/delayed-save.js";
import { rovingKeys, rovingTab } from "../shell/roving-keys.js";
import { useSettingsArea } from "../shell/settings-area.js";

/** How long the text size slider waits after the last move before it is saved. */
const SLIDE_SAVE_MS = 300;

export function AppearanceView({ connection }: { connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const offline = connection !== "connected";
  // This window changes at once; the others when the Core says so.
  const [value, change] = useSettingsArea("appearance", readAppearance, connection, (next) => applyAppearance(next, bridge));
  /** The text size while the slider is moving, before it is saved. */
  const [sliding, setSliding] = useState<number | null>(null);

  const save = async (what: Partial<Appearance>): Promise<void> => {
    const problem = await change(what);
    if (problem) toaster.show({ kind: "problem", title: "Could not change how ShowSteward looks", text: problem });
  };
  const slider = useDelayedSave<"textPercent", number>(SLIDE_SAVE_MS, (key, percent) => {
    setSliding(null);
    void save({ [key]: percent });
  });
  const slide = (percent: number): void => {
    setSliding(percent);
    slider.later("textPercent", percent);
  };

  const disabled = offline || value === null;
  const shown = value ?? null;
  const size = sliding ?? shown?.textPercent ?? "auto";
  const automatic = size === "auto";
  const percent = automatic ? TEXT_SIZE.usual : size;

  return (
    <div className="ap-page apr">
      <PageHeader
        title="Appearance"
        headingId="appearance-title"
        lead={
          <>
            How ShowSteward looks on your screen. None of this changes what viewers see; that lives in <a href="#overlay-themes">Themes</a>.
          </>
        }
      />
      <PageColumns>
        <section className="sec" aria-labelledby={`${ids}-theme`}>
          <h2 id={`${ids}-theme`}>Theme</h2>
          <div className="row wrap apr-themes" role="radiogroup" aria-labelledby={`${ids}-theme`} onKeyDown={rovingKeys}>
            {APPEARANCE_THEMES.map((theme, i) => (
              <button
                key={theme}
                type="button"
                role="radio"
                aria-checked={shown?.theme === theme ? "true" : "false"}
                className={`card pick mini apr-theme${shown?.theme === theme ? " on" : ""}`}
                data-theme-pick={theme}
                tabIndex={rovingTab(i, shown ? APPEARANCE_THEMES.indexOf(shown.theme) : -1)}
                disabled={disabled}
                onClick={() => void save({ theme })}
              >
                <span className="apr-thumb" aria-hidden="true">
                  <i />
                  <i>
                    <b />
                  </i>
                </span>
                <span>{APPEARANCE_WORDS.theme[theme]}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="sec" aria-labelledby={`${ids}-size`}>
          <h2 id={`${ids}-size`}>{spell("Size and colour")}</h2>
          <div className="card setting-list">
            <SettingRow
              title="Density"
              text="Compact fits more on screen, with smaller buttons and tighter rows."
              control={
                <Choice
                  label="Density"
                  keys={APPEARANCE_DENSITIES}
                  words={APPEARANCE_WORDS.density}
                  value={shown?.density}
                  disabled={disabled}
                  onChange={(density) => void save({ density })}
                />
              }
            />
            <SettingRow
              title="Text size"
              text="Applies to every ShowSteward window, including chat. Automatic is a little larger in a very wide window."
              control={(names) => (
                <div className="row apr-size">
                  <button
                    type="button"
                    className="btn sm"
                    aria-pressed={automatic}
                    disabled={disabled}
                    onClick={() => {
                      slider.drop("textPercent");
                      setSliding(null);
                      void save({ textPercent: automatic ? TEXT_SIZE.usual : "auto" });
                    }}
                  >
                    Automatic
                  </button>
                  <span className="small" aria-hidden="true">
                    A
                  </span>
                  <input
                    type="range"
                    className="slider"
                    min={TEXT_SIZE.min}
                    max={TEXT_SIZE.max}
                    step={TEXT_SIZE.step}
                    value={percent}
                    disabled={disabled}
                    {...names}
                    aria-valuetext={automatic ? "Automatic" : `${percent}%`}
                    style={sliderFill(percent, TEXT_SIZE.min, TEXT_SIZE.max)}
                    onChange={(event) => slide(Number(event.currentTarget.value))}
                  />
                  <span className="apr-big" aria-hidden="true">
                    A
                  </span>
                  <span className="num small muted apr-pct">{automatic ? "" : `${percent}%`}</span>
                </div>
              )}
            />
            <SettingRow
              title="Chat text size"
              text="Make chat larger without changing everything else."
              control={
                <Choice
                  label="Chat text size"
                  keys={CHAT_TEXT_SIZES}
                  words={APPEARANCE_WORDS.chatText}
                  value={shown?.chatText}
                  disabled={disabled}
                  onChange={(chatText) => void save({ chatText })}
                />
              }
            />
            <SettingRow
              title="Accent colour"
              text="Used for the main button on each screen, selection and the live state."
              control={(names) => (
                <div className="row apr-accents" role="radiogroup" aria-labelledby={names["aria-labelledby"]} onKeyDown={rovingKeys}>
                  {ACCENTS.map((accent, i) => (
                    <button
                      key={accent}
                      type="button"
                      role="radio"
                      aria-checked={shown?.accent === accent ? "true" : "false"}
                      aria-label={APPEARANCE_WORDS.accent[accent]}
                      title={APPEARANCE_WORDS.accent[accent]}
                      className={`sw apr-sw${shown?.accent === accent ? " on" : ""}`}
                      data-sw={accent}
                      tabIndex={rovingTab(i, shown ? ACCENTS.indexOf(shown.accent) : -1)}
                      disabled={disabled}
                      onClick={() => void save({ accent })}
                    />
                  ))}
                </div>
              )}
            />
            <SettingRow
              title="Reduce motion"
              text="Turns off sliding and fading inside the app. Your stream animations are not affected."
              control={
                <Choice
                  label="Reduce motion"
                  keys={REDUCE_MOTION}
                  words={APPEARANCE_WORDS.reduceMotion}
                  value={shown?.reduceMotion}
                  disabled={disabled}
                  onChange={(reduceMotion) => void save({ reduceMotion })}
                />
              }
            />
            <SettingRow
              toggles
              title="Show colour names with status dots"
              text="Status is always shown with a word or icon as well as a colour. This adds the word everywhere."
              control={(names) => <Switch {...names} on={shown?.dotNames ?? false} disabled={disabled} onChange={(dotNames) => void save({ dotNames })} />}
            />
          </div>
        </section>

        <section className="sec" aria-labelledby={`${ids}-preview`}>
          <h2 id={`${ids}-preview`}>Preview</h2>
          <div className="panel apr-preview" aria-hidden="true" inert>
            <div className="panel-head">
              <h3>Chat</h3>
              <span className="chip good">
                <span className="dot good" /> Connected
              </span>
              <span className="spacer" />
              <span className="btn sm primary">Chat</span>
            </div>
            <div className="panel-body flush apr-chat">
              <div className="chat-line">
                <time className="chat-time">20:45</time>
                <div className="chat-body">
                  <span className="chat-who apr-who-1">mossy_owl</span>: this is the cosiest stream
                </div>
              </div>
              <div className="chat-line">
                <time className="chat-time">20:45</time>
                <div className="chat-body">
                  <span className="badge sub">sub</span> <span className="chat-who apr-who-2">DeeDeeBricks</span>: are we doing the nether tonight?
                </div>
              </div>
            </div>
          </div>
        </section>
      </PageColumns>
    </div>
  );
}

function Choice<K extends string>({
  label,
  keys,
  words,
  value,
  disabled,
  onChange,
}: {
  label: string;
  keys: readonly K[];
  words: Readonly<Record<K, string>>;
  value: K | undefined;
  disabled: boolean;
  onChange: (key: K) => void;
}): ReactElement {
  return (
    <Segmented
      label={label}
      options={keys.map((key) => ({ label: words[key], disabled }))}
      value={value === undefined ? -1 : keys.indexOf(value)}
      onChange={(index) => {
        const key = keys[index];
        if (key !== undefined && key !== value) onChange(key);
      }}
    />
  );
}
