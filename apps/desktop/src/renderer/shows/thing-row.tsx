/**
 * One thing a part does, on S-38. The four most parts do (scene, music, message, title and category)
 * and a wait have their setting in the row; any other action says what it does in the rule editor's
 * words, and opens its settings under the row.
 */
import { useId, type ReactElement, type ReactNode } from "react";
import { RULE_LIMITS, type ActionNode, type ShowThing } from "@showsteward/protocol";
import { Icon, type IconName } from "@showsteward/ui";
import { ActionFields, stepIcon } from "../rules/rule-step-fields.js";
import { GroupLists } from "../rules/rule-steps.js";
import { Labelled, MessageBox, NumberBox, pathKey, SelectBox, TextBox, type EditorApi } from "../rules/rule-inputs.js";
import { stepDetail } from "../rules/rule-words.js";
import { musicChoice, musicChoices, musicFor, type MusicChoice } from "./show-music.js";
import { readTitleThing, thingGap, titleThing } from "./show-things.js";
import { foldSummary, sceneOf, thingName } from "./shows-format.js";

export const SCENE_ACTION = "obs.switch-scene";
export const MESSAGE_ACTION = "chat.send";

type ActionStep = Extract<ActionNode, { type: "action" }>;

interface RowProps {
  thing: ShowThing;
  index: number;
  /** OBS's scenes; null while OBS isn't connected. */
  scenes: readonly string[] | null;
  missing: readonly string[];
  put: (thing: ShowThing, typing?: boolean) => void;
  /** Its settings under the row are shown. */
  open: boolean;
  setOpen: (open: boolean) => void;
  api: EditorApi;
}

interface RowLook {
  icon: IconName;
  text: string | null;
  control: ReactNode;
  /** What more there is to set, under the row's field, at its left edge. */
  more: ReactNode;
  /** Music's To and Over sit side by side; other settings one under another. */
  moreInRow?: boolean;
}

export function ThingRow(props: RowProps): ReactElement {
  const { thing, api } = props;
  const id = useId();
  const look = rowLook(props, id);
  const gap = thingGap(thing.action);
  return (
    <>
      <Icon name={look.icon} />
      <div className="doit-what">
        <b>{thingName(thing.action, api.labels)}</b>
        {look.text && <span className="s">{look.text}</span>}
        {gap !== null && <span className="s doit-gap">{gap}</span>}
      </div>
      <div className="doit-set">{look.control}</div>
      {look.more && (
        <div className={look.moreInRow ? "doit-more doit-more-row" : "doit-more col"} id={`${id}-more`}>
          {look.more}
        </div>
      )}
    </>
  );
}

function rowLook(props: RowProps, id: string): RowLook {
  const { thing, index, api, put, open, setOpen } = props;
  const { action } = thing;
  const set = (next: ActionNode, typing?: boolean): void => put({ ...thing, action: next }, typing);
  const path = ["steps", index];
  const focus = `${pathKey(path)}:field`;

  const titled = readTitleThing(action);
  if (titled)
    return {
      icon: "edit",
      text: "Leave one empty to keep what you have",
      control: (
        <div className="doit-two">
          <TextBox label="Title" placeholder="Title: keep it" value={titled.title} onChange={(title) => set(titleThing({ ...titled, title }))} />
          <TextBox label="Category" placeholder="Category: keep it" value={titled.category} onChange={(category) => set(titleThing({ ...titled, category }))} />
        </div>
      ),
      more: null,
    };
  if (action.type === "wait")
    return {
      icon: "clock",
      text: "Everything under it waits too",
      control: (
        <NumberBox
          label="Wait, in seconds"
          unit="seconds"
          min={0}
          max={RULE_LIMITS.maxWaitMs / 1_000}
          decimals
          value={action.ms / 1_000}
          onCommit={(n) => n !== null && set({ type: "wait", ms: Math.round(n * 1_000) })}
        />
      ),
      more: null,
    };
  if (action.type === "action" && action.action === SCENE_ACTION) return { icon: "tv", text: "In OBS", control: <SceneBox {...props} />, more: null };
  if (action.type === "action" && action.action === MESSAGE_ACTION)
    return {
      icon: "chat",
      text: "Sent once each show, also if you come Back here",
      control: (
        <TextBox
          label="Message"
          placeholder="What to say"
          value={typeof action.params.text === "string" ? action.params.text : ""}
          onChange={(text) => set({ ...action, params: { ...action.params, text } })}
        />
      ),
      more: null,
    };
  const music = action.type === "action" ? musicChoice(action) : null;
  if (action.type === "action" && music)
    return {
      icon: "music",
      text: "Play a playlist, pause, or change the volume",
      control: (
        <SelectBox<MusicChoice>
          label="Music"
          wide
          value={music}
          choices={musicChoices(api.playlists ?? [], music)}
          onChange={(choice) => set(musicFor(choice, action), false)}
        />
      ),
      more: <MusicMore action={action} choice={music} set={set} focus={focus} />,
      moreInRow: music !== "more",
    };

  // UX-019: closed, the fold says what is set ("Stays on until a part hides it").
  const summary = open ? null : foldSummary(action);
  return {
    icon: stepIcon(action),
    text: stepDetail(action, api.labels),
    control: (
      <button
        type="button"
        className="btn ghost sm doit-open"
        aria-expanded={open}
        aria-controls={open ? `${id}-more` : undefined}
        aria-label={summary ? `Settings: ${summary}` : undefined}
        onClick={() => setOpen(!open)}
      >
        {summary && <span className="small doit-sum">{summary}</span>}
        <span className="doit-open-label">
          Settings <Icon name={open ? "up" : "down"} size="sm" />
        </span>
      </button>
    ),
    more: open ? otherFields(action, set, path, focus) : null,
  };
}

function otherFields(action: ActionNode, set: (next: ActionNode) => void, path: readonly (string | number)[], focus: string): ReactNode {
  if (action.type === "action") return <ActionFields node={action} set={set} focus={focus} />;
  if (action.type === "set")
    return (
      <>
        <Labelled label="Name">
          <TextBox label="Name of the text" mono focusKey={focus} value={action.name} onChange={(name) => set({ ...action, name: name.trim() })} />
        </Labelled>
        <MessageBox label="The text" value={action.template} onChange={(template) => set({ ...action, template })} />
      </>
    );
  return <GroupLists node={action} path={path} />;
}

/** OBS's scenes; the one chosen stays in the list, marked, when it has gone. Typed while OBS is away. */
function SceneBox({ thing, scenes, put }: RowProps): ReactElement {
  const id = useId();
  const scene = sceneOf(thing) ?? "";
  const choose = (name: string, typing: boolean): void => put({ ...thing, action: { type: "action", action: SCENE_ACTION, params: { scene: name } } }, typing);
  if (scenes === null)
    return (
      <>
        <TextBox label="Scene" placeholder="The scene's name in OBS" value={scene} onChange={(name) => choose(name, true)} />
        <span className="small dim">Open OBS to choose from its scenes.</span>
      </>
    );
  const gone = scene !== "" && !scenes.includes(scene);
  return (
    <>
      <select
        className="select"
        aria-label="Scene"
        aria-invalid={gone ? "true" : undefined}
        aria-describedby={gone ? `${id}-gone` : undefined}
        value={scene}
        onChange={(event) => choose(event.currentTarget.value, false)}
      >
        {scene === "" && <option value="">Choose a scene</option>}
        {gone && <option value={scene}>{`${scene} (not in OBS)`}</option>}
        {scenes.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </select>
      {gone && (
        <span className="small doit-gap" id={`${id}-gone`}>
          There is no "{scene}" in OBS now. Choose another.
        </span>
      )}
    </>
  );
}

function MusicMore({
  action,
  choice,
  set,
  focus,
}: {
  action: ActionStep;
  choice: MusicChoice;
  set: (next: ActionNode) => void;
  focus: string;
}): ReactElement | null {
  const p = action.params;
  const num = (v: unknown): number | null => (typeof v === "number" ? v : null);
  const param = (key: string, value: number | null): void => set({ ...action, params: { ...p, [key]: value ?? 0 } });
  if (choice === "more") return <ActionFields node={action} set={set} focus={focus} />;
  const volume = choice === "lower" || choice === "volume";
  const fade = choice === "lower" || choice === "raise";
  if (!volume && !fade) return null;
  return (
    <>
      {volume && (
        <Labelled label="To">
          <NumberBox key={choice} label="How loud, on stream" unit="%" min={0} max={100} value={num(p.percent)} onCommit={(n) => param("percent", n)} />
        </Labelled>
      )}
      {fade && (
        <Labelled label="Over">
          <NumberBox
            key={choice}
            label="How long it takes"
            unit="seconds"
            decimals
            min={0}
            max={30}
            value={num(p.seconds)}
            onCommit={(n) => param("seconds", n)}
          />
        </Labelled>
      )}
      {choice === "lower" && <p className="small dim">It stays down until another part raises it back.</p>}
    </>
  );
}
