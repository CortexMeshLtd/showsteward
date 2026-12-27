/**
 * Add ShowSteward to your scenes (mock-ups W-06): tick the scenes, and one press adds the overlay (obs.ensureSources)
 * and the music (music.repairSource) to those that lack them. Scenes that already have the overlay (V1's layouts, or
 * an earlier visit) are listed apart with their layout, and get the music if they lack it (UX-054); nothing is taken
 * out here. The list follows OBS.
 *
 * After an import from Intermission V1 that left V1's places for later (W-27 "Do it later"), the step starts
 * with them, before its own scene list (SetupPlaces, decision record 59).
 *
 * Decision record 61: the overlay source is the first layout's own, "ShowSteward Overlay: Main", and that
 * layout starts with just alerts. A layout made later gets its own source. The Core gives the ticked scenes
 * the default layout's source; this page only names it.
 */
import { useCallback, useEffect, useMemo, useState, type ReactElement } from "react";
import type { AppContract, MethodResult } from "@showsteward/protocol";
import { Banner, Button, Icon, Stage, useToaster } from "@showsteward/ui";
import { useBridge, useTopic } from "../bridge.js";
import { ensureWords } from "../connections/connections-format.js";
import { errorWords } from "../connections/twitch-shared.js";
import { useMusicLive } from "../music/live.js";
import { useLayouts } from "../overlays/overlay-frame.js";
import { SetupPlaces } from "../settings-import/import-view.js";
import { sceneLayouts, sceneRows, scenesButton, scenesLead, wizardOverlay, type SceneRow } from "./obs-words.js";
import { useImportMade } from "./look-shared.js";
import { SetupFrame } from "./setup-frame.js";
import { SetupProblem } from "./setup-problem.js";
import type { SetupStepProps } from "./setup-step.js";

type Plan = MethodResult<AppContract, "obs.planSources">;

export function ObsScenesStep({ connection, back, next, skip, go }: SetupStepProps): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const obs = useTopic("obs.state");
  const check = useTopic("obs.sources");
  const routing = useMusicLive("music.routing", connection);
  const layoutsState = useLayouts(connection).state;
  const overlay = wizardOverlay(layoutsState);
  const layouts = useMemo(() => sceneLayouts(layoutsState), [layoutsState]);
  const made = useImportMade(connection);
  const fromV1 = useMemo(() => new Set(made?.scenes ?? []), [made]);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [chosen, setChosen] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const away = connection !== null && connection !== "connected";
  const connected = obs?.status === "connected" && !away;

  const load = useCallback(async () => setPlan(await bridge.request("obs.planSources", {}).catch(() => null)), [bridge]);
  // Read again when OBS's scenes change, and when the check of the overlay finds something new.
  const scenesKey = JSON.stringify(obs?.scenes);
  useEffect(() => {
    if (connected) void load();
  }, [connected, scenesKey, check?.checkedAt, load]);

  const currentUuid = obs?.currentScene?.uuid ?? null;
  const rows = useMemo(
    () => sceneRows(plan?.scenes ?? [], currentUuid, routing.value, chosen, { layouts, fromV1 }),
    [plan, currentUuid, routing.value, chosen, layouts, fromV1],
  );
  const adding = rows.filter((r) => r.ticked);
  // Scenes with the overlay but not the music get the music with the rest.
  const musicOnly = rows.filter((r) => r.overlay && !r.music);
  const button = scenesButton(rows);
  const tickable = rows.filter((r) => !r.overlay);
  // The scenes the music goes into: the ticked ones without it, and those with the overlay but not the music.
  const musicCount = adding.filter((r) => !r.music).length + musicOnly.length;
  const have = rows.filter((r) => r.overlay);

  const add = async (): Promise<void> => {
    setBusy(true);
    try {
      const overlay = adding.map(({ sceneUuid }) => ({ sceneUuid }));
      const result = overlay.length > 0 ? await bridge.request("obs.ensureSources", { scenes: overlay }) : null;
      const words = result ? ensureWords(result, "") : { ok: true as const, problem: null };
      if (result && !words.ok && (result.source === null || result.source.outcome === "failed" || result.source.outcome === "not-created")) {
        setProblem(words.problem);
        return;
      }
      const silent = [...adding.filter((r) => !r.music), ...musicOnly].map((r) => r.sceneName);
      const music = silent.length > 0 ? await bridge.request("music.repairSource", { scenes: silent }) : null;
      // The next page looks at OBS itself, shows what did not go in and has the way to put it right.
      const why = !words.ok ? words.problem : music && !music.ok ? music.message : null;
      if (why) toaster.show({ kind: "problem", title: "Not everything was added", text: why });
      next();
    } catch (err) {
      setProblem(errorWords(err));
    } finally {
      setBusy(false);
    }
  };

  if (problem !== null)
    return (
      <SetupProblem
        step="obs"
        title="Setup · Connect OBS"
        heading="We could not add the sources to OBS"
        text={problem}
        details={[`OBS ${obs?.version?.obs ?? "(not connected)"}`, `${adding.length + musicOnly.length} of ${rows.length} scenes to add to`, problem]}
        onRetry={() => {
          setProblem(null);
          void load();
        }}
        onSkip={() => void skip()}
        onBack={() => setProblem(null)}
      />
    );

  const ready = connected && plan?.ok === true && rows.length > 0;
  const nothingToAdd = button.add === 0 && button.musicOnly === 0;
  const allHere = nothingToAdd && have.length > 0;

  return (
    <SetupFrame
      step="obs"
      heading="Add ShowSteward to your scenes"
      lead={scenesLead(rows)}
      onBack={back}
      onSkip={() => void skip()}
      primary={
        <Button
          label={button.label}
          asWritten
          variant="primary"
          busy={busy}
          disabled={!ready || (nothingToAdd && !allHere)}
          onClick={() => (allHere ? next() : void add())}
        />
      }
    >
      {!away && <SetupPlaces connection={connection} />}
      <div className="grid g2 so-two">
        <div className="col">
          <h4 aria-level={2}>Your scenes</h4>
          <div aria-live="polite">
            {away ? (
              <Banner tone="info" title="Waiting for the background service…" />
            ) : !obs || (connected && !plan) ? (
              <p className="row muted">
                <span className="spin" aria-hidden="true" /> Reading your scenes…
              </p>
            ) : !connected ? (
              <Banner
                tone="warn"
                title="OBS is not connected"
                text="Your scenes show here as soon as OBS is open and connected."
                actions={<Button label="Back to Connect OBS" size="sm" onClick={() => go("obs")} />}
              />
            ) : !plan!.ok ? (
              <Banner
                tone="warn"
                title="ShowSteward could not read your scenes"
                text={plan!.error ?? undefined}
                asWritten
                actions={<Button label="Try again" size="sm" onClick={() => void load()} />}
              />
            ) : rows.length === 0 ? (
              <Banner
                tone="info"
                title="OBS has no scenes yet"
                text="In OBS, press the + under the Scenes list and give your first scene a name. It shows here straight away."
              />
            ) : (
              <>
                {tickable.length > 0 && (
                  <div className="card so-scenes" role="group" aria-label="Your scenes">
                    {tickable.map((row) => (
                      <label className="setting" key={row.sceneUuid}>
                        <input
                          type="checkbox"
                          className="box"
                          checked={row.ticked}
                          disabled={busy}
                          onChange={(e) => setChosen(new Map(chosen).set(row.sceneUuid, e.target.checked))}
                        />
                        <span className="grow">
                          <b>{row.sceneName}</b>
                          {row.note && <span>{row.note}</span>}
                        </span>
                        {row.current && <span className="chip">Current scene</span>}
                      </label>
                    ))}
                  </div>
                )}
                {have.length > 0 && <HaveOverlay rows={have} />}
              </>
            )}
          </div>
          <p className="small dim">
            You can add or remove scenes later in Studio → Connections → OBS, and give a scene a layout of its own in Studio → Look → Overlay layouts.
          </p>
        </div>
        <div className="col">
          <h4 aria-level={2}>What will be added</h4>
          {/* With the overlay already in some scenes (UX-054), only what the button adds is named, with how many scenes. */}
          {have.length === 0 && (
            <Stage label="The overlay covers the whole picture and is see-through: your game and camera show behind it.">
              <div className="ph so-game">Your game and camera</div>
              <div className="ph sel so-cover">
                <span>{overlay.source} · covers the whole picture, see-through</span>
              </div>
            </Stage>
          )}
          {(have.length === 0 || adding.length > 0) && (
            <div className="item so-item">
              <Icon name="layers" />
              <div className="grow">
                <div className="t">{have.length === 0 ? overlay.source : `${overlay.source}, in ${sceneCount(adding.length)}`}</div>
                <div className="s">
                  {have.length === 0
                    ? `Your first overlay layout, ${overlay.layout}. It starts with just your alerts; add chat, now playing and other widgets whenever you like. Placed on top, the size of your canvas. A layout you make later gets a source of its own, and ShowSteward puts it in the scenes you choose for it.`
                    : `Your ${overlay.layout} layout, placed on top, the size of your canvas.`}
                </div>
              </div>
            </div>
          )}
          {(have.length === 0 || musicCount > 0) && (
            <div className="item so-item">
              <Icon name="music" />
              <div className="grow">
                <div className="t">{have.length === 0 ? "ShowSteward Music" : `ShowSteward Music, in ${sceneCount(musicCount)}`}</div>
                <div className="s">Sound only. It gets its own volume slider in the OBS audio mixer.</div>
              </div>
            </div>
          )}
          {have.length > 0 && adding.length === 0 && musicCount === 0 && <p className="muted">Nothing: every scene with your overlay has the music too.</p>}
          <Banner
            tone="info"
            title="Nothing else in OBS is changed"
            text={
              have.length === 0
                ? "Your other sources, settings and layouts are left exactly as they are. Both sources can be removed at any time."
                : "Your other sources, settings and layouts are left exactly as they are."
            }
          />
        </div>
      </div>
    </SetupFrame>
  );
}

const sceneCount = (n: number): string => `${n} ${n === 1 ? "scene" : "scenes"}`;

/** How many of the scenes that already have the overlay are listed before the rest fold into one line. */
const HAVE_SHOWN = 4;

/** W-06's "Already have your overlay" (UX-054): each with its layout and whether it has the music; the rest on one line. */
function HaveOverlay({ rows }: { rows: readonly SceneRow[] }): ReactElement {
  const [all, setAll] = useState(false);
  const shown = all || rows.length <= HAVE_SHOWN + 1 ? rows : rows.slice(0, HAVE_SHOWN);
  const rest = rows.slice(shown.length);
  return (
    <>
      <h4 aria-level={2} className="so-have-head">
        {rows.every((r) => r.fromV1) ? "Already have your overlay, from V1" : "Already have your overlay"}
      </h4>
      <div className="card so-scenes so-have" role="group" aria-label="Already have your overlay">
        {shown.map((row) => (
          <div className="setting" key={row.sceneUuid}>
            <Icon name="check" size="sm" className="so-have-tick" />
            <span className="grow">
              <b>{row.sceneName}</b>
              {row.note && <span>{row.note}</span>}
            </span>
            {row.current && <span className="chip">Current scene</span>}
          </div>
        ))}
        {rest.length > 0 && (
          <div className="setting so-have-more">
            <span className="grow small">
              and {rest.length} more: {rest.map((r) => r.sceneName).join(", ")}
            </span>
            <Button label="Show them" size="sm" variant="ghost" onClick={() => setAll(true)} />
          </div>
        )}
      </div>
    </>
  );
}
