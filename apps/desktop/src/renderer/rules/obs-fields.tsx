/**
 * The settings of decision record 38's OBS steps in the rule editor (S-17 "the new actions"):
 * filters, text, image and media files, media control, volume, recording, chapters and the
 * instant replay. With OBS connected, the source lists come from OBS, and only the filters on the
 * chosen source are offered; without it, names are typed as OBS shows them.
 */
import { useEffect, useId, useState, type ReactElement } from "react";
import type { ActionNode, ObsInputInfo } from "@showsteward/protocol";
import { Button, Segmented } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { Labelled, MessageBox, NumberBox, SelectBox, TextBox, useEditor } from "./rule-inputs.js";
import { OBS_MORE_ACTIONS } from "./obs-words.js";

type ActionStep = Extract<ActionNode, { type: "action" }>;

export const hasObsFields = (action: string): boolean => OBS_MORE_ACTIONS.includes(action);

const isText = (kind: string): boolean => /^text_(gdiplus|ft2_source)/.test(kind);
const isImage = (kind: string): boolean => kind === "image_source";
const isMedia = (kind: string): boolean => kind === "ffmpeg_source" || kind === "vlc_source";

/** OBS's inputs, once, and again when `connected` changes; null while OBS is not connected (or not answering). */
export function useObsInputs(connected = true): readonly ObsInputInfo[] | null {
  const bridge = useBridge();
  const [inputs, setInputs] = useState<readonly ObsInputInfo[] | null>(null);
  useEffect(() => {
    let live = true;
    bridge.request("obs.getInputs", {}).then(
      (got) => live && setInputs(got.inputs),
      () => live && setInputs(null),
    );
    return () => {
      live = false;
    };
  }, [bridge, connected]);
  return inputs;
}

/** The filters on one source, by name; null while not known. */
export function useFilters(source: string, connected = true): readonly string[] | null {
  const bridge = useBridge();
  const [filters, setFilters] = useState<readonly string[] | null>(null);
  useEffect(() => {
    const name = source.trim();
    setFilters(null);
    if (!name) return;
    let live = true;
    const timer = setTimeout(() => {
      bridge.request("obs.getSourceFilters", { sourceName: name }).then(
        (got) => live && setFilters(got.filters.map((f) => f.name)),
        () => live && setFilters(null),
      );
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [bridge, source, connected]);
  return filters;
}

/** A source by its name, with OBS's own offered as it is typed. */
export function ObsSourceBox({
  label,
  names,
  value,
  placeholder,
  focusKey,
  onChange,
}: {
  label: string;
  names: readonly string[];
  value: string;
  placeholder: string;
  focusKey?: string;
  onChange: (source: string) => void;
}): ReactElement {
  const listId = `obs-sources-${useId()}`;
  return (
    <>
      <TextBox label={label} list={listId} focusKey={focusKey} value={value} placeholder={placeholder} onChange={onChange} />
      <datalist id={listId}>
        {[...new Set(names)].map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
    </>
  );
}

/** A filter: the ones on the chosen source, or typed while they aren't known. */
export function ObsFilterBox({
  filters,
  value,
  onChange,
}: {
  filters: readonly string[] | null;
  value: string;
  onChange: (filter: string) => void;
}): ReactElement {
  return filters && filters.length > 0 ? (
    <SelectBox label="Filter" value={value} choices={filters.map((f) => ({ value: f, label: f }))} onChange={onChange} />
  ) : (
    <TextBox label="Filter" value={value} placeholder="Red alert" onChange={onChange} />
  );
}

const str = (v: unknown): string => (typeof v === "string" ? v : "");

export function ObsActionFields({ node, put, focus }: { node: ActionStep; put: (changes: Record<string, unknown>) => void; focus: string }): ReactElement {
  const api = useEditor();
  const bridge = useBridge();
  const inputs = useObsInputs();
  const p = node.params;
  const source = str(p.source);
  const filters = useFilters(node.action === "obs.set-filter" ? source : "");
  const typeNames = <p className="small dim">Type the names as OBS shows them. With OBS connected, its sources are offered here.</p>;

  const sourceRow = (label: string, fits: (kind: string) => boolean, placeholder: string, withScenes = false): ReactElement => {
    const names = [...(inputs ?? []).filter((i) => fits(i.kind)).map((i) => i.name), ...(withScenes ? api.scenes : [])];
    return (
      <Labelled label="Source">
        <ObsSourceBox label={label} names={names} focusKey={focus} value={source} placeholder={placeholder} onChange={(v) => put({ source: v })} />
      </Labelled>
    );
  };

  switch (node.action) {
    case "obs.set-filter": {
      const to = p.to === "off" ? 1 : p.to === "toggle" ? 2 : 0;
      const back = typeof p.backAfterMs === "number" && p.backAfterMs > 0;
      return (
        <>
          {sourceRow("OBS source the filter is on", () => true, "Webcam", true)}
          <Labelled label="Filter">
            <ObsFilterBox filters={filters} value={str(p.filter)} onChange={(filter) => put({ filter })} />
          </Labelled>
          <Labelled label="Make it">
            <Segmented
              label="Make it"
              className="re-seg"
              value={to}
              options={[{ label: "On" }, { label: "Off" }, { label: "The other way" }]}
              onChange={(i) => put({ to: i === 1 ? "off" : i === 2 ? "toggle" : "on" })}
            />
          </Labelled>
          <Labelled label="Then">
            <label className="check small">
              <input className="box" type="checkbox" checked={back} onChange={(e) => put({ backAfterMs: e.currentTarget.checked ? 120_000 : undefined })} />
              <span>Turn it back after</span>
            </label>
            {back && (
              <NumberBox
                label="Turn it back after how many minutes"
                unit="minutes"
                min={1}
                max={60}
                value={Math.max(1, Math.round((p.backAfterMs as number) / 60_000))}
                onCommit={(n) => n !== null && put({ backAfterMs: n * 60_000 })}
              />
            )}
          </Labelled>
          {inputs ? (
            <p className="small dim">The lists come from OBS. Only filters on that source are offered.</p>
          ) : (
            <p className="small dim">Type the names as OBS shows them. With OBS connected, its sources and filters are offered here.</p>
          )}
        </>
      );
    }
    case "obs.set-text":
      return (
        <>
          {sourceRow("OBS text source", isText, "Game sign")}
          <MessageBox label="Text" value={str(p.text)} onChange={(text) => put({ text })} />
          {inputs ? <p className="small dim">Only OBS text sources are offered. Up to 2,000 characters.</p> : typeNames}
        </>
      );
    case "obs.set-file": {
      const kind = inputs?.find((i) => i.name === source)?.kind ?? "";
      return (
        <>
          {sourceRow("OBS image or media source", (k) => isImage(k) || isMedia(k), "Logo")}
          <Labelled label="File">
            <TextBox label="The file's full path" mono value={str(p.file)} placeholder="C:\Stream\logo-winter.png" onChange={(file) => put({ file })} />
            <Button
              label="Choose…"
              size="sm"
              onClick={() =>
                void bridge.files.pick(isImage(kind) ? "image" : "media").then((picked) => {
                  const first = picked[0];
                  if (first) put({ file: first.path });
                })
              }
            />
          </Labelled>
          <p className="small dim">The file stays where it is on this PC; OBS reads it from there.</p>
        </>
      );
    }
    case "obs.media": {
      const order = ["play", "pause", "restart", "stop"] as const;
      const at = Math.max(0, order.indexOf(str(p.do) as (typeof order)[number]));
      return (
        <>
          {sourceRow("OBS media source", isMedia, "Boss intro")}
          <Labelled label="Do">
            <Segmented
              label="What to do"
              className="re-seg"
              value={at}
              options={[{ label: "Play" }, { label: "Pause" }, { label: "Restart" }, { label: "Stop" }]}
              onChange={(i) => put({ do: order[i] ?? "play" })}
            />
          </Labelled>
          {!inputs && typeNames}
        </>
      );
    }
    case "obs.set-volume": {
      const over = typeof p.overMs === "number" ? p.overMs / 1000 : 0;
      return (
        <>
          {sourceRow("OBS source", () => true, "Game audio")}
          <Labelled label="Volume">
            <NumberBox
              label="Volume, as a percentage of full"
              unit="%"
              min={0}
              max={100}
              value={typeof p.percent === "number" ? p.percent : 100}
              onCommit={(n) => n !== null && put({ percent: n })}
            />
          </Labelled>
          <Labelled label="Over">
            <NumberBox
              label="Fade over how many seconds"
              unit="seconds"
              min={0}
              max={10}
              decimals
              value={over}
              onCommit={(n) => n !== null && put({ overMs: n > 0 ? Math.round(n * 1000) : undefined })}
            />
          </Labelled>
          <p className="small dim">0 seconds changes it at once.</p>
          {!inputs && typeNames}
        </>
      );
    }
    case "obs.recording":
      return (
        <>
          <Segmented
            label="Start or stop recording"
            className="re-seg"
            value={p.start === false ? 1 : 0}
            options={[{ label: "Start" }, { label: "Stop" }]}
            onChange={(i) => put({ start: i === 0 })}
          />
          <p className="small muted">Asks you on the dashboard first. With no answer in 60 seconds it is not done, and the rule carries on.</p>
        </>
      );
    case "obs.chapter":
      return (
        <>
          <MessageBox label="Chapter name" focusKey={focus} value={str(p.name)} onChange={(name) => put({ name })} />
          <p className="small dim">Only while OBS records as Hybrid MP4. It never asks. Empty: OBS names it.</p>
        </>
      );
    case "obs.replay":
      return (
        <>
          <label className="check small">
            <input
              className="box"
              type="checkbox"
              data-re-focus={focus}
              checked={p.play !== false}
              onChange={(e) => put({ play: e.currentTarget.checked ? true : false })}
            />
            <span>Play it on stream</span>
          </label>
          {p.play !== false && (
            <label className="check small">
              <input className="box" type="checkbox" checked={p.sound === true} onChange={(e) => put({ sound: e.currentTarget.checked })} />
              <span>With its sound (music is lowered while it plays)</span>
            </label>
          )}
          <p className="small dim">Needs OBS's replay buffer running. If it isn't, the step fails and says so.</p>
        </>
      );
    default:
      return <p className="small dim">This action's settings are kept as they are.</p>;
  }
}
