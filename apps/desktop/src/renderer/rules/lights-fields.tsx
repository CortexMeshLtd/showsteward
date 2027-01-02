/**
 * The settings of decision record 63's steps in the rule and command editors: Philips Hue lights (S-17-lights)
 * and Home Assistant (S-17-ha). Rooms, zones, lights, scenes, areas and scripts come from `hue.state` and
 * `homeAssistant.state`; Home Assistant's actions, with the details each takes, and every entity an action can
 * target ("Desk fan", fan.desk_fan), from `homeAssistant.actions`.
 */
import { useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import {
  findHueTarget,
  HA_ACTION,
  haCanPutBack,
  LIGHT_SWATCHES,
  LIGHT_WHITES,
  LIGHTS_LIMITS,
  type ActionNode,
  type HaAction,
  type HaActions,
  type HaField,
  type HaLists,
  type HaStep,
  type HaTarget,
  type HueLists,
  type HueStep,
  type HueTarget,
  type PutBack,
} from "@showsteward/protocol";
import { Icon, MenuButton, Segmented, Slider, Switch, spell, type MenuItem } from "@showsteward/ui";
import { useBridge, useTopic } from "../bridge.js";
import { NumberBox, SelectBox, TextBox, useEditor } from "./rule-inputs.js";
import { HA_NOT_CONNECTED, haParams, HUE_NOT_CONNECTED, hueParams } from "./lights-words.js";

type ActionStep = Extract<ActionNode, { type: "action" }>;
type Put = (changes: Record<string, unknown>) => void;

/** What a new step starts with, and why each app's step can't be chosen yet (null: it can). */
export function useLightsStart(): { hueTarget: HueTarget | null; haTarget: HaTarget | null; why: { hue: string | null; ha: string | null } } {
  const hue = useTopic("hue.state");
  const ha = useTopic("homeAssistant.state");
  const hueOn = !!hue?.bridge && hue.health !== "missing-key" && hue.health !== "key-refused";
  const haOn = !!ha?.auth && ha.health !== "missing-key" && ha.health !== "signed-out";
  return {
    hueTarget: firstHueTarget(hue?.lists ?? null),
    haTarget: firstHaTarget(ha?.lists ?? null),
    why: { hue: hueOn ? null : HUE_NOT_CONNECTED, ha: haOn ? null : HA_NOT_CONNECTED },
  };
}

export function firstHueTarget(lists: HueLists | null): HueTarget | null {
  const room = lists?.rooms[0] ?? lists?.zones[0];
  if (room) return { kind: lists?.rooms[0] ? "room" : "zone", id: room.id, name: room.name };
  const light = lists?.lights[0];
  return light ? { kind: "light", id: light.id, name: light.name } : null;
}

export function firstHaTarget(lists: HaLists | null): HaTarget | null {
  const area = lists?.areas?.[0];
  if (area) return { kind: "area", id: area.id, name: area.name };
  const light = lists?.lights[0];
  return light ? { kind: "light", id: light.id, name: light.name } : null;
}

export function LightsActionFields({ node, put, focus }: { node: ActionStep; put: Put; focus: string }): ReactElement {
  return node.action === HA_ACTION ? <HaFields node={node} put={put} focus={focus} /> : <HueFields node={node} put={put} focus={focus} />;
}

/** One label and its value, in the step's two columns (mock-up `.f63`). */
function Row({ label, top, children }: { label: string; top?: boolean; children: ReactNode }): ReactElement {
  return (
    <>
      <span className={top ? "lt-lb top" : "lt-lb"} aria-hidden="true">
        {label}
      </span>
      <div className="lt-v">{children}</div>
    </>
  );
}

/** Reads the lists again when a step opens, at most once in 30 seconds (S-53: "when you open a step"). */
const lastRead: Record<string, number> = {};
function useReadAgain(method: "hue.refresh" | "homeAssistant.refresh", when: boolean): void {
  const bridge = useBridge();
  useEffect(() => {
    if (!when || Date.now() - (lastRead[method] ?? 0) < 30_000) return;
    lastRead[method] = Date.now();
    bridge.request(method, {}).then(
      () => undefined,
      () => undefined,
    );
  }, [bridge, method, when]);
}

/** The swatches and Pick a colour (S-17-lights). */
function Colours({
  label,
  value,
  choices,
  pick,
  onChange,
}: {
  label: string;
  value: string;
  choices: readonly { name: string; colour: string }[];
  pick: boolean;
  onChange: (colour: string) => void;
}): ReactElement {
  return (
    <>
      <span className="lt-sws" role="group" aria-label={label}>
        {choices.map((c) => {
          const on = c.colour.toLowerCase() === value.toLowerCase();
          return (
            <button
              key={c.colour}
              type="button"
              className={on ? "sw on" : "sw"}
              style={{ background: c.colour }}
              title={c.name}
              aria-label={c.name}
              aria-pressed={on}
              onClick={() => onChange(c.colour)}
            />
          );
        })}
      </span>
      {pick && (
        // The native colour picker, drawn as the mock-up's button: the label opens it, and the input keeps the focus.
        <label className="btn ghost sm lt-pick-colour">
          <span className="lt-dot" style={{ background: value }} aria-hidden="true" />
          {spell(" Pick a colour")}
          <input type="color" className="lt-colour-input" value={value.toLowerCase()} onChange={(event) => onChange(event.currentTarget.value)} />
        </label>
      )}
    </>
  );
}

function Brightness({ value, onChange }: { value: number; onChange: (v: number) => void }): ReactElement {
  return (
    <>
      <Slider
        className="slider lt-slider"
        min={0}
        max={100}
        value={value}
        aria-label="Brightness"
        onChange={(event) => onChange(Number(event.currentTarget.value))}
      />
      <span className="num small lt-pct">{value}%</span>
    </>
  );
}

function Fade({ value, put }: { value: number; put: Put }): ReactElement {
  return (
    <NumberBox label="Fade" value={value} min={0} max={LIGHTS_LIMITS.fadeSeconds} decimals unit="seconds" onCommit={(v) => put({ fadeSeconds: v ?? 0 })} />
  );
}

/** "Put them back after 30 seconds". */
function Afterwards({ value, them, put }: { value: PutBack; them: boolean; put: Put }): ReactElement {
  const words = them ? "Put them back" : "Put it back";
  const set = (change: Partial<PutBack>): void => put({ putBack: { ...value, ...change } });
  return (
    <Row label="Afterwards">
      <Switch label={`${words} afterwards`} on={value.on} onChange={(on) => set({ on })} />
      {value.on ? (
        <>
          <span>{words} after</span>
          <NumberBox label="After" value={value.after} min={1} max={value.unit === "minutes" ? 60 : 3600} onCommit={(v) => set({ after: v ?? 1 })} />
          <SelectBox
            label="Unit"
            value={value.unit}
            choices={[
              { value: "seconds", label: "seconds" },
              { value: "minutes", label: "minutes" },
            ]}
            onChange={(unit) => set({ unit, after: unit === "minutes" ? Math.min(value.after, 60) : value.after })}
          />
        </>
      ) : (
        <span className="small muted">Off</span>
      )}
    </Row>
  );
}

// ---------------------------------------------------------------- Philips Hue lights

const HUE_DO_OPTIONS: readonly { value: HueStep["do"]; label: string }[] = [
  { value: "on", label: "Turn on" },
  { value: "off", label: "Turn off" },
  { value: "colour", label: "Colour and brightness" },
  { value: "scene", label: "Hue scene" },
  { value: "flash", label: "Flash" },
];

const HUE_FLASH_OPTIONS: readonly { value: HueStep["flash"]["how"]; label: string; signal: string | null }[] = [
  { value: "blink", label: "Blink", signal: "on_off" },
  { value: "blink-colour", label: "Blink in a colour", signal: "on_off_color" },
  { value: "swap", label: "Swap between two colours", signal: "alternating" },
  { value: "breathe", label: "Breathe once", signal: null },
];

/** The flash's colours, as drawn: pink, blue, green and amber. */
const FLASH_SWATCHES = LIGHT_SWATCHES.filter((s) => ["Pink", "Blue", "Green", "Amber"].includes(s.name));

const targetKey = (t: { kind: string; id: string } | null): string => (t ? `${t.kind}:${t.id}` : "");

/** The lights a room, zone or light stands for, as the bridge lists them. */
export function hueLightsOf(lists: HueLists | null, target: HueTarget | null): HueLists["lights"] {
  if (!lists || !target) return [];
  // By its id, or by its name after pairing again (S-53), as the step finds it when it runs.
  const id = findHueTarget(lists, target)?.id;
  if (target.kind === "light") return lists.lights.filter((l) => l.id === id);
  const group = (target.kind === "room" ? lists.rooms : lists.zones).find((r) => r.id === id);
  return group ? lists.lights.filter((l) => group.lights.includes(l.id)) : [];
}

/** The flashes every one of these lights can do; all of them when the lights aren't known. */
export function hueFlashesFor(lights: HueLists["lights"]): HueStep["flash"]["how"][] {
  return HUE_FLASH_OPTIONS.filter((o) => o.signal === null || lights.length === 0 || lights.every((l) => l.signals.includes(o.signal!))).map((o) => o.value);
}

function HueFields({ node, put, focus }: { node: ActionStep; put: Put; focus: string }): ReactElement {
  const hue = useTopic("hue.state");
  const lists = hue?.lists ?? null;
  const connected = !!hue?.bridge;
  useReadAgain("hue.refresh", connected);
  const s = hueParams(node.params);
  const groupsOnly = s.do === "scene";
  const lights = hueLightsOf(lists, s.target);
  /** The room, zone or light the step runs on now: by its id, or by its name on a bridge paired again (S-53). */
  const found = lists && s.target ? findHueTarget(lists, s.target) : null;
  const colour = lights.length === 0 || lights.some((l) => l.colour);
  const options = (): ReactElement[] => {
    if (!lists) return [];
    const room = (kind: "room" | "zone") => (r: HueLists["rooms"][number]) => (
      <option key={`${kind}:${r.id}`} value={`${kind}:${r.id}`}>{`${r.name} · ${r.lights.length} ${r.lights.length === 1 ? "light" : "lights"}`}</option>
    );
    return [
      <optgroup key="rooms" label="Rooms">
        {lists.rooms.map(room("room"))}
      </optgroup>,
      <optgroup key="zones" label="Zones">
        {lists.zones.map(room("zone"))}
      </optgroup>,
      ...(groupsOnly
        ? []
        : [
            <optgroup key="lights" label="Lights">
              {lists.lights.map((l) => (
                <option key={`light:${l.id}`} value={`light:${l.id}`}>
                  {l.name}
                </option>
              ))}
            </optgroup>,
          ]),
    ];
  };
  const known = (key: string): boolean =>
    !!lists &&
    (lists.rooms.some((r) => `room:${r.id}` === key) ||
      lists.zones.some((r) => `zone:${r.id}` === key) ||
      (!groupsOnly && lists.lights.some((l) => `light:${l.id}` === key)));
  const choose = (key: string): void => {
    const [kind, ...rest] = key.split(":");
    const id = rest.join(":");
    const from = kind === "room" ? lists?.rooms : kind === "zone" ? lists?.zones : lists?.lights;
    const found = from?.find((x) => x.id === id);
    if (!found || (kind !== "room" && kind !== "zone" && kind !== "light")) return;
    const target: HueTarget = { kind, id, name: found.name };
    put({ target, ...(s.scene && lists?.scenes.find((sc) => sc.id === s.scene?.id)?.group !== id ? { scene: null } : {}) });
  };
  const scenes = lists && found ? lists.scenes.filter((sc) => sc.group === found.id) : [];
  const flashes = hueFlashesFor(lights);
  const howChoices = HUE_FLASH_OPTIONS.filter((o) => flashes.includes(o.value) || o.value === s.flash.how);
  const [first = "#ff5ca8", second = "#3d7bff"] = s.flash.colours;
  const line =
    s.do === "scene"
      ? "The scenes of that room or zone, from the Hue app."
      : s.do === "flash"
        ? "The bridge does the blinking and stops by itself. Only what the chosen lights can do is offered."
        : "Back to how each light was just before, or to the scene the room was in. The rooms, zones, lights and scenes come from your Hue Bridge.";
  return (
    <div className="col lt-step">
      <div className="lt-f">
        <Row label="Lights">
          <select
            className="select lt-target"
            aria-label={groupsOnly ? "Room or zone" : "Room, zone or light"}
            data-re-focus={focus}
            value={targetKey(s.target)}
            onChange={(event) => choose(event.currentTarget.value)}
          >
            {!s.target && <option value="">Choose…</option>}
            {s.target && !known(targetKey(s.target)) && (
              <option value={targetKey(s.target)}>
                {groupsOnly && s.target.kind === "light"
                  ? `${s.target.name} (a scene needs a room or zone)`
                  : found?.byName
                    ? `${s.target.name} (found by its name on your bridge now)`
                    : lists
                      ? `${s.target.name} (not on your bridge now)`
                      : s.target.name}
              </option>
            )}
            {options()}
          </select>
        </Row>
        <Row label="Do">
          <Segmented
            label="Do"
            options={HUE_DO_OPTIONS.map((o) => ({ label: o.label }))}
            value={HUE_DO_OPTIONS.findIndex((o) => o.value === s.do)}
            onChange={(i) => put({ do: HUE_DO_OPTIONS[i]!.value })}
          />
        </Row>
        {s.do === "colour" && (
          <>
            <Row label={spell("Colour")}>
              <Colours
                label={spell("Colour")}
                value={s.colour}
                choices={colour ? LIGHT_SWATCHES : LIGHT_WHITES}
                pick={colour}
                onChange={(c) => put({ colour: c })}
              />
            </Row>
            <Row label="Brightness">
              <Brightness value={s.brightness} onChange={(brightness) => put({ brightness })} />
            </Row>
          </>
        )}
        {s.do === "scene" && (
          <Row label="Scene">
            <SelectBox
              label="Hue scene"
              value={s.scene?.id ?? ""}
              choices={scenes.map((sc) => ({ value: sc.id, label: sc.name }))}
              onChange={(id) => {
                const sc = scenes.find((x) => x.id === id);
                if (sc) put({ scene: { id: sc.id, name: sc.name } });
              }}
            />
          </Row>
        )}
        {s.do === "flash" ? (
          <>
            <Row label="How">
              <SelectBox
                label="How they flash"
                value={s.flash.how}
                choices={howChoices.map((o) => ({ value: o.value, label: spell(o.label) }))}
                onChange={(how) => put({ flash: { ...s.flash, how } })}
              />
            </Row>
            {(s.flash.how === "blink-colour" || s.flash.how === "swap") && (
              <Row label={spell("Colour")}>
                <Colours
                  label={s.flash.how === "swap" ? spell("First colour") : spell("Colour")}
                  value={first}
                  choices={FLASH_SWATCHES}
                  pick={false}
                  onChange={(c) => put({ flash: { ...s.flash, colours: s.flash.how === "swap" ? [c, second] : [c] } })}
                />
              </Row>
            )}
            {s.flash.how === "swap" && (
              <Row label="And">
                <Colours
                  label={spell("Second colour")}
                  value={second}
                  choices={FLASH_SWATCHES}
                  pick={false}
                  onChange={(c) => put({ flash: { ...s.flash, colours: [first, c] } })}
                />
              </Row>
            )}
            {s.flash.how !== "breathe" && (
              <Row label="For">
                <NumberBox
                  label="For"
                  value={s.flash.seconds}
                  min={1}
                  max={LIGHTS_LIMITS.flashSeconds}
                  unit="seconds"
                  onCommit={(v) => put({ flash: { ...s.flash, seconds: v ?? 10 } })}
                />
              </Row>
            )}
          </>
        ) : (
          <>
            <Row label="Fade">
              <Fade value={s.fadeSeconds} put={put} />
            </Row>
            <Afterwards value={s.putBack} them put={put} />
          </>
        )}
      </div>
      <span className="small dim">{connected ? (lists ? line : "Reading the lists from your Hue Bridge…") : HUE_NOT_CONNECTED}</span>
    </div>
  );
}

// ---------------------------------------------------------------- Home Assistant

const HA_WHAT_OPTIONS: readonly { value: HaStep["what"]; label: string }[] = [
  { value: "lights", label: "Lights" },
  { value: "scene", label: "A scene" },
  { value: "script", label: "A script" },
  { value: "action", label: "Any action" },
];

const HA_DO_OPTIONS: readonly { value: HaStep["do"]; label: string }[] = [
  { value: "flash", label: "Flash" },
  { value: "on", label: "Turn on" },
  { value: "off", label: "Turn off" },
  { value: "colour", label: "Colour and brightness" },
];

/** Home Assistant's actions and entities, asked for once a window (S-17-ha); asked again after a failure. */
let actionsAsked: Promise<HaActions> | null = null;
function useHaActions(when: boolean): { actions: HaAction[] | null; entities: HaActions["entities"] | null; failed: boolean } {
  const bridge = useBridge();
  const [read, setRead] = useState<HaActions | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!when) return;
    let live = true;
    actionsAsked ??= bridge.request("homeAssistant.actions", {});
    const asked = actionsAsked;
    asked.then(
      (got) => {
        if (live) setRead(got);
      },
      () => {
        if (actionsAsked === asked) actionsAsked = null;
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [bridge, when]);
  return { actions: read?.actions ?? null, entities: read?.entities ?? null, failed };
}

/** Actions whose name or Home Assistant name has every word typed. */
export function findActions(actions: readonly HaAction[], query: string): HaAction[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return actions.filter((a) => words.every((w) => a.name.toLowerCase().includes(w) || a.id.includes(w)));
}

function HaFields({ node, put, focus }: { node: ActionStep; put: Put; focus: string }): ReactElement {
  const ha = useTopic("homeAssistant.state");
  const lists = ha?.lists ?? null;
  const connected = !!ha?.auth;
  useReadAgain("homeAssistant.refresh", connected);
  const s = haParams(node.params);
  const can = haCanPutBack(s);
  const what = (
    <Row label="What">
      <Segmented
        label="What"
        options={HA_WHAT_OPTIONS.map((o) => ({ label: o.label }))}
        value={HA_WHAT_OPTIONS.findIndex((o) => o.value === s.what)}
        onChange={(i) => put({ what: HA_WHAT_OPTIONS[i]!.value })}
      />
    </Row>
  );
  let body: ReactNode = null;
  let line = "";
  switch (s.what) {
    case "lights": {
      const pick = (key: string): void => {
        const [kind, ...rest] = key.split(":");
        const id = rest.join(":");
        const found = kind === "area" ? lists?.areas?.find((a) => a.id === id) : lists?.lights.find((l) => l.id === id);
        if (found && (kind === "area" || kind === "light")) put({ target: { kind, id, name: found.name } });
      };
      const key = targetKey(s.target);
      const known = !!lists && ((lists.areas ?? []).some((a) => `area:${a.id}` === key) || lists.lights.some((l) => `light:${l.id}` === key));
      const lightOf = s.target?.kind === "light" ? lists?.lights.find((l) => l.id === s.target?.id) : null;
      const colour = !lightOf || lightOf.colour;
      line = [
        lists?.areas === null ? "Your Home Assistant didn't share its list of areas, so lights are listed one by one." : "",
        // HA5-3: as on Hue; Home Assistant would turn them off at 0.
        s.do === "colour" ? "0% is the dimmest the lights go: they stay on." : "",
      ]
        .filter(Boolean)
        .join(" ");
      body = (
        <>
          <Row label={lists?.areas === null ? "Light" : "Area or light"}>
            <select
              className="select lt-target"
              aria-label={lists?.areas === null ? "Light" : "Area or light"}
              value={key}
              onChange={(event) => pick(event.currentTarget.value)}
            >
              {!s.target && <option value="">Choose…</option>}
              {s.target && !known && <option value={key}>{lists ? `${s.target.name} (not in Home Assistant now)` : s.target.name}</option>}
              {lists?.areas && (
                <optgroup label="Areas">
                  {lists.areas.map((a) => (
                    <option key={a.id} value={`area:${a.id}`}>{`${a.name} · ${a.lights} ${a.lights === 1 ? "light" : "lights"}`}</option>
                  ))}
                </optgroup>
              )}
              {lists && (
                <optgroup label="Lights">
                  {lists.lights.map((l) => (
                    <option key={l.id} value={`light:${l.id}`}>
                      {l.name}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </Row>
          <Row label="Do">
            <SelectBox label="Do" value={s.do} choices={HA_DO_OPTIONS.map((o) => ({ ...o, label: spell(o.label) }))} onChange={(d) => put({ do: d })} />
          </Row>
          {s.do === "flash" && (
            <Row label="Flash">
              <Segmented
                label="Flash"
                options={[{ label: "Short" }, { label: "Long" }]}
                value={s.flash === "long" ? 1 : 0}
                onChange={(i) => put({ flash: i === 1 ? "long" : "short" })}
              />
            </Row>
          )}
          {s.do === "colour" && (
            <>
              <Row label={spell("Colour")}>
                <Colours
                  label={spell("Colour")}
                  value={s.colour}
                  choices={colour ? LIGHT_SWATCHES : LIGHT_WHITES}
                  pick={colour}
                  onChange={(c) => put({ colour: c })}
                />
              </Row>
              <Row label="Brightness">
                <Brightness value={s.brightness} onChange={(brightness) => put({ brightness })} />
              </Row>
            </>
          )}
          {s.do !== "flash" && (
            <Row label="Fade">
              <Fade value={s.fadeSeconds} put={put} />
            </Row>
          )}
          {can && <Afterwards value={s.putBack} them put={put} />}
        </>
      );
      break;
    }
    case "scene":
      body = (
        <>
          <Row label="Scene">
            <SelectBox
              label="Scene"
              value={s.scene?.id ?? ""}
              choices={(lists?.scenes ?? []).map((x) => ({ value: x.id, label: x.name }))}
              onChange={(id) => {
                const x = lists?.scenes.find((y) => y.id === id);
                if (x) put({ scene: { id: x.id, name: x.name } });
              }}
            />
          </Row>
          <Row label="Fade">
            <Fade value={s.fadeSeconds} put={put} />
          </Row>
        </>
      );
      line = "Turns the scene on. A scene can't be put back afterwards.";
      break;
    case "script":
      body = (
        <Row label="Script">
          <SelectBox
            label="Script"
            value={s.script?.id ?? ""}
            choices={(lists?.scripts ?? []).map((x) => ({ value: x.id, label: x.name }))}
            onChange={(id) => {
              const x = lists?.scripts.find((y) => y.id === id);
              if (x) put({ script: { id: x.id, name: x.name } });
            }}
          />
        </Row>
      );
      line = "Starts the script and carries on with the next step.";
      break;
    case "action":
      body = <ActionRows s={s} put={put} connected={connected} />;
      line = "The actions, and the details each one takes, come from your Home Assistant. Put it back returns the target to how it was just before.";
      break;
  }
  return (
    <div className="col lt-step" data-re-focus={focus} tabIndex={-1}>
      <div className="lt-f">
        {what}
        {body}
      </div>
      {(!connected || line !== "") && <span className="small dim">{connected ? line : HA_NOT_CONNECTED}</span>}
    </div>
  );
}

/** Whether an action's details can be shown as fields: one at least isn't JSON only. */
const fieldsFit = (a: HaAction | null): boolean => !!a && a.fields.some((f) => f.kind !== "other");

function ActionRows({ s, put, connected }: { s: HaStep; put: Put; connected: boolean }): ReactElement {
  const { actions, entities, failed } = useHaActions(connected);
  const action = actions?.find((a) => a.id === s.action?.id) ?? null;
  const [mode, setMode] = useState<"fields" | "json">(fieldsFit(action) ? "fields" : "json");
  // Another action chosen, or its description read: its fields when it has any, otherwise JSON.
  const shownFor = useRef(action?.id ?? null);
  useEffect(() => {
    const now = action?.id ?? null;
    if (now === shownFor.current) return;
    shownFor.current = now;
    setMode(fieldsFit(action) ? "fields" : "json");
  }, [action]);
  const pickItems = (query: string): MenuItem[] => {
    if (!actions)
      return [{ label: failed ? "Home Assistant didn't send its actions" : "Reading the actions…", later: failed ? "try again later" : "a moment" }];
    return findActions(actions, query)
      .slice(0, 60)
      .map((a) => ({
        label: a.name,
        hint: a.id,
        checked: a.id === s.action?.id,
        onSelect: () => put({ action: { id: a.id, name: a.name.slice(0, LIGHTS_LIMITS.name) }, data: {}, ...(a.target ? {} : { targets: [] }) }),
      }));
  };
  const domain = s.action?.id.split(".")[0] ?? "";
  // Every entity this Home Assistant user can see, the action's own kind first ("Desk fan", fan.desk_fan).
  const targetItems = (query: string): MenuItem[] => {
    if (!entities)
      return [
        { label: failed ? "Home Assistant didn't send its entities" : "Reading what Home Assistant has…", later: failed ? "try again later" : "a moment" },
      ];
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const free = entities.filter((e) => !s.targets.some((t) => t.id === e.id) && words.every((w) => e.id.includes(w) || e.name.toLowerCase().includes(w)));
    const sorted = [...free.filter((e) => e.domain === domain), ...free.filter((e) => e.domain !== domain)].slice(0, 50);
    const add = (id: string, name: string) => () => put({ targets: [...s.targets, { id, name }].slice(0, LIGHTS_LIMITS.targets) });
    return sorted.map((e) => ({ label: e.name, hint: e.id, onSelect: add(e.id, e.name) }));
  };
  return (
    <>
      <Row label="Action">
        <MenuButton
          label="Action"
          align="left"
          className="lt-action-menu"
          filter={{ label: "Find an action", placeholder: "Find an action", after: 0, none: "No action has those words." }}
          footer={actions ? `${actions.length.toLocaleString("en-GB")} actions, by name or by their Home Assistant name.` : undefined}
          trigger={
            <button type="button" className="lt-pick" aria-label={s.action ? `Action: ${s.action.name}` : "Choose an action"}>
              <span className="truncate">{s.action ? s.action.name : "Choose an action"}</span>
              {s.action && <span className="mono">{s.action.id}</span>}
              <Icon name="down" size="sm" />
            </button>
          }
          items={pickItems}
        />
      </Row>
      {(!action || action.target) && (
        <Row label="Target">
          {s.targets.map((t) => (
            <span className="chip lt-chip" key={t.id}>
              {t.name || t.id} {t.name && t.name !== t.id && <span className="mono dim">{t.id}</span>}
              <button
                type="button"
                className="lt-chip-x"
                aria-label={`Remove ${t.name || t.id}`}
                onClick={() => put({ targets: s.targets.filter((x) => x.id !== t.id) })}
              >
                <Icon name="x" size="sm" />
              </button>
            </span>
          ))}
          {s.targets.length < LIGHTS_LIMITS.targets && (
            <MenuButton
              label="Add a target"
              align="left"
              filter={{
                label: "Find a target",
                placeholder: "Find by name or entity, such as Desk fan",
                after: 0,
                none: "Nothing your Home Assistant user can see has those words.",
              }}
              footer={
                entities
                  ? `${entities.length.toLocaleString("en-GB")} ${entities.length === 1 ? "entity" : "entities"} your Home Assistant user can see.`
                  : undefined
              }
              trigger={
                <button type="button" className="btn ghost sm" aria-label="Add a target">
                  <Icon name="plus" size="sm" /> Add
                </button>
              }
              items={targetItems}
            />
          )}
        </Row>
      )}
      {s.action && (
        <Row label="Details" top>
          <div className="col lt-details">
            <div className="row lt-details-head">
              <Segmented
                label="Details as"
                options={[{ label: "Fields" }, { label: "JSON" }]}
                value={mode === "json" ? 1 : 0}
                onChange={(i) => setMode(i === 1 ? "json" : "fields")}
              />
              <span className="small dim">As Home Assistant describes this action</span>
            </div>
            {mode === "fields" ? <DetailFields action={action} data={s.data} put={put} /> : <DetailJson data={s.data} put={put} />}
          </div>
        </Row>
      )}
      {haCanPutBack(s) && <Afterwards value={s.putBack} them={false} put={put} />}
    </>
  );
}

function DetailFields({ action, data, put }: { action: HaAction | null; data: Record<string, unknown>; put: Put }): ReactElement {
  if (!action) return <p className="small dim">Reading what this action takes…</p>;
  if (action.fields.length === 0) return <p className="small dim">This action takes no details.</p>;
  const set = (key: string, value: unknown): void => {
    const next = { ...data };
    if (value === undefined) delete next[key];
    else next[key] = value;
    put({ data: next });
  };
  return (
    <div className="card lt-fields">
      {action.fields.map((f) => (
        <div className="setting" key={f.key}>
          <div className="grow">
            <b>{f.name || f.key}</b>
            <span>{f.description || (f.required ? "Needed" : "Optional")}</span>
          </div>
          <DetailField field={f} value={data[f.key]} set={(v) => set(f.key, v)} />
        </div>
      ))}
    </div>
  );
}

function DetailField({ field: f, value, set }: { field: HaField; value: unknown; set: (v: unknown) => void }): ReactElement {
  const label = f.name || f.key;
  switch (f.kind) {
    case "number":
      return (
        <NumberBox
          label={label}
          value={typeof value === "number" ? value : null}
          min={f.min ?? -1_000_000}
          max={f.max ?? 1_000_000}
          decimals
          allowEmpty
          unit={f.unit ?? undefined}
          onCommit={(v) => set(v ?? undefined)}
        />
      );
    case "boolean":
      return (
        <SelectBox
          label={label}
          value={value === true ? "yes" : value === false ? "no" : ""}
          choices={[
            { value: "", label: "Leave it" },
            { value: "yes", label: "Yes" },
            { value: "no", label: "No" },
          ]}
          onChange={(v) => set(v === "" ? undefined : v === "yes")}
        />
      );
    case "select":
      return (
        <SelectBox
          label={label}
          value={typeof value === "string" ? value : ""}
          choices={[{ value: "", label: "Leave it" }, ...f.options.map((o) => ({ value: o.value, label: o.label }))]}
          onChange={(v) => set(v === "" ? undefined : v)}
        />
      );
    case "text":
      return <TextBox label={label} value={typeof value === "string" ? value : ""} onChange={(v) => set(v === "" ? undefined : v)} />;
    case "other":
      return <span className="small dim">In JSON only</span>;
  }
}

/** The details as JSON. A mistake shows here, and the step needs a look until it is fixed (S-17-ha). */
function DetailJson({ data, put }: { data: Record<string, unknown>; put: Put }): ReactElement {
  const id = useId();
  const { setUnreadable } = useEditor();
  const shown = JSON.stringify(data, null, 2);
  const [text, setText] = useState(shown);
  const [problem, setProblem] = useState<string | null>(null);
  const last = useRef(shown);
  useEffect(() => {
    if (shown !== last.current) {
      last.current = shown;
      setText(shown);
      setProblem(null);
    }
  }, [shown]);
  useEffect(() => {
    setUnreadable(id, problem);
    return () => setUnreadable(id, null);
  }, [id, problem, setUnreadable]);
  const read = (raw: string): void => {
    setText(raw);
    let value: unknown;
    try {
      value = raw.trim() === "" ? {} : JSON.parse(raw);
    } catch (err) {
      setProblem(`The details aren't valid JSON: ${err instanceof Error ? err.message : "it can't be read"}.`);
      return;
    }
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      setProblem("The details must be a JSON object, in { }.");
      return;
    }
    if (JSON.stringify(value).length > LIGHTS_LIMITS.dataBytes) {
      setProblem(`The details must be smaller than ${LIGHTS_LIMITS.dataBytes / 1024} KB.`);
      return;
    }
    setProblem(null);
    last.current = JSON.stringify(value, null, 2);
    put({ data: value });
  };
  return (
    <>
      <textarea
        className="input lt-code"
        rows={4}
        spellCheck={false}
        aria-label="Details as JSON"
        aria-invalid={problem ? "true" : undefined}
        aria-describedby={problem ? `${id}-e` : undefined}
        value={text}
        onChange={(event) => read(event.currentTarget.value)}
      />
      {problem ? (
        <span className="error" id={`${id}-e`} role="alert">
          {problem}
        </span>
      ) : (
        <span className="small dim">For anything the fields don't cover. A mistake shows here, and the step needs a look until it is fixed.</span>
      )}
    </>
  );
}
