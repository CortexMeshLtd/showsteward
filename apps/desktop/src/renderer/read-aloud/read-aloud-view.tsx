/**
 * S-31 Read aloud (Studio, Sound), mock-up docs/v2/mockups/studio.html "S-31": where viewers hear
 * it, the voices in three groups (a radio group: the arrow keys pick the usual voice), Test for each,
 * Rename and Delete for Your voices, the usual speed, the clean-up every step uses with Try it,
 * taking turns, and "Used by" with Test in OBS. Every control saves at once
 * (`readAloud.saveSettings`, only the field changed) and the page follows `readAloud.state`.
 *
 * The cards of X-18 (no voices; a voice that has gone) and X-19 (the overlay away, muted in OBS, or
 * not in the scene on stream) show here when they apply. Decision 61: with a source for each layout
 * they name the source of the scene on air; "Put it back" opens X-20 for it, "Unmute it in OBS"
 * unmutes that source, and a scene with no overlay gets "Give it a layout".
 */
import { useEffect, useId, useState, type KeyboardEvent, type ReactElement, type ReactNode } from "react";
import { READ_ALOUD_LIMITS, type ReadAloudSettingsPatch, type ReadAloudState, type ReadAloudVoice } from "@showsteward/protocol";
import { Banner, Button, Chip, Icon, PageColumns, PageHeader, SettingRow, sliderFill, Switch, useConfirm, useToaster, type IconName } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { ensureWords } from "../connections/connections-format.js";
import { usePermissionAsk } from "../connections/twitch-shared.js";
import { openHelp } from "../help/help-panel.js";
import { useLayouts } from "../overlays/overlay-frame.js";
import { GiveLayoutMenu, LayoutProblemDialog, useLayoutFix } from "../states/layout-overlay.js";
import { fixDoneWords, onAirLayout, onAirSource, putBackTarget, type LayoutProblem } from "../states/layout-overlay-format.js";
import {
  deleteBody,
  distinctUses,
  goneText,
  groupNote,
  hearWords,
  keepUsualLabel,
  madeText,
  MAKE_VOICE_ROUTE,
  nameProblem,
  noVoices,
  overlayCard,
  overlayChip,
  percentText,
  speedText,
  TRY_IT_SAMPLE,
  tryItNote,
  USE_KIND_LABELS,
  usualAfterDelete,
  usualId,
  usualName,
  readAloudUseRoute,
  VOICE_SAMPLE,
  voiceGroups,
} from "./read-aloud-format.js";
import { useReadAloud, useSayHere, useSayInObs } from "./read-aloud-step.js";
import { useDelayedSave } from "../shell/delayed-save.js";

const SAVE_DELAY_MS = 350;
const OVERLAY_SOURCE = "ShowSteward Overlay";
const isMac = (): boolean => /Mac/i.test(navigator.userAgent);

/** S-32 hands S-31 the voice just saved, for the "saved" banner and its New chip. */
let justSaved: { id: string; name: string } | null = null;
export function noteVoiceSaved(voice: { id: string; name: string }): void {
  justSaved = voice;
}

/** The rename box takes focus when it opens; the same function each time, so never again when the page is drawn again. */
const focusOnce = (el: HTMLInputElement | null): void => el?.focus();

function Sect({ heading, aside, children }: { heading: string; aside?: ReactNode; children: ReactNode }): ReactElement {
  const id = useId();
  return (
    <section className="sect sec" aria-labelledby={id}>
      {aside ? (
        <div className="sec-head">
          <h2 id={id}>{heading}</h2>
          {aside}
        </div>
      ) : (
        <h2 id={id}>{heading}</h2>
      )}
      {children}
    </section>
  );
}

/** One of X-18 and X-19's cards. */
function StateCard({
  icon,
  tone,
  title,
  children,
  actions,
  after,
}: {
  icon: IconName;
  tone: "bad" | "warn" | "plain";
  title: string;
  children: ReactNode;
  actions: ReactNode;
  after?: ReactNode;
}): ReactElement {
  return (
    <div className="card col ra-state" role="status">
      <Icon name={icon} size="xl" className={tone === "plain" ? "ra-ic-plain" : tone} />
      <h3>{title}</h3>
      {children}
      <div className="row">{actions}</div>
      {after}
    </div>
  );
}

export function ReadAloudScreen({ connection }: { connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const [confirm, confirmDialog] = useConfirm();
  const topic = useReadAloud();
  const obs = useTopic("obs.state");
  const sources = useTopic("obs.sources");
  // Blocked words are the channel's blocked terms on Twitch: reading them needs one more permission.
  const auth = useTopic("twitch.auth");
  const [needs, askDialog] = usePermissionAsk(auth);
  const termsMissing = auth?.broadcaster.status === "signed-in" && auth.broadcaster.missing.includes("blocked-terms");
  const [state, setState] = useState<ReadAloudState | null>(topic);
  useEffect(() => {
    if (topic) setState(topic);
  }, [topic]);
  const [saved] = useState(() => {
    const s = justSaved;
    justSaved = null;
    return s;
  });
  const sayHere = useSayHere();
  const obsTest = useSayInObs();
  // Decision 61: the layout's own source in the scene on air (X-19, X-20).
  const layouts = useLayouts(connection);
  const layoutFix = useLayoutFix(layouts.settle);
  const [x20Problem, setX20] = useState<LayoutProblem | null>(null);
  const [looking, setLooking] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameProblem, setRenameProblem] = useState<string | null>(null);
  const [volume, setVolume] = useState<number | null>(null);
  const [speed, setSpeed] = useState<number | null>(null);
  const [cutAt, setCutAt] = useState<string | null>(null);
  const [maxWaiting, setMaxWaiting] = useState<string | null>(null);
  const [sample, setSample] = useState(TRY_IT_SAMPLE);
  const [said, setSaid] = useState<string | null>(null);
  /** Settings just changed (a switch, the usual voice), shown at once while they save. */
  const [pending, setPending] = useState<ReadAloudSettingsPatch>({});
  const offline = connection !== "connected";

  const save = async (patch: ReadAloudSettingsPatch): Promise<boolean> => {
    setPending((was) => ({ ...was, ...patch }));
    try {
      setState(await bridge.request("readAloud.saveSettings", { settings: patch }));
      return true;
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not saved", text: failureText(err, "save") });
      return false;
    } finally {
      setPending((was) => {
        const next: Record<string, unknown> = { ...was };
        for (const key of Object.keys(patch)) if (next[key] === patch[key as keyof ReadAloudSettingsPatch]) delete next[key];
        return next;
      });
    }
  };
  const saver = useDelayedSave<string, { patch: ReadAloudSettingsPatch; after: () => void }>(
    SAVE_DELAY_MS,
    (key, { patch, after }) =>
      void save(patch).finally(() => {
        // Moved again meanwhile: the control keeps showing the newer value, which waits to be saved.
        if (!saver.waiting(key)) after();
      }),
  );
  const saveSoon = (key: string, patch: ReadAloudSettingsPatch, after: () => void): void => saver.later(key, { patch, after });

  // Try it: the Core's clean-up of the sample, a moment after typing stops.
  const settingsKey = state ? `${String(state.settings.leaveOutLinks)}${state.settings.cutAt}${String(state.settings.shortenRepeats)}` : "";
  const loaded = state !== null;
  useEffect(() => {
    if (!loaded) return;
    let live = true;
    const timer = setTimeout(() => {
      bridge.request("readAloud.cleanUp", { text: sample }).then(
        (r) => live && setSaid(r.said),
        () => live && setSaid(null),
      );
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // The Core's answer depends on the settings in the key, so a change asks again.
  }, [bridge, sample, settingsKey, loaded]);

  if (!state) {
    return (
      <section className="ra-page" aria-labelledby="ra-title">
        <Head />
        <div className="empty">
          {offline ? (
            <p>Read aloud's settings show here once ShowSteward's background service is running.</p>
          ) : (
            <>
              <span className="spinner" aria-hidden="true" />
              <p>Loading Read aloud…</p>
            </>
          )}
        </div>
      </section>
    );
  }

  const s = { ...state.settings, ...pending };
  const usual = pending.usualVoice ?? usualId(state);
  const own = state.voices.filter((v) => v.group === "own");
  const mac = isMac();

  // ---------- voices ----------
  const lookAgain = async (): Promise<void> => {
    setLooking(true);
    try {
      const next = await bridge.request("readAloud.lookAgain", {});
      setState(next);
      const found = next.voices.filter((v) => v.group === "system").length;
      toaster.show({ kind: "done", title: `Voices looked for again: ${found} on this ${mac ? "Mac" : "PC"}` });
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not looked for", text: failureText(err, "change") });
    } finally {
      setLooking(false);
    }
  };

  const finishRename = async (voice: ReadAloudVoice, name: string, keep: boolean): Promise<void> => {
    if (!keep || name.trim() === voice.name) {
      setRenaming(null);
      setRenameProblem(null);
      return;
    }
    const problem = nameProblem(
      name,
      own.filter((v) => v.id !== voice.id),
    );
    if (problem) {
      setRenameProblem(problem);
      return;
    }
    try {
      await bridge.request("readAloud.voiceRename", { voice: voice.id, name: name.trim() });
      setRenaming(null);
      setRenameProblem(null);
      toaster.show({ kind: "done", title: `Renamed to ${name.trim()}` });
    } catch (err) {
      setRenameProblem(failureText(err, "change"));
    }
  };

  const remove = async (voice: ReadAloudVoice): Promise<void> => {
    const uses = state.uses.filter((u) => u.voice === voice.id);
    const yes = await confirm({
      title: `Delete "${voice.name}"?`,
      body: deleteBody(uses, usualAfterDelete(state, voice.id)),
      confirmLabel: "Delete",
      cancelLabel: "Keep it",
      tone: "danger",
      icon: "trash",
    });
    if (!yes) return;
    try {
      await bridge.request("readAloud.voiceDelete", { voice: voice.id });
      toaster.show({ kind: "done", title: `${voice.name} deleted` });
    } catch (err) {
      toaster.show({ kind: "problem", title: `${voice.name} was not deleted`, text: failureText(err, "delete") });
    }
  };

  const voiceRow = (voice: ReadAloudVoice): ReactElement => {
    const testKey = `ra-voice-${voice.id}`;
    const isNew = saved?.id === voice.id;
    const row =
      renaming === voice.id ? (
        <div className="col ra-rename">
          <input
            className="input"
            aria-label={`New name for ${voice.name}`}
            defaultValue={voice.name}
            maxLength={READ_ALOUD_LIMITS.maxVoiceName}
            aria-invalid={renameProblem ? "true" : undefined}
            aria-describedby={renameProblem ? `${ids}-rename-problem` : undefined}
            ref={focusOnce}
            onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void finishRename(voice, event.currentTarget.value, true);
              } else if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                void finishRename(voice, voice.name, false);
              }
            }}
            onBlur={(event) => void finishRename(voice, event.currentTarget.value, true)}
          />
          {renameProblem && (
            <span className="small error" id={`${ids}-rename-problem`}>
              {renameProblem}
            </span>
          )}
        </div>
      ) : (
        <label htmlFor={`${ids}-v-${voice.id}`} className="ra-voice-name">
          <b>{voice.name}</b> <span className="s">{voice.group === "own" ? madeText(voice.madeAt, Date.now()) : voice.language}</span>
          {isNew && <Chip tone="accent">New</Chip>}
          {!voice.available && <span className="s"> · can't read now</span>}
        </label>
      );
    return (
      <div className="voice" key={voice.id}>
        <input
          id={`${ids}-v-${voice.id}`}
          className="radio"
          type="radio"
          name={`${ids}-usual`}
          value={voice.id}
          checked={usual === voice.id}
          disabled={!voice.available || offline}
          onChange={() => {
            void save({ usualVoice: voice.id });
          }}
        />
        {row}
        <Button
          label={sayHere.playing === testKey ? "Stop" : "Test"}
          icon={sayHere.playing === testKey ? "stop" : "play"}
          variant="ghost"
          size="sm"
          aria-label={sayHere.playing === testKey ? `Stop ${voice.name}` : `Test ${voice.name}`}
          busy={sayHere.busy === testKey}
          disabled={!voice.available}
          onClick={() => void sayHere.say(testKey, { text: VOICE_SAMPLE, voice: voice.id, speed: null, clean: false })}
        />
        {voice.group === "own" ? (
          <div className="row ra-own-actions">
            <Button
              label="Rename"
              icon="edit"
              variant="ghost"
              size="sm"
              aria-label={`Rename ${voice.name}`}
              onClick={() => {
                setRenameProblem(null);
                setRenaming(voice.id);
              }}
            />
            <Button label="Delete" icon="trash" variant="ghost" size="sm" aria-label={`Delete ${voice.name}`} onClick={() => void remove(voice)} />
          </div>
        ) : usual === voice.id ? (
          <Chip tone="accent" className="ra-usual-chip">
            Usual voice
          </Chip>
        ) : (
          <span />
        )}
      </div>
    );
  };

  const groups = voiceGroups(state);
  const ownGroup = groups.find((g) => g.group === "own");
  const makeWhy =
    own.length >= READ_ALOUD_LIMITS.maxOwnVoices
      ? `You have ${READ_ALOUD_LIMITS.maxOwnVoices} voices of your own, the most there can be. Delete one to make another.`
      : (ownGroup?.reason ?? undefined);
  const makeButton = (
    <Button
      label="Make your own voice"
      icon="mic"
      size="sm"
      disabled={offline || Boolean(makeWhy)}
      title={makeWhy}
      onClick={() => {
        location.hash = MAKE_VOICE_ROUTE;
      }}
    />
  );

  const voicesPanel = noVoices(state) ? (
    <StateCard
      icon="micoff"
      tone="warn"
      title="No voices to read with"
      actions={
        <>
          <Button label="Look again" icon="refresh" variant="primary" busy={looking || state.looking} onClick={() => void lookAgain()} />
          {/* X-10, the troubleshooting guide. */}
          <button type="button" className="btn ghost" onClick={openHelp}>
            Troubleshooting
          </button>
        </>
      }
    >
      <p className="muted">
        ShowSteward couldn't find a voice on this computer, and the ones that come with ShowSteward couldn't be started. Until there is one, Read aloud steps
        are skipped.
      </p>
      <p className="muted">Add a voice in your computer's speech settings, then look again.</p>
      {own.length === 0 && <div className="row">{makeButton}</div>}
    </StateCard>
  ) : (
    <div className="panel ra-voices" role="radiogroup" aria-label="Usual voice">
      {groups.map((g) => (
        <div key={g.group} className={g.group === "own" ? "ra-own" : undefined}>
          <div className="vgroup">
            <b>{g.label}</b>
            <span className="small muted">{groupNote(g.group, mac)}</span>
            {g.group === "own" && makeButton}
          </div>
          {g.reason && (
            <div className="voice-note small muted" role="note">
              <Icon name="alert" size="sm" /> {g.reason}
            </div>
          )}
          {g.voices.map(voiceRow)}
          {g.voices.length === 0 && !g.reason && (
            <div className="voice-note small dim">
              {g.group === "own" ? "None yet. Make one from your own recording." : g.group === "system" ? "None found on this computer." : "None yet."}
            </div>
          )}
          {g.group === "own" && (
            <div className="voice-note small dim">
              Your voices are stored locally on this PC, and we have no access to them. They aren't included when you export themes or settings.
            </div>
          )}
        </div>
      ))}
    </div>
  );

  const goneCards = state.gone.map((gone) => (
    <StateCard
      key={gone.id}
      icon="mic"
      tone="plain"
      title={`${gone.name} isn't on this computer any more`}
      actions={
        <>
          <Button
            label={keepUsualLabel(usualName(state), gone.uses.length)}
            asWritten
            variant="primary"
            onClick={() =>
              void bridge
                .request("readAloud.keepUsualFor", { voice: gone.id })
                .then(setState, (err: unknown) => toaster.show({ kind: "problem", title: "Not changed", text: failureText(err, "change") }))
            }
          />
          <Button
            label="Choose for each"
            variant="ghost"
            onClick={() =>
              void bridge
                .request("readAloud.dismiss", { card: "gone", voice: gone.id })
                .then(setState, (err: unknown) => toaster.show({ kind: "problem", title: "Not changed", text: failureText(err, "change") }))
            }
          />
        </>
      }
      after={<p className="small dim">{`If ${gone.name} comes back (for example after reinstalling it), the steps use it again by themselves.`}</p>}
    >
      <p className="muted">{goneText(gone.name, gone.uses, usualName(state))}</p>
    </StateCard>
  ));

  // ---------- where viewers hear it (X-19) ----------
  const card = overlayCard(state.overlay);
  const perLayout = layouts.state?.perLayout === true;
  const chip = overlayChip(state.overlay, perLayout);
  const source = perLayout ? onAirSource(layouts.state) : (sources?.overlay?.name ?? OVERLAY_SOURCE);
  const hear = hearWords(perLayout, source);
  const scene = obs?.status === "connected" ? obs.currentScene : null;
  const target = perLayout ? putBackTarget(layouts.state) : "obs";
  const onAir = layouts.state ? onAirLayout(layouts.state) : null;
  const putInScene = async (): Promise<void> => {
    // X-19's "Put it back" goes to X-20 for the layout on air, or to the OBS connection when OBS itself is the trouble.
    if (perLayout) {
      if (target === "obs") location.hash = "#obs";
      else setX20(target);
      return;
    }
    if (!scene) {
      location.hash = "#obs";
      return;
    }
    try {
      const words = ensureWords(await bridge.request("obs.ensureSources", { scenes: [{ sceneUuid: scene.uuid }] }), "Back in place");
      toaster.show(words.ok ? { kind: "done", title: words.title } : { kind: "problem", title: "Not put back", text: words.problem });
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not put back", text: failureText(err, "change") });
    }
  };
  const unmute = async (): Promise<void> => {
    const layout = onAir?.layout;
    if (perLayout && layout) {
      await layoutFix.run(
        "unmute",
        () => bridge.request("overlayLayouts.fix", { layout: layout.id, scene: null, fix: "unmute" }),
        () => fixDoneWords.unmuted(layout.name),
      );
      return;
    }
    try {
      await bridge.request("obs.setInputMuted", { inputName: sources?.overlay?.name ?? OVERLAY_SOURCE, muted: false });
      toaster.show({ kind: "done", title: "Unmuted in OBS" });
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not unmuted", text: failureText(err, "change") });
    }
  };
  const overlayCardView =
    card === "away" ? (
      <StateCard
        icon="layers"
        tone="bad"
        title="Viewers can't hear Read aloud"
        actions={
          <>
            <Button label="Put it back" variant="primary" onClick={() => void putInScene()} />
            <a className="btn ghost" href="#obs">
              OBS connection
            </a>
          </>
        }
      >
        <p className="muted">{hear.away}</p>
        <p className="muted">Readings are skipped while it's away, and Activity lists them.</p>
      </StateCard>
    ) : card === "muted" ? (
      <StateCard
        icon="volumeoff"
        tone="warn"
        title="The overlay is muted in OBS"
        actions={
          <>
            <Button label="Unmute it in OBS" variant="primary" busy={layoutFix.busy === "unmute"} onClick={() => void unmute()} />
            <Button
              label="Leave it muted"
              variant="ghost"
              onClick={() =>
                void bridge
                  .request("readAloud.dismiss", { card: "muted" })
                  .then(setState, (err: unknown) => toaster.show({ kind: "problem", title: "Not changed", text: failureText(err, "change") }))
              }
            />
          </>
        }
        after={<p className="small dim">"Leave it muted" stops this warning until you next go live.</p>}
      >
        <p className="muted">{hear.muted}</p>
      </StateCard>
    ) : (card === "not-in-scene" || card === "hidden") && state.overlay.onAir ? (
      <StateCard
        icon="obs"
        tone="warn"
        title={(card === "hidden" ? hear.hidden : hear.notInScene)(state.overlay.onAir.scene).title}
        actions={
          <>
            {card === "not-in-scene" && perLayout && onAir?.scene?.uuid && layouts.state && (
              <GiveLayoutMenu
                scene={{ name: onAir.scene.name, uuid: onAir.scene.uuid }}
                state={layouts.state}
                settle={layouts.settle}
                variant="primary"
                size="md"
                disabled={offline}
              />
            )}
            {card === "not-in-scene" && !perLayout && <Button label="Add it to this scene" variant="primary" onClick={() => void putInScene()} />}
            <Button
              label="Not for this scene"
              variant="ghost"
              onClick={() => {
                const scene = state.overlay.onAir?.scene;
                if (!scene) return;
                void bridge
                  .request("readAloud.dismiss", { card: "not-in-scene", scene })
                  .then(setState, (err: unknown) => toaster.show({ kind: "problem", title: "Not changed", text: failureText(err, "change") }));
              }}
            />
          </>
        }
      >
        <p className="muted">{(card === "hidden" ? hear.hidden : hear.notInScene)(state.overlay.onAir.scene).text}</p>
      </StateCard>
    ) : null;

  // ---------- numbers typed in ----------
  const numberSetting = (
    key: "cutAt" | "maxWaiting",
    shown: string | null,
    setShown: (v: string | null) => void,
    min: number,
    max: number,
    label: string,
  ): ReactElement => {
    const commit = (text: string): void => {
      const n = Number(text.trim());
      if (!Number.isInteger(n) || n < min || n > max) {
        toaster.show({ kind: "problem", title: "Not saved", text: `Give a whole number from ${min} to ${max}.` });
        setShown(null);
        return;
      }
      if (n !== s[key]) void save({ [key]: n }).finally(() => setShown(null));
      else setShown(null);
    };
    return (
      <input
        className="input num ra-num-box"
        type="text"
        inputMode="numeric"
        aria-label={label}
        value={shown ?? String(s[key])}
        disabled={offline}
        onChange={(event) => setShown(event.currentTarget.value)}
        onBlur={(event) => shown !== null && commit(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && shown !== null) commit(event.currentTarget.value);
          if (event.key === "Escape") setShown(null);
        }}
      />
    );
  };
  const toggle = (key: "duckMusic" | "leaveOutLinks" | "shortenRepeats", title: string, text?: string): ReactElement => (
    <SettingRow
      toggles
      title={title}
      text={text}
      control={(names) => <Switch {...names} on={s[key]} disabled={offline} onChange={(on) => void save({ [key]: on })} />}
    />
  );

  const volumeShown = volume ?? s.volume;
  const speedShown = speed ?? s.usualSpeed;
  const uses = distinctUses(state.uses);

  const main = (
    <PageColumns beside className="ra-main">
      {saved && (
        <Banner
          tone="good"
          title={`${saved.name} saved`}
          asWritten
          text="Back on Read aloud, with the new voice in Your voices. Steps keep the voices they have."
          className="ra-banner"
        />
      )}
      <Sect
        heading="Where viewers hear it"
        aside={
          <Chip tone={chip.tone} dot>
            {chip.text}
          </Chip>
        }
      >
        <p className="small muted" data-testid="ra-where-heard">
          {hear.lead}
        </p>
        {overlayCardView}
        {x20Problem && layouts.state && (
          <LayoutProblemDialog problem={x20Problem} state={layouts.state} settle={layouts.settle} disabled={offline} onClose={() => setX20(null)} />
        )}
        <SettingRow
          title="Read aloud volume"
          text="For every Read aloud step; each step can be quieter"
          control={(names) => (
            <>
              <input
                {...names}
                className="slider ra-slider"
                type="range"
                min={0}
                max={100}
                step={1}
                value={Math.round(volumeShown * 100)}
                style={sliderFill(volumeShown * 100, 0, 100)}
                aria-valuetext={percentText(volumeShown)}
                disabled={offline}
                onChange={(event) => {
                  const v = Number(event.currentTarget.value) / 100;
                  setVolume(v);
                  saveSoon("volume", { volume: v }, () => setVolume(null));
                }}
              />
              <span className="num small ra-num" aria-hidden="true">
                {percentText(volumeShown)}
              </span>
            </>
          )}
        />
        {toggle("duckMusic", "Lower the music while reading")}
      </Sect>
      <Sect heading="Voices">
        {goneCards}
        {voicesPanel}
        <div className="row">
          <span className="small muted grow">Every voice runs on this computer. Nothing is sent anywhere to be read.</span>
          <Button
            label="Look again"
            icon="refresh"
            variant="ghost"
            size="sm"
            busy={looking || state.looking}
            disabled={offline}
            onClick={() => void lookAgain()}
          />
        </div>
        <SettingRow
          title="Usual speed"
          text="New steps start with this voice and speed"
          control={(names) => (
            <>
              <input
                {...names}
                className="slider ra-slider"
                type="range"
                min={READ_ALOUD_LIMITS.minSpeed}
                max={READ_ALOUD_LIMITS.maxSpeed}
                step={0.05}
                value={speedShown}
                style={sliderFill(speedShown, READ_ALOUD_LIMITS.minSpeed, READ_ALOUD_LIMITS.maxSpeed)}
                aria-valuetext={speedText(speedShown)}
                disabled={offline}
                onChange={(event) => {
                  const v = Number(event.currentTarget.value);
                  setSpeed(v);
                  saveSoon("speed", { usualSpeed: v }, () => setSpeed(null));
                }}
              />
              <span className="num small ra-num" aria-hidden="true">
                {speedText(speedShown)}
              </span>
            </>
          )}
        />
      </Sect>
      <Sect heading="Before anything is read">
        <p className="small muted">The same for every step, so a link or a blocked word can't slip through one you forgot.</p>
        {toggle("leaveOutLinks", "Leave out links", "Web addresses are skipped, not spelled out")}
        <SettingRow
          title="Cut long messages at"
          text="At the last whole word before the limit"
          control={
            <>
              {numberSetting("cutAt", cutAt, setCutAt, READ_ALOUD_LIMITS.minCutAt, READ_ALOUD_LIMITS.maxCutAt, "Most characters to read")}
              <span className="small muted ra-unit">characters</span>
            </>
          }
        />
        {toggle(
          "shortenRepeats",
          "Shorten repeated emotes and letters",
          "The same emote more than 3 times in a row is read 3 times; a letter held for longer is read twice",
        )}
        <SettingRow
          title="Blocked words are never read"
          text="The words your chat filter blocks, and the family-friendly list when that is on. They are left out."
          control={
            <>
              {termsMissing && (
                <Button
                  label="Allow it on Twitch"
                  size="sm"
                  aria-label="Let ShowSteward see your blocked terms on Twitch"
                  onClick={() => void needs("blocked-terms")}
                />
              )}
              <Chip icon="lock">Always</Chip>
            </>
          }
        />
        <div className="card col ra-try">
          <div className="row">
            <h3 className="grow panel-title" id={`${ids}-try`}>
              Try it
            </h3>
            <Button
              label={sayHere.playing === "ra-try" ? "Stop" : "Listen"}
              icon={sayHere.playing === "ra-try" ? "stop" : "play"}
              variant="ghost"
              size="sm"
              aria-label={sayHere.playing === "ra-try" ? "Stop the sample" : "Listen to the cleaned-up sample"}
              busy={sayHere.busy === "ra-try"}
              disabled={offline}
              onClick={() => void sayHere.say("ra-try", { text: sample, voice: null, speed: null })}
            />
          </div>
          <input className="input" aria-label="Sample message" value={sample} maxLength={4000} onChange={(event) => setSample(event.currentTarget.value)} />
          <div className="readout" aria-live="polite">
            <span className="small muted">Read as:</span> {said === null ? "…" : said ? `"${said}"` : "Nothing: it would be skipped."}
          </div>
          <span className="small dim">{tryItNote(sample, s)}</span>
        </div>
      </Sect>
      <Sect heading="Taking turns">
        <SettingRow
          title="Waits for alerts"
          text="Reading starts when the alert in front of it has finished, and alerts wait for reading to finish"
          control={<Chip icon="lock">Always</Chip>}
        />
        <SettingRow
          title="Most waiting at once"
          text="Any more are skipped, and Activity lists them"
          control={numberSetting(
            "maxWaiting",
            maxWaiting,
            setMaxWaiting,
            READ_ALOUD_LIMITS.minMaxWaiting,
            READ_ALOUD_LIMITS.maxMaxWaiting,
            "Most readings waiting",
          )}
        />
        <p className="small dim">To stop what is being read: Skip in the dashboard's Alerts strip, a hotkey or a deck button.</p>
      </Sect>
    </PageColumns>
  );

  const aside = (
    <aside className="ed-side" aria-labelledby={`${ids}-used`}>
      <h2 className="sec-title" id={`${ids}-used`}>
        Used by
      </h2>
      {uses.length > 0 ? (
        <div className="panel">
          <div className="list">
            {uses.map((use) => (
              <a key={`${use.kind}:${use.ruleId}`} className="item hover ra-use" href={readAloudUseRoute(use)}>
                <Icon name={use.kind === "command" ? "command" : "zap"} />
                <span className={use.kind === "command" ? "grow mono" : "grow"}>{use.name}</span>
                <span className="small dim">{USE_KIND_LABELS[use.kind]}</span>
              </a>
            ))}
          </div>
        </div>
      ) : (
        <p className="small muted">Nothing reads aloud yet. Add a "Read aloud" step to a command, a rule or an alert.</p>
      )}
      <div className="row">
        <Button
          label="Test in OBS"
          icon="tv"
          busy={obsTest.busy}
          disabled={offline || noVoices(state)}
          onClick={() => void obsTest.say({ text: VOICE_SAMPLE, voice: null, speed: null, clean: false }, "Read on your overlay in OBS")}
        />
      </div>
      <p className="small dim">Test in OBS reads one sentence on your overlay with your usual voice, so you can check the level in OBS's mixer.</p>
    </aside>
  );

  return (
    <section className="ra-page" aria-labelledby="ra-title">
      <Head />
      <div className="ed page-beside">
        {main}
        {aside}
      </div>
      {confirmDialog}
      {askDialog}
    </section>
  );
}

function Head(): ReactElement {
  return (
    <PageHeader
      title="Read aloud"
      headingId="ra-title"
      lead={
        'Reads chosen messages out with a voice on your computer. Add a "Read aloud" step to a command, a rule or an alert to use it; nothing is read until you do.'
      }
    />
  );
}
