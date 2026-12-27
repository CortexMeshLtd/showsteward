/**
 * S-O04 Overlay preview, at #overlay-preview (#overlay-preview/<layout> for one layout): the whole
 * canvas as OBS shows it, with sample events. It runs the real overlay player (preview-player.ts) on
 * the saved layout, so what shows here is what the "ShowSteward Overlay" source shows while that
 * layout is on. Nothing here reaches the stream unless "Send this
 * test to OBS" is pressed and confirmed.
 *
 *   Layout       any of them, not only the one showing now (decision record 47), which it starts on.
 *   Background   Game stand-in, Checkerboard or Solid behind the see-through overlay.
 *   Theme        every widget and built-in alert in one of the four looks, or in a theme of the
 *                streamer's own (decision 37: "Your themes", beside them), for this preview only.
 *                It starts on the theme in use when that is one of theirs.
 *   Play a sample  Follow, Sub, Gift ×5, Cheer 500, Raid 42, Donation £5 (the streamer's own alert
 *                for each, as alerts.preview builds it), Long name, Chat burst, Counter +1 and Name tag.
 *   Send this test to OBS  the sample last played, on the real source: an alert through alerts.test,
 *                the chat lines through overlayPreview.sendChat, the name tag through animations.test,
 *                and "Counter +1" through counters.change on the first counter in the layout (a real
 *                change, with Undo); with no counter there it stays in the preview.
 *                It goes to the layout showing in OBS now, and the question says which that is.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import type { AlertRow, AlertSample, AnimationDocument, StreamEvent } from "@showsteward/protocol";
import { Icon, Segmented, Tooltip, useConfirm, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { fetchDocumentById } from "../animations/library-stage.js";
import { useBridge, useTopic } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { useCountersData } from "../counters/counters-data.js";
import { gameCurrencyName } from "../points/points-format.js";
import { useGameLayouts } from "./game-layouts-data.js";
import { previewRouteOf } from "./layout-format.js";
import { testTarget } from "./layout-obs-format.js";
import { layoutInfo, layoutName, layoutRoute, showingNow } from "./layouts-format.js";
import { groupOfLayout, useGroupLayouts, useOverlayLayout } from "./overlay-frame.js";
import { useThemeData } from "./own-themes-data.js";
import type { builtInDocument, mountPreview, PreviewPlayer } from "./preview-player.js";
import {
  alertPlayEvent,
  BACKGROUND_NAMES,
  BACKGROUNDS,
  CHAT_AT_REST,
  CHAT_BURST,
  chatEvent,
  choiceAlertSet,
  choiceName,
  choiceOf,
  counterTarget,
  isPreviewLook,
  LOOK_NAMES,
  missingFor,
  NAME_TAG,
  nameTagEvent,
  PREVIEW_LOOKS,
  previewState,
  SAMPLES,
  type PreviewPoints,
  sendWords,
  sentToast,
  startChoice,
  stopEvent,
  themedAnimation,
  type PreviewBackground,
  type PreviewChoice,
  type Sample,
  type SampleId,
} from "./preview-format.js";

type PlayerModule = { mountPreview: typeof mountPreview; builtInDocument: typeof builtInDocument };
let loading: Promise<PlayerModule> | null = null;
/** The player is loaded when the preview first opens, so it costs the window nothing before. */
const loadPlayer = (): Promise<PlayerModule> => (loading ??= import("./preview-player.js"));

/** Chat burst: one line every this many ms. */
const BURST_GAP_MS = 220;

export function OverlayPreview({ hash, connection }: { hash: string; connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [confirm, confirmDialog] = useConfirm();
  // The layout in the link, or the one showing when this opened; it stays when the scene changes, or another game is picked.
  const [chosen, setChosen] = useState<{ hash: string; layout: string } | null>(null);
  const linked = previewRouteOf(hash);
  const { state: all } = useGameLayouts();
  const { state, inUse } = useGroupLayouts(connection, groupOfLayout(all, chosen?.hash === hash ? chosen.layout : linked), all);
  const picked = state && chosen?.hash === hash ? layoutInfo(state, chosen.layout) : null;
  // A linked layout of a group that isn't on stream (decision 77) is known once the groups are.
  const unknown = state !== null && !picked && !all && linked !== null && !layoutInfo(state, linked);
  const layoutId = state && !unknown ? (picked?.id ?? layoutInfo(state, linked)?.id ?? state.showing) : null;
  if (layoutId !== null && layoutId !== picked?.id) setChosen({ hash, layout: layoutId });
  const { layout, problem } = useOverlayLayout(connection, layoutId);
  /** The layout in OBS now: where "Send this test to OBS" plays. */
  const onAir = inUse && showingNow(inUse);
  const { layout: airLayout } = useOverlayLayout(connection, onAir);
  const counters = useCountersData(bridge, connection);
  const counterList = counters.list?.counters ?? null;
  const target = useMemo(() => (layout ? counterTarget(layout, counterList) : null), [layout, counterList]);
  const [background, setBackground] = useState<PreviewBackground>("game");
  // Decision 37: the theme in use, and the streamer's own themes the Theme control offers.
  const themes = useThemeData(connection);
  const ownThemes = useMemo(() => themes.own ?? [], [themes.own]);
  const themesRead = themes.problem !== null || (themes.settings !== null && themes.own !== null);
  /** The Theme control's choice, by id: one of the four looks or one of their own themes. */
  const [pick, setPick] = useState<string | null>(null);
  const look: PreviewChoice | null = useMemo(() => (pick === null ? null : choiceOf(pick, ownThemes)), [pick, ownThemes]);
  /** The set every alert plays now (alerts.list), for the look to start in. */
  const [alertSet, setAlertSet] = useState<string | null>(null);
  const [sample, setSample] = useState<SampleId>("gift");
  const [bumps, setBumps] = useState(0);
  const [sampleCounter, setSampleCounter] = useState(false);
  const [alerts, setAlerts] = useState<readonly AlertRow[] | null>(null);
  const [player, setPlayer] = useState<{ module: PlayerModule; layout: string } | null>(null);
  /** The player, once it is there for this layout. */
  const mod = player?.layout === layoutId ? player.module : null;
  const [note, setNote] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const preview = useRef<PreviewPlayer | null>(null);
  /** The layout whose first samples have played. */
  const started = useRef<string | null>(null);
  const showing = useRef<Partial<Record<"alerts" | "effects", string>>>({});
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const offline = connection !== "connected";

  // A player in the stage box for each layout, so one starts with nothing of the last one's on it.
  useEffect(() => {
    if (layoutId === null) return;
    let live = true;
    void loadPlayer().then(
      (module) => {
        if (!live || !host.current) return;
        preview.current = module.mountPreview(host.current);
        setPlayer({ module, layout: layoutId });
      },
      () => live && setNote("The preview could not start. Close the Studio and open it again."),
    );
    return () => {
      live = false;
      timers.current.forEach(clearTimeout);
      timers.current = [];
      showing.current = {};
      started.current = null;
      preview.current?.dispose();
      preview.current = null;
    };
  }, [layoutId]);

  // The streamer's alerts, and the look to start in: their own theme when it is the one in use, else
  // their alert set's, else their chat's.
  useEffect(() => {
    if (connection !== "connected") return;
    let live = true;
    bridge.request("alerts.list", {}).then(
      (list) => {
        if (!live) return;
        setAlerts(list.alerts);
        setAlertSet(list.set);
      },
      () => live && setAlerts([]),
    );
    return () => {
      live = false;
    };
  }, [bridge, connection]);
  useEffect(() => {
    if (!layout || pick !== null || alerts === null || !themesRead) return;
    const chat = layout.widgets.find((w) => w.type === "chat");
    setPick(startChoice(themes.settings?.theme ?? null, ownThemes, alertSet, chat?.props.look));
  }, [layout, alerts, pick, themesRead, themes.settings, ownThemes, alertSet]);

  // Decision record 60: the heist card's and the leaderboards' samples in the streamer's own currencies.
  // Kept by their words, so a change to somebody's balance doesn't draw the preview again.
  const pointsState = useTopic("points.state");
  const gamesState = useTopic("games.state");
  const pointsKey = pointsState
    ? JSON.stringify({ heist: gameCurrencyName(pointsState, gamesState, "heist"), currencies: pointsState.currencies.map((c) => ({ id: c.id, name: c.name })) })
    : null;
  const points = useMemo(() => (pointsKey === null ? null : (JSON.parse(pointsKey) as PreviewPoints)), [pointsKey]);

  // The saved layout, in the chosen look, with sample values: again whenever any of them changes.
  useEffect(() => {
    if (!mod || !layout || !look || !preview.current) return;
    const shown = preview.current.player.applyState(previewState(layout, look, bumps, sampleCounter, counterList, Date.now(), points));
    setNote(shown.ok ? null : "This layout could not be shown. Open it in Overlay layouts to check it.");
  }, [mod, layout, look, bumps, sampleCounter, counterList, points]);

  /** Plays a sample on its stage, taking the last one on that stage off first. */
  const show = useCallback((event: StreamEvent, lane: "alerts" | "effects"): void => {
    const player = preview.current?.player;
    if (!player) return;
    const last = showing.current[lane];
    if (last) player.emit(stopEvent(last, Date.now()));
    player.emit(event);
    showing.current[lane] = (event.payload as { id: string }).id;
  }, []);

  const emitLater = useCallback((at: number, run: () => void): void => {
    timers.current.push(setTimeout(run, at));
  }, []);

  const rowFor = useCallback(
    (s: Sample): AlertRow | null => {
      const types = s.alert?.types ?? [];
      for (const type of types) {
        const rows = (alerts ?? []).filter((a) => a.type === type);
        const row = rows.find((a) => a.enabled) ?? rows[0];
        if (row) return row;
      }
      return null;
    },
    [alerts],
  );

  /** Plays a sample in the preview only. */
  const play = useCallback(
    async (s: Sample): Promise<void> => {
      setSample(s.id);
      const player = preview.current?.player;
      if (!player || !mod || !look) return;
      if (s.id === "burst") {
        CHAT_BURST.forEach((line, i) => emitLater(i * BURST_GAP_MS, () => preview.current?.player.emit(chatEvent(line, Date.now()))));
        return;
      }
      if (s.id === "counter") {
        setSampleCounter(true);
        setBumps((b) => b + 1);
        return;
      }
      if (s.id === "name-tag") {
        show(nameTagEvent(Date.now()), "effects");
        return;
      }
      const row = rowFor(s);
      if (!row) {
        toaster.show({ kind: "info", title: `There is no ${s.label.toLowerCase()} alert to show`, text: "Add one in Alerts, then try again." });
        return;
      }
      try {
        const shown = await bridge.request("alerts.preview", { id: row.id, sample: s.alert?.sample });
        // A built-in from one of the four sets plays from the chosen theme's set (an own theme's, the set it
        // brings); the streamer's own animation as it is.
        const set = choiceAlertSet(look);
        const themed = set ? themedAnimation(shown.animation, set) : shown.animation;
        const builtIn = mod.builtInDocument(themed) !== undefined;
        const doc: AnimationDocument | null = builtIn ? null : await fetchDocumentById(bridge, shown.animation);
        show(alertPlayEvent(shown, builtIn ? themed : shown.animation, doc, Date.now()), "alerts");
      } catch (err) {
        toaster.show({
          kind: "problem",
          title: "The sample could not play",
          text: failureText(err, "change").replace("Nothing was changed", "Nothing played"),
        });
      }
    },
    [bridge, toaster, mod, look, rowFor, show, emitLater],
  );

  // On opening, and on another layout: the chat at rest, then the chosen sample (the gift alert to begin with, as the mock-up shows).
  const current = SAMPLES.find((s) => s.id === sample) ?? SAMPLES[0]!;
  useEffect(() => {
    if (layoutId === null || started.current === layoutId || !mod || !layout || !look || alerts === null) return;
    started.current = layoutId;
    CHAT_AT_REST.forEach((line) => preview.current?.player.emit(chatEvent(line, Date.now())));
    void play(current);
  }, [layoutId, mod, layout, look, alerts, play, current]);

  const words = sendWords(
    current,
    target,
    inUse && onAir !== null && airLayout ? { name: layoutName(inUse, onAir), layout: airLayout } : null,
    inUse && testTarget(inUse),
  );
  const missing = layout && missingFor(current, layout);
  const said = note ?? (layout ? missing && `This layout has ${missing}, so this sample doesn't play in it.` : problem);

  /** "Counter +1", sent: one really added to the counter on the overlay, as its + would. */
  const sendCounter = async (id: string): Promise<void> => {
    const changed = await bridge.request("counters.change", { id, op: "add", amount: 1 });
    counters.put(changed);
    setBumps(0);
    toaster.show({
      kind: "done",
      title: `${changed.name} is now ${changed.value.toLocaleString("en-GB")}`,
      text: "Look at the overlay in OBS.",
      action: {
        label: "Undo",
        run: () =>
          void bridge.request("counters.change", { id, op: "subtract", amount: 1 }).then(
            (back) => counters.put(back),
            (err: unknown) => toaster.show({ kind: "problem", title: "That was not undone", text: failureText(err, "change") }),
          ),
      },
    });
  };

  const send = async (): Promise<void> => {
    const ok = await confirm({
      title: "Send this test to OBS?",
      body: words.body,
      confirmLabel: current.id === "counter" ? "Add one" : "Send test",
      cancelLabel: "Not now",
      tone: "primary",
      icon: "obs",
    });
    if (!ok || !mod) return;
    setSending(true);
    try {
      if (current.id === "counter") {
        if (target) await sendCounter(target.id);
      } else if (current.id === "burst") {
        const { pages } = await bridge.request("overlayPreview.sendChat", { lines: CHAT_BURST.map((l) => ({ ...l, badges: l.badges ?? [] })) });
        toaster.show(sentToast(pages));
      } else if (current.id === "name-tag") {
        const result = await bridge.request("animations.test", {
          document: mod.builtInDocument(NAME_TAG.animation),
          lane: "effects",
          variables: { user: NAME_TAG.tag.name },
          tag: NAME_TAG.tag,
        });
        toaster.show(sentToast(result.pages));
      } else {
        const row = rowFor(current);
        if (!row) return;
        const result = await bridge.request("alerts.test", { id: row.id, sample: current.alert?.sample as AlertSample });
        toaster.show(
          result.played.length > 0 ? sentToast(null) : { kind: "warning", title: "The test did not play", text: result.skipped[0]?.reason ?? result.message },
        );
      }
    } catch (err) {
      toaster.show({ kind: "problem", title: "The test was not sent", text: failureText(err, "change").replace("Nothing was changed", "Nothing was sent") });
    } finally {
      setSending(false);
    }
  };

  const canvas = layout?.canvas ?? { width: 1920, height: 1080 };
  const shownLook: PreviewChoice = look ?? "marquee";
  const ownPicked = typeof shownLook === "string" ? null : shownLook;
  return (
    <div className="ol-ed">
      <div className="ol-toolbar">
        <h1 className="ol-title" tabIndex={-1}>
          Overlay preview
        </h1>
        {state && state.layouts.length > 1 && (
          <select className="select op-layout" aria-label="Layout" value={layoutId ?? ""} onChange={(e) => setChosen({ hash, layout: e.currentTarget.value })}>
            {state.layouts.map((l) => (
              <option key={l.id} value={l.id}>
                {l.id === onAir ? `${l.name} (showing now)` : l.name}
              </option>
            ))}
          </select>
        )}
        <span className="spacer" />
        <div className="row">
          <span className="label" aria-hidden="true">
            Background
          </span>
          <Segmented
            label="Background"
            options={BACKGROUNDS.map((b) => ({ label: BACKGROUND_NAMES[b] }))}
            value={BACKGROUNDS.indexOf(background)}
            onChange={(i) => setBackground(BACKGROUNDS[i]!)}
          />
        </div>
        <div className="row">
          <span className="label" aria-hidden="true">
            Theme
          </span>
          <Segmented
            label="Theme, for this preview"
            options={PREVIEW_LOOKS.map((l) => ({ label: LOOK_NAMES[l] }))}
            value={isPreviewLook(shownLook) ? PREVIEW_LOOKS.indexOf(shownLook) : -1}
            onChange={(i) => setPick(PREVIEW_LOOKS[i]!)}
          />
          {ownThemes.length > 0 && (
            <select
              className="select op-own"
              aria-label="Your themes, for this preview"
              value={ownPicked?.id ?? ""}
              onChange={(e) => {
                const id = e.currentTarget.value;
                if (id) setPick(id);
              }}
            >
              <option value="" disabled>
                Your themes
              </option>
              {ownThemes.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>
      <div className="ol-toolbar ol-samples" role="toolbar" aria-label="Play a sample">
        <span className="label">Play a sample</span>
        {SAMPLES.map((s) => (
          <button
            key={s.id}
            type="button"
            className={s.id === sample ? "btn sm on" : "btn sm"}
            aria-pressed={s.id === sample}
            disabled={!mod || !layout}
            onClick={() => void play(s)}
          >
            <Icon name={s.icon} size="sm" /> {s.label}
          </button>
        ))}
        {words.possible ? (
          <button type="button" className="btn sm primary op-send" disabled={offline || sending || !mod} onClick={() => void send()}>
            <Icon name="obs" size="sm" /> Send this test to OBS
          </button>
        ) : (
          <Tooltip text={words.body} asWritten>
            <button type="button" className="btn sm primary op-send" aria-disabled="true">
              <Icon name="obs" size="sm" /> Send this test to OBS
            </button>
          </Tooltip>
        )}
      </div>
      <div className="op-canvas-wrap">
        <div
          className={`stage ${background === "solid" ? "solid" : background} op-stage`}
          style={{ aspectRatio: `${canvas.width} / ${canvas.height}`, ["--op-ratio" as string]: canvas.width / canvas.height }}
          role="img"
          aria-label={`The overlay as OBS shows it, in ${choiceName(shownLook)}, playing: ${current.label}`}
        >
          <div className="op-player" ref={host} />
          {said && (
            <p className="op-note" role="status">
              {said}
            </p>
          )}
          {!layout && !problem && (
            <p className="op-note muted">{offline ? "The preview shows once ShowSteward's background service is connected." : "Reading the overlay…"}</p>
          )}
        </div>
        <div className="row small muted op-foot">
          <Icon name="eye" size="sm" /> Preview only. Viewers cannot see this.
          <span className="spacer" />
          <span>"Long name" checks that names are shortened, not squashed. "Chat burst" sends a run of quick lines.</span>
          <a href={layoutRoute({ layout: layoutId })}>Edit the layout</a>
        </div>
      </div>
      {confirmDialog}
    </div>
  );
}
