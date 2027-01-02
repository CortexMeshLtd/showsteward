/**
 * The deck itself (K-02 on phones, K-03 on tablets, K-04's music page): the top strip, the page
 * being shown, the tabs, and K-03's chat and events strip. Presses go to the PC by page and place
 * (`POST /deck/press`); the keys light from the state feed. K-06's panic key is pinned above the
 * tabs, outside the pages, with its result at the top of each. When the PC can't be reached, or the
 * device was removed, K-05 takes the whole screen: the deck never shows buttons that will not work.
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactElement, type ReactNode } from "react";
import { Icon, ICON_NAMES, type IconName } from "@showsteward/ui";
import {
  deckButtonLook,
  mixerActionParts,
  mixerHeard,
  mixerSound,
  remoteAction,
  type DeckBuiltInAction,
  type DeckButton,
  type DeckForm,
  type DeckPage,
  type DeckPanic,
  type DeckPress,
  type DeckRecent,
  type RemoteChoices,
  type RemoteScope,
  type RemoteState,
} from "@showsteward/protocol";
import { api, storedName } from "./deck-api.js";
import { LOST_GRACE_MS, useDeckLink, type PressOutcome } from "./deck-connection.js";
import {
  buttonPress,
  confirmWording,
  formatClock,
  formatCountdown,
  giveawayButtonLook,
  formatElapsed,
  isHoldButton,
  isSliderButton,
  keepPage,
  pressedWords,
  sceneIcon,
  shortNote,
  showModNote,
  swipePage,
  trimEmpties,
  viewersWord,
  type ConfirmWording,
} from "./deck-format.js";
import { useNow } from "./deck-hooks.js";
import { ConfirmSheet, DeckSlider, Key, type KeyPhase } from "./deck-keys.js";
import { Connecting, Disconnected, Removed } from "./deck-messages.js";
import { MusicPage } from "./deck-music.js";
import { panicCard, panicKeyLook } from "./deck-panic.js";
import { PanicBanner, PanicCard, PanicKey, usePanic } from "./deck-panic-view.js";
import { createHold, createLatest } from "./deck-senders.js";
import { SideStrip } from "./deck-side.js";

const asIcon = (name: string): IconName => ((ICON_NAMES as readonly string[]).includes(name) ? (name as IconName) : "zap");

const DONE_MS = 1200;
const WARN_MS = 10_000;

export interface DeckScreenProps {
  deckKey: string;
  form: DeckForm;
  side: boolean;
  /** K-05's "How pairing works": the code entry. */
  onPairAgain: () => void;
}

interface Ask {
  feedbackKey: string;
  label: string;
  pageId: string;
  body: Omit<DeckPress, "form">;
  wording: ConfirmWording;
}

export function DeckScreen({ deckKey, form, side, onPairAgain }: DeckScreenProps): ReactElement {
  const link = useDeckLink(deckKey);
  const now = useNow(1000);
  const [savedName] = useState(storedName);

  if (link.status === "removed") return <Removed form={form} name={link.info?.device ?? savedName} onHowPairing={onPairAgain} />;
  if (link.lostSince !== null && now - link.lostSince >= LOST_GRACE_MS) return <Disconnected form={form} onRetry={link.retry} retrying={link.retrying} />;
  if (!link.info) return <Connecting />;
  return (
    <Deck
      deckKey={deckKey}
      form={form}
      side={side}
      now={now}
      device={link.info.device}
      pages={link.info.layouts[form].pages}
      columns={link.info.layouts[form].columns}
      state={link.feed?.state ?? null}
      receivedAt={link.feed?.receivedAt ?? now}
      live={link.status === "live"}
      scopes={link.scopes}
      recentTick={link.recentTick}
      press={link.press}
      panicKey={link.info.panicKey}
      sendPanic={link.panic}
    />
  );
}

interface DeckProps {
  deckKey: string;
  form: DeckForm;
  side: boolean;
  now: number;
  device: string;
  pages: DeckPage[];
  columns: number;
  state: RemoteState | null;
  receivedAt: number;
  live: boolean;
  scopes: readonly RemoteScope[] | null;
  recentTick: number;
  press: (form: DeckForm, press: Omit<DeckPress, "form">) => Promise<PressOutcome>;
  /** S-21's switch: this device has the panic key. */
  panicKey: boolean;
  sendPanic: (what: DeckPanic) => Promise<PressOutcome>;
}

function Deck(props: DeckProps): ReactElement {
  const { deckKey, form, side, now, device, pages, columns, state, receivedAt, live, scopes, recentTick, press, panicKey, sendPanic } = props;
  // The PC's clock, from this device's: state.at is the PC's time when the state left it.
  const pcNow = state ? now + (state.at - receivedAt) : now;
  const [pageId, setPageId] = useState<string | null>(null);
  const index = keepPage(pages, pageId);
  const page = pages[index]!;
  const [feedback, setFeedback] = useState<Record<string, KeyPhase>>({});
  const [failure, setFailure] = useState<{ pageId: string; label: string; reason: string } | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [said, setSaid] = useState("");
  const [recent, setRecent] = useState<DeckRecent | null>(null);
  const [playlists, setPlaylists] = useState<RemoteChoices["playlists"] | null>(null);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  /** Keys whose press has no answer yet: another tap would only send it twice. */
  const unanswered = useRef(new Set<string>());
  /** One sender for each slider, and the hold of each key held now. */
  const levels = useRef(new Map<string, (send: () => Promise<unknown>) => void>());
  const holds = useRef(new Map<string, (down: boolean) => void>());
  const body = useRef<HTMLDivElement>(null);
  const swipe = useRef<{ x: number; y: number; id: number } | null>(null);

  useEffect(() => {
    const all = timers.current;
    return () => all.forEach((t) => clearTimeout(t));
  }, []);

  // K-03's strip: read again whenever the feed says chat or events changed.
  useEffect(() => {
    if (!side) return;
    let live_ = true;
    api<DeckRecent>("/recent", { key: deckKey }).then(
      (r) => live_ && setRecent(r),
      () => undefined,
    );
    return () => {
      live_ = false;
    };
  }, [side, recentTick, deckKey]);

  // The music page's playlists: read each time it is opened.
  useEffect(() => {
    if (page.kind !== "music") return;
    let live_ = true;
    api<RemoteChoices>("/choices", { key: deckKey }).then(
      (c) => live_ && setPlaylists(c.playlists),
      () => undefined,
    );
    return () => {
      live_ = false;
    };
  }, [page.kind, page.id, deckKey]);

  useEffect(() => {
    body.current?.scrollTo?.({ top: 0 });
  }, [page.id]);

  // The panic button (K-06): its result is for every device, the key only for one that may use it.
  const panicState = state?.panic ?? null;
  const panic = usePanic(panicState, sendPanic, setSaid);
  const mayPanic = panicKey && (scopes === null || scopes.includes("moderate"));
  const card = panicCard(panicState, live, formatClock);
  // Wherever the page was scrolled to, the result, or why there is none, comes into sight.
  const panicOn = card !== null;
  useEffect(() => {
    if (panicOn || panic.problem) body.current?.scrollTo?.({ top: 0 });
  }, [panicOn, panic.problem]);

  const setPhase = useCallback((key: string, phase: KeyPhase | null, clearAfter?: number) => {
    const old = timers.current.get(key);
    if (old) clearTimeout(old);
    timers.current.delete(key);
    setFeedback((f) => {
      const next = { ...f };
      if (phase) next[key] = phase;
      else delete next[key];
      return next;
    });
    if (phase && clearAfter)
      timers.current.set(
        key,
        setTimeout(() => {
          timers.current.delete(key);
          setFeedback((f) => {
            const next = { ...f };
            delete next[key];
            return next;
          });
          if (phase.phase === "warn") setFailure((x) => (x && x.label && key.startsWith(`${x.pageId}:`) ? null : x));
        }, clearAfter),
      );
  }, []);

  async function run(
    feedbackKey: string,
    label: string,
    pageId_: string,
    pressBody: Omit<DeckPress, "form">,
    opts: { quiet?: boolean; wording?: ConfirmWording } = {},
  ): Promise<boolean> {
    const words = pressedWords(pressBody);
    if (!opts.quiet) {
      if (unanswered.current.has(feedbackKey)) return false;
      unanswered.current.add(feedbackKey);
      setFailure(null);
      setPhase(feedbackKey, { phase: "pressed", ...(words ? { note: words.pressing } : {}) });
    }
    const out = await press(form, pressBody);
    if (!opts.quiet) unanswered.current.delete(feedbackKey);
    if (out.kind === "done") {
      if (!opts.quiet) setPhase(feedbackKey, { phase: "done", ...(words ? { note: words.done } : {}) }, DONE_MS);
      if (!opts.quiet) setSaid(out.done);
      return true;
    }
    if (out.kind === "confirm") {
      setPhase(feedbackKey, null);
      setAsk({ feedbackKey, label, pageId: pageId_, body: pressBody, wording: opts.wording ?? { title: `Run "${label}" now?`, body: null, run: "Run" } });
      return false;
    }
    setPhase(feedbackKey, { phase: "warn", note: out.note ?? shortNote(out.reason) }, WARN_MS);
    setFailure({ pageId: pageId_, label, reason: out.reason });
    setSaid(`${label} did not work. ${out.reason}`);
    return false;
  }

  /** A slider's level: one request at a time, ending on the newest. */
  function sendLevel(feedbackKey: string, label: string, pageId_: string, pressBody: Omit<DeckPress, "form">): void {
    const sender = levels.current.get(feedbackKey) ?? createLatest<() => Promise<unknown>>((send) => send());
    levels.current.set(feedbackKey, sender);
    sender(() => run(feedbackKey, label, pageId_, pressBody, { quiet: true }));
  }

  /** A held key: let go with what it was pressed with, whatever the deck shows by then. */
  function sendHold(feedbackKey: string, label: string, pageId_: string, pressBody: Omit<DeckPress, "form">, down: boolean): void {
    // Another button may be in this place by the next press, so a hold belongs to what is sent as well.
    const id = `${feedbackKey} ${JSON.stringify(pressBody)}`;
    const hold = holds.current.get(id) ?? createHold((now_) => run(feedbackKey, label, pageId_, { ...pressBody, down: now_ }, { quiet: true }));
    holds.current.set(id, hold);
    hold(down);
  }

  function pressButton(p: DeckPage, slot: number, button: DeckButton): void {
    const key = `${p.id}:${slot}`;
    const wording = confirmWording(button, state, pcNow);
    const pressBody = buttonPress(p.id, slot, button, state);
    if (button.askFirst) {
      setAsk({ feedbackKey: key, label: button.label, pageId: p.id, body: pressBody, wording });
      return;
    }
    void run(key, button.label, p.id, pressBody, { wording });
  }

  function control(p: DeckPage, ctl: DeckBuiltInAction, label: string, extra: { target?: string; value?: number; down?: boolean; on?: boolean } = {}): void {
    const key = `${p.id}:${ctl}${extra.target ? `:${extra.target}` : ""}`;
    const { down, ...rest } = extra;
    const pressBody = { page: p.id, control: ctl, ...rest };
    if (down !== undefined) sendHold(key, label, p.id, pressBody, down);
    else if (extra.value !== undefined) sendLevel(key, label, p.id, pressBody);
    else void run(key, label, p.id, pressBody);
  }

  const canRun = (button: DeckButton): boolean => {
    const info = remoteAction(button.action);
    return !!info && (scopes === null || scopes.includes(info.scope));
  };

  // Swiping left or right changes page (not while dragging a slider or holding a key).
  const onPointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    if (e.pointerType === "mouse" || (e.target as Element).closest(".tslider, .hold, [data-hold]")) return;
    swipe.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
  };
  const onPointerUp = (e: PointerEvent<HTMLDivElement>): void => {
    const start = swipe.current;
    swipe.current = null;
    if (!start || start.id !== e.pointerId) return;
    const next = swipePage(index, pages.length, e.clientX - start.x, e.clientY - start.y);
    if (next !== index) setPageId(pages[next]!.id);
  };

  const music = state?.music ?? null;
  const obs = state?.obs ?? null;
  const gridStyle = { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` } as CSSProperties;

  /** What a slider button sets: the music's Stream or Listen, or one of the mixer's sounds (decision 81). */
  const sliderOf = (button: DeckButton): { icon: IconName; value: number; muted?: boolean } => {
    const mixer = mixerActionParts(button.action);
    if (mixer) {
      const sound = state ? mixerSound(state, button.input.target) : undefined;
      const heard = sound ? mixerHeard(sound, mixer.ears) : { volume: 0, muted: false };
      return { icon: asIcon(mixer.ears ? "headphones" : (sound?.icon ?? button.icon)), value: heard.volume, muted: state?.mixer?.on === true && heard.muted };
    }
    return button.action === "music.listen-volume"
      ? { icon: "headphones", value: music?.listenVolume ?? 0 }
      : { icon: "volume", value: music?.streamVolume ?? 0 };
  };

  function grid(p: DeckPage): ReactNode {
    const buttons = trimEmpties(p.buttons);
    if (buttons.length === 0) return null;
    return (
      <div className="deck-grid" style={gridStyle}>
        {buttons.map((button, slot) => {
          if (!button || !canRun(button)) return <div className="key-gap" aria-hidden="true" key={slot} />;
          if (isSliderButton(button))
            return (
              <div className="key-wide" key={slot}>
                <DeckSlider
                  id={`${p.id}:${slot}`}
                  {...sliderOf(button)}
                  label={button.label}
                  onLevel={(value) => sendLevel(`${p.id}:${slot}`, button.label, p.id, { ...buttonPress(p.id, slot, button, state), value })}
                />
              </div>
            );
          const look = giveawayButtonLook(button, state?.giveaway ?? null, pcNow) ?? deckButtonLook(button, state, pcNow);
          const kind = remoteAction(button.action)?.kind;
          // K-06: while panic holds what arrives, Pause alerts says so.
          const heldByPanic = button.action === "alerts.pause" && button.showState && panicState !== null && panicState.held !== null;
          return (
            <Key
              key={`${slot}:${button.action}`}
              id={`${p.id}:${slot}`}
              icon={asIcon(look.says?.icon ?? button.icon)}
              label={look.says?.label ?? button.label}
              note={look.note ?? (heldByPanic ? "Held" : null)}
              lit={look.lit}
              alarm={look.says?.warn}
              toggle={kind === "toggle"}
              colour={button.colour}
              feedback={feedback[`${p.id}:${slot}`]}
              onPress={() => pressButton(p, slot, button)}
              {...(isHoldButton(button)
                ? { onHold: (down: boolean) => sendHold(`${p.id}:${slot}`, button.label, p.id, buttonPress(p.id, slot, button, state), down) }
                : {})}
            />
          );
        })}
      </div>
    );
  }

  function sceneKeys(p: DeckPage, o: NonNullable<RemoteState["obs"]>): ReactNode {
    const mic = o.mics[0];
    return (
      <div className="deck-grid" style={gridStyle}>
        {o.scenes.map((name) => {
          const lit = o.scene === name;
          return (
            <Key
              key={name}
              id={`${p.id}:scene:${name}`}
              icon={sceneIcon(name)}
              label={name}
              note={lit ? "Live now" : null}
              lit={lit}
              toggle
              feedback={feedback[`${p.id}:obs.scene:${name}`]}
              onPress={() => control(p, "obs.scene", name, { target: name })}
            />
          );
        })}
        {mic && (
          <Key
            id={`${p.id}:mic`}
            icon={mic.muted ? "micoff" : "mic"}
            label="Mute mic"
            note={mic.muted ? "Muted" : null}
            lit={mic.muted}
            toggle
            feedback={feedback[`${p.id}:obs.mic:${mic.name}`]}
            onPress={() => control(p, "obs.mic", "Mute mic", { target: mic.name, on: !mic.muted })}
          />
        )}
      </div>
    );
  }

  const banner =
    failure && failure.pageId === page.id ? (
      <div className="banner warn dk-banner" data-failure>
        <Icon name="alert" />
        <div className="grow">
          <b>{failure.label} did not work</b>
          <span>{failure.reason}</span>
        </div>
      </div>
    ) : null;

  function pageBody(p: DeckPage): ReactNode {
    if (p.kind === "music")
      return (
        <>
          {music && (
            <MusicPage
              music={music}
              mixer={state!.mixer}
              stateAt={state!.at}
              pcNow={pcNow}
              playlists={playlists}
              onControl={(ctl, extra) => control(p, ctl, controlLabel(ctl, extra?.target, state), extra)}
            />
          )}
          {banner}
        </>
      );
    if (p.kind === "scenes")
      return (
        <div data-page-kind="scenes">
          {obs ? (
            <>
              <p className="small dim dk-hint">Your OBS scenes. Tap one to switch. The list follows OBS, so new scenes appear by themselves.</p>
              {obs.scenes.length > 0 ? sceneKeys(p, obs) : <p className="small dim dk-hint">OBS has no scenes yet.</p>}
              {banner}
              <p className="small dim dk-hint dk-hint-after">Scenes switch with the transition you have set in OBS.</p>
            </>
          ) : (
            <ObsMissing />
          )}
        </div>
      );
    return (
      <div data-page-kind="buttons">
        {p.tiles && (
          <div className="dk-tiles">
            <div className="tile">
              <span>Next ad in</span>
              <b className="num" data-tile="next-ad">
                {nextAdText(state, pcNow)}
              </b>
            </div>
            <div className="tile">
              <span>Now playing</span>
              <b className="truncate dk-tile-track" data-tile="now-playing">
                {music?.title ?? "Nothing"}
              </b>
            </div>
          </div>
        )}
        {p.scenes && (
          <>
            <div className="row small muted dk-head">
              <Icon name="obs" size="sm" /> OBS scenes
            </div>
            {obs ? (
              obs.scenes.length > 0 || obs.mics.length > 0 ? (
                <div className="dk-scene-row">{sceneKeys(p, obs)}</div>
              ) : (
                <p className="small dim dk-hint">OBS has no scenes yet.</p>
              )
            ) : (
              <p className="small dim dk-hint">OBS is not connected, so its scenes are not shown. Open OBS on your PC.</p>
            )}
            <div className="row small muted dk-head">
              <Icon name="grid" size="sm" /> Actions
            </div>
          </>
        )}
        {grid(p)}
        {banner}
        {p.sliders && music && (
          <div className="grid g2 dk-sliders">
            <DeckSlider
              id={`${p.id}:music.stream-volume`}
              icon="volume"
              label="Stream"
              value={music.streamVolume}
              onLevel={(value) => control(p, "music.stream-volume", "Stream", { value })}
            />
            <DeckSlider
              id={`${p.id}:music.listen-volume`}
              icon="headphones"
              label="Listen"
              value={music.listenVolume}
              onLevel={(value) => control(p, "music.listen-volume", "Listen", { value })}
            />
          </div>
        )}
        {showModNote(p) && <p className="small dim dk-hint">Bans, timeouts and deleting messages stay on the PC, where you can see who you are acting on.</p>}
      </div>
    );
  }

  const stream = state?.stream ?? null;
  return (
    <div className={`dk-app ${form}`} data-form={form}>
      <header className="dk-top">
        {stream?.live === true ? (
          <span className="chip accent" data-live>
            <span className="dot live" /> LIVE{stream.startedAt !== null && <span className="num">{formatElapsed(pcNow - stream.startedAt)}</span>}
          </span>
        ) : stream?.live === false ? (
          <span className="chip" data-live="off">
            Offline
          </span>
        ) : stream ? (
          <span className="chip" data-live="unknown">
            Twitch not connected
          </span>
        ) : null}
        {stream?.viewers != null && (
          <span className="muted dk-viewers">
            <Icon name="users" size="sm" /> <b className="num">{stream.viewers.toLocaleString("en-GB")}</b> {viewersWord(stream.viewers)}
          </span>
        )}
        {form === "tablet" && stream?.nextAdAt && stream.nextAdAt > pcNow && (
          <span className="muted">
            Next ad in <b className="num">{formatCountdown(stream.nextAdAt - pcNow)}</b>
          </span>
        )}
        {form === "tablet" && music?.title && (
          <span className="muted truncate dk-top-track">
            <Icon name="music" size="sm" /> {music.title}
            {music.artist ? ` · ${music.artist}` : ""}
          </span>
        )}
        <span className="spacer" />
        {form === "tablet" && <span className="small muted dk-device">{device}</span>}
        <span
          className={`dot ${live ? "good" : "warn"}`}
          role="img"
          data-link={live ? "live" : "connecting"}
          aria-label={live ? "Connected to ShowSteward" : "Reconnecting to ShowSteward"}
          title={live ? "Connected to ShowSteward" : "Reconnecting to ShowSteward"}
        />
      </header>
      <div className="dk-split">
        <div className="tab-main">
          <main
            className="dk-body"
            ref={body}
            data-page={page.id}
            onPointerDown={onPointerDown}
            onPointerUp={onPointerUp}
            onPointerCancel={() => (swipe.current = null)}
          >
            <h1 className="sr-only">{page.name}</h1>
            {card && <PanicCard card={card} dropSent={panic.dropSent} {...(mayPanic ? { onDrop: panic.drop } : {})} />}
            {panic.problem && <PanicBanner title={panic.problem.title} text={panic.problem.reason} />}
            {pageBody(page)}
          </main>
          {mayPanic && <PanicKey look={panicKeyLook(panicState, live, panic.sent)} onPress={panic.press} onUndo={panic.undo} />}
          {pages.length > 1 && (
            <nav className="dk-tabs" aria-label="Deck pages">
              {pages.map((p, i) => (
                <button
                  key={p.id}
                  type="button"
                  className={i === index ? "on" : undefined}
                  aria-current={i === index ? "page" : undefined}
                  data-page-tab={p.id}
                  onClick={() => setPageId(p.id)}
                >
                  <Icon name={asIcon(p.icon)} />
                  {p.name}
                </button>
              ))}
            </nav>
          )}
        </div>
        {side && <SideStrip recent={recent} />}
      </div>
      {ask && (
        <ConfirmSheet
          form={form}
          title={ask.wording.title}
          body={ask.wording.body}
          run={ask.wording.run}
          onDone={(yes) => {
            const a = ask;
            setAsk(null);
            if (yes) void run(a.feedbackKey, a.label, a.pageId, { ...a.body, confirmed: true });
          }}
        />
      )}
      <div className="sr-only" aria-live="polite" data-said>
        {said}
      </div>
    </div>
  );
}

const MUSIC_LABELS: Readonly<Record<DeckBuiltInAction, string>> = {
  "obs.scene": "Scene",
  "obs.mic": "Mute mic",
  "music.play-pause": "Play or pause",
  "music.next": "Next track",
  "music.previous": "Previous track",
  "music.stream-volume": "Stream",
  "music.listen-volume": "Listen",
  "music.lower": "Hold to lower music",
  "music.playlist": "Playlist",
  "mixer.volume": "Volume",
  "mixer.mute": "Mute",
  "mixer.ears-volume": "Volume for you:",
  "mixer.ears-mute": "Mute for you:",
};
/** What a failed press names: "Mute Game" for one of the mixer's sounds. */
function controlLabel(control: DeckBuiltInAction, target: string | undefined, state: RemoteState | null): string {
  const sound = state && control.startsWith("mixer.") ? mixerSound(state, target) : undefined;
  return sound ? `${MUSIC_LABELS[control]} ${sound.name}` : MUSIC_LABELS[control];
}

function nextAdText(state: RemoteState | null, pcNow: number): string {
  const next = state?.stream.nextAdAt;
  if (next && next > pcNow) return formatCountdown(next - pcNow);
  return state?.stream.live === null ? "Not known" : "None due";
}

function ObsMissing(): ReactElement {
  return (
    <div className="dk-empty" data-obs="missing">
      <Icon name="obs" size="xl" className="tone-dim" />
      <h2>OBS is not connected</h2>
      <p>Open OBS on your PC. Your scenes appear here by themselves once ShowSteward reaches it.</p>
    </div>
  );
}
