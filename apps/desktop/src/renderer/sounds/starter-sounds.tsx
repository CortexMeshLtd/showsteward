/**
 * S-59, Add the starter sounds (decision record 66): the sounds that come with ShowSteward (`sounds.starters`), by
 * group in SOUND_STARTER_GROUPS' order. Nothing is ticked at first; each can be heard here before it is ticked (one
 * at a time, through this PC's speakers, never on stream). One already added says "Added" and can't be ticked again;
 * one whose name the streamer already has is added with a dash and a number, as `addedAs` says. Add
 * (`sounds.addStarters`) makes each an ordinary sound: free, played by #, the wait from Settings, the small alert
 * on, no reward.
 *
 * Keyboard: Tab goes the groups, the search, then each group's Tick all and its sounds (Space ticks, Enter plays),
 * then Untick all, Cancel and Add.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactElement } from "react";
import { assetPath, SOUND_STARTER_GROUPS, type SoundsState, type SoundStarter, type SoundStarterGroup } from "@showsteward/protocol";
import { Button, Dialog, Icon, Segmented } from "@showsteward/ui";
import { useSoundPlayer } from "../assets/media.js";
import { useBridge } from "../bridge.js";
import { addStartersLabel, eachStarterLine, secondsText, starterGroups, tickedWords } from "./sounds-format.js";
import { whyNot } from "../shell/why-not.js";

const NO_ANSWER = "ShowSteward's background service did not answer. Try again.";

export function StarterSounds({ state, onClose, onAdded }: { state: SoundsState; onClose: () => void; onAdded: (names: string[]) => void }): ReactElement {
  const bridge = useBridge();
  const player = useSoundPlayer();
  const dialog = useRef<HTMLDialogElement>(null);
  const ids = useId();
  const [starters, setStarters] = useState<SoundStarter[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [only, setOnly] = useState<SoundStarterGroup | null>(null);
  const [search, setSearch] = useState("");
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  // Asked again whenever the sounds change (one added or deleted elsewhere changes "Added" and the names).
  const version = state.sounds.length;
  useEffect(() => {
    let live = true;
    bridge.request("sounds.starters", {}).then(
      (answer) => {
        if (!live) return;
        setStarters(answer.starters);
        setFailed(null);
        // A sound added meanwhile can't be ticked any more.
        setTicked((now) => new Set([...now].filter((n) => answer.starters.some((s) => s.name === n && !s.added))));
      },
      () => live && setFailed("The starter sounds could not be read. Close this and try again."),
    );
    return () => {
      live = false;
    };
  }, [bridge, version]);

  const all = starters ?? [];
  const groups = starterGroups(all, only, search);
  const added = all.filter((s) => s.added).length;
  const allAdded = all.length > 0 && added === all.length;
  const count = (g: SoundStarterGroup): number => all.filter((s) => s.group === g).length;
  const shownGroups = SOUND_STARTER_GROUPS.filter((g) => count(g) > 0);
  const toggle = (name: string, on: boolean): void =>
    setTicked((now) => {
      const next = new Set(now);
      if (on) next.add(name);
      else next.delete(name);
      return next;
    });
  const listen = (s: SoundStarter): void => player.toggle(`starter:${s.name}`, assetPath(s.asset));
  const words = tickedWords(ticked.size, added);

  const add = async (): Promise<void> => {
    if (busy || ticked.size === 0) return;
    setBusy(true);
    setProblem(null);
    // In the list's order, so the names said after are in the order they were shown.
    const names = all.filter((s) => ticked.has(s.name)).map((s) => s.name);
    try {
      const result = await bridge.request("sounds.addStarters", { names });
      if (!result.ok) {
        setProblem(result.reason);
        return;
      }
      // The names they were added as: a clashing one has its dash and number.
      onAdded(names.map((n) => all.find((s) => s.name === n)?.addedAs ?? n));
      dialog.current?.close("added");
    } catch (err) {
      setProblem(whyNot(err, NO_ANSWER));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog ref={dialog} className="dialog wide sn-starters" size="wide" labelledBy={`${ids}-title`} onClose={onClose}>
      <div className="row">
        <h2 className="grow" id={`${ids}-title`}>
          Add the starter sounds
        </h2>
        <Button label="Close" icon="x" iconOnly variant="ghost" size="sm" onClick={() => dialog.current?.close("")} />
      </div>
      <p className="muted sn-starters-lead">
        {`${all.length || state.starters.all} short sounds that come with ShowSteward. Their makers gave them to everyone (CC0), so you can play them on stream, change them and share them with no credit needed. Tick the ones you want.`}
      </p>
      {failed ? (
        <p className="error">{failed}</p>
      ) : !starters ? (
        <p className="muted">Loading the starter sounds…</p>
      ) : allAdded ? (
        <div className="card small muted">{`You've added all ${all.length}. Deleted ones come back here, ready to add again.`}</div>
      ) : (
        <>
          <div className="row sn-starters-tools">
            <Segmented
              label="Groups"
              value={only === null ? 0 : shownGroups.indexOf(only) + 1}
              options={[{ label: `All ${all.length}` }, ...shownGroups.map((g) => ({ label: `${g} ${count(g)}` }))]}
              onChange={(i) => setOnly(i === 0 ? null : (shownGroups[i - 1] ?? null))}
            />
            <span className="spacer" />
            <div className="search sn-starters-search">
              <Icon name="search" size="sm" />
              <input
                className="input"
                type="search"
                placeholder="Find one"
                aria-label="Find a starter sound"
                value={search}
                onChange={(e) => setSearch(e.currentTarget.value)}
              />
            </div>
          </div>
          <div className="sn-starters-list">
            {groups.length === 0 && <p className="muted">{`No starter sound is called #${search.trim().replace(/^#+/, "")}.`}</p>}
            {groups.map(({ group, starters: list }) => {
              const free = list.filter((s) => !s.added);
              return (
                <section key={group} aria-label={group}>
                  <div className="sn-grp">
                    {group} <span className="dim">{list.length}</span>
                    <span className="spacer" />
                    {free.length > 0 && (
                      <Button
                        label={`Tick all ${free.length}`}
                        size="sm"
                        variant="ghost"
                        onClick={() => setTicked((now) => new Set([...now, ...free.map((s) => s.name)]))}
                      />
                    )}
                  </div>
                  <div className="sn-st">
                    {list.map((s) => (
                      <StarterItem
                        key={s.name}
                        starter={s}
                        ticked={ticked.has(s.name)}
                        playing={player.playing === `starter:${s.name}`}
                        onTick={toggle}
                        onListen={listen}
                      />
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        </>
      )}
      {problem && (
        <p className="error" role="alert">
          {problem}
        </p>
      )}
      <div className="row sn-starters-foot">
        <span className="small">
          <b>{words.ticked}</b>
          {words.added && <span className="muted">{` · ${words.added}`}</span>}
        </span>
        <Button label="Untick all" size="sm" variant="ghost" disabled={ticked.size === 0} onClick={() => setTicked(new Set())} />
        <span className="spacer" />
        <span className="small muted sn-each">{eachStarterLine(state.settings)}</span>
        <Button label="Cancel" variant="ghost" onClick={() => dialog.current?.close("")} />
        <Button label={addStartersLabel(ticked.size)} variant="primary" busy={busy} disabled={ticked.size === 0} onClick={() => void add()} />
      </div>
    </Dialog>
  );
}

function StarterItem({
  starter,
  ticked,
  playing,
  onTick,
  onListen,
}: {
  starter: SoundStarter;
  ticked: boolean;
  playing: boolean;
  onTick: (name: string, on: boolean) => void;
  onListen: (s: SoundStarter) => void;
}): ReactElement {
  const shownName = `#${starter.addedAs ?? starter.name}`;
  const cls = ["sn-si", ticked && "on", starter.added && "have"].filter(Boolean).join(" ");
  return (
    <div
      className={cls}
      onClick={(event) => {
        if (starter.added || (event.target as Element).closest("button, input")) return;
        onTick(starter.name, !ticked);
      }}
    >
      <input
        type="checkbox"
        className="box"
        aria-label={shownName}
        checked={ticked || starter.added}
        disabled={starter.added}
        onChange={(event) => onTick(starter.name, event.currentTarget.checked)}
        onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          onListen(starter);
        }}
      />
      <Button
        label={playing ? `Stop #${starter.name}` : `Listen to #${starter.name}`}
        asWritten
        icon={playing ? "pause" : "play"}
        iconOnly
        size="sm"
        variant="ghost"
        className={playing ? "sn-playing" : undefined}
        onClick={() => onListen(starter)}
      />
      <span className="nm">{shownName}</span>
      {starter.added ? (
        <span className="len">Added</span>
      ) : starter.addedAs ? (
        <span className="len" title={`You have your own #${starter.name}`}>{`Yours is #${starter.name}`}</span>
      ) : (
        <span className="len">{secondsText(starter.durationMs)}</span>
      )}
    </div>
  );
}
