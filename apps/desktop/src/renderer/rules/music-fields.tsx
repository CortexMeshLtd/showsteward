/**
 * The settings of the music steps in the rule editor (S-17 "Music"): lowering it and bringing it
 * back, playing, pausing, skipping, its volume on stream, and playing a playlist or one track, now
 * or in the queue. Rewards, commands, deck buttons and hotkeys run the same steps.
 */
import { useEffect, useState, type ReactElement } from "react";
import { MUSIC_LABEL_WORDS, type ActionNode, type MusicTrack } from "@showsteward/protocol";
import { Button, Segmented, spell } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { Labelled, NumberBox, SelectBox, useEditor } from "./rule-inputs.js";
import { MUSIC_ACTIONS, MUSIC_DOES, MUSIC_WHEN, musicDoParams, trackParam } from "./music-words.js";

type ActionStep = Extract<ActionNode, { type: "action" }>;
type Put = (changes: Record<string, unknown>) => void;

export const hasMusicFields = (action: string): boolean => MUSIC_ACTIONS.includes(action);

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const num = (v: unknown): number | null => (typeof v === "number" ? v : null);
const SEARCH_WAIT_MS = 250;
const SHOWN = 8;

/** Finds one track in the library by title, artist or album. */
function TrackSearch({ focus, onPick }: { focus: string; onPick: (track: MusicTrack) => void }): ReactElement {
  const bridge = useBridge();
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ query: string; tracks: readonly MusicTrack[]; problem: string | null } | null>(null);
  const asked = query.trim();
  useEffect(() => {
    if (!asked) return;
    let live = true;
    const timer = setTimeout(() => {
      void bridge.request("musicLibrary.search", { query: asked }).then(
        (r) => live && setFound({ query: asked, tracks: r.tracks.slice(0, SHOWN), problem: null }),
        (err: unknown) =>
          live &&
          setFound({
            query: asked,
            tracks: [],
            problem:
              err instanceof Error && "code" in err && err.code === "bad_request" ? err.message : "Your library could not be searched. Try again in a moment.",
          }),
      );
    }, SEARCH_WAIT_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [bridge, asked]);
  const answer = asked && found?.query === asked ? found : null;
  return (
    <>
      <Labelled label="Track">
        <input
          className="input re-text"
          type="search"
          autoComplete="off"
          aria-label="Find a track in your music library"
          placeholder="Title, artist or album"
          data-re-focus={focus}
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
        />
      </Labelled>
      {answer && answer.tracks.length > 0 && (
        <ul className="re-tracks" aria-label="Tracks found">
          {answer.tracks.map((t) => (
            <li key={`${t.provider}:${t.id}`}>
              <button type="button" className="re-track" onClick={() => onPick(t)}>
                <b>{t.title}</b>
                <span className="small muted">
                  {[t.artist || "Artist not known", t.label === "listen-only" ? MUSIC_LABEL_WORDS[t.label] : null].filter(Boolean).join(" · ")}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="small dim" role="status">
        {answer ? (answer.problem ?? (answer.tracks.length === 0 ? `Nothing in your library matches "${asked}".` : "")) : ""}
      </p>
    </>
  );
}

function PlayFields({ node, put, focus }: { node: ActionStep; put: Put; focus: string }): ReactElement {
  const { playlists, focusLater } = useEditor();
  const p = node.params;
  const track = trackParam(p.track);
  const oneTrack = p.playlist === undefined;
  const when = MUSIC_WHEN.find((w) => w.value === p.when)?.value ?? "now";
  return (
    <>
      <Labelled label="Play">
        <Segmented
          label="What to play"
          className="re-seg re-seg-fit"
          value={oneTrack ? 1 : 0}
          options={[{ label: "A playlist" }, { label: "One track" }]}
          onChange={(i) => put(i === 1 ? { playlist: undefined } : { playlist: "", track: undefined, name: undefined })}
        />
      </Labelled>
      {!oneTrack ? (
        <>
          <Labelled label="Playlist">
            <SelectBox
              label="Playlist"
              wide="line"
              value={str(p.playlist)}
              choices={(playlists ?? []).map((x) => ({ value: x.id, label: x.name }))}
              onChange={(playlist) => put({ playlist })}
              focusKey={focus}
            />
          </Labelled>
          {playlists?.length === 0 && <p className="small dim">You have no playlists yet. Make one in the Studio, under Music.</p>}
        </>
      ) : track ? (
        <Labelled label="Track">
          <span className="grow re-anim-name">{str(p.name) || "A track from your library"}</span>
          <Button
            label="Change"
            size="sm"
            data-re-focus={focus}
            aria-label={`Change the track, now ${str(p.name) || "a track from your library"}`}
            onClick={() => {
              put({ track: undefined, name: undefined });
              focusLater(focus);
            }}
          />
        </Labelled>
      ) : (
        <TrackSearch
          focus={focus}
          onPick={(t) => {
            put({ track: { provider: t.provider, id: t.id }, name: t.title });
            focusLater(focus);
          }}
        />
      )}
      <Labelled label="When">
        <SelectBox label="When it plays" wide="line" value={when} choices={MUSIC_WHEN} onChange={(v) => put({ when: v })} />
      </Labelled>
      <p className="small dim">
        {spell('The viewer who set this off is shown as who asked for it. While you are live, music labelled "Do not stream" is not played.')}
      </p>
    </>
  );
}

export function MusicActionFields({ node, put, focus }: { node: ActionStep; put: Put; focus: string }): ReactElement {
  const p = node.params;
  if (node.action === "music.play") return <PlayFields node={node} put={put} focus={focus} />;
  const what = MUSIC_DOES.find((d) => d.value === p.do)?.value ?? "lower";
  return (
    <>
      <Labelled label="Do">
        <SelectBox label="What to do with the music" wide="line" value={what} choices={MUSIC_DOES} onChange={(v) => put(musicDoParams(v))} focusKey={focus} />
      </Labelled>
      {(what === "lower" || what === "volume") && (
        <Labelled label="To">
          <NumberBox
            key={what}
            label={what === "lower" ? "How loud it stays on stream" : "Volume on stream"}
            unit="%"
            min={0}
            max={100}
            value={num(p.percent)}
            onCommit={(v) => put({ percent: v ?? 0 })}
          />
        </Labelled>
      )}
      {(what === "lower" || what === "raise") && (
        <Labelled label="Over">
          <NumberBox
            key={what}
            label="How long it takes"
            unit="seconds"
            decimals
            min={0}
            max={30}
            value={num(p.seconds)}
            onCommit={(v) => put({ seconds: v ?? 0 })}
          />
        </Labelled>
      )}
      {what === "lower" && <p className="small dim">It stays down until another step raises it back.</p>}
    </>
  );
}
