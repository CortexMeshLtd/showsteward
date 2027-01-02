/**
 * What the Studio draws of widgets' looks before they go on stream (S-O31 to S-O35, decision 72): the streamer's own
 * widgets, with their live values and theme, on an overlay page of the preview's own. The page, its closed frames and
 * their policy are the overlay's, so what is seen there is what viewers would see.
 *
 * Nothing here reaches the overlay: the state goes to LOOK_PREVIEW_OVERLAY alone, which the server refuses in OBS. A
 * draft is named by its hash and served only while it passes the checks, as every look is. What was asked for last stays
 * served, so a page that is still loading one draft isn't told it has gone because the next was saved.
 *
 * What viewers did or are called is always made up here (packages/protocol/src/look-made-up), and put over the real thing
 * before anything is sent. A card that comes and goes (a poll, a giveaway) is played by the clock, a stage at a time, so a
 * preview never has a real result or a real draw in it either.
 */
import {
  ALERT_KINDS_FIRST,
  ALERT_STAGE,
  alertWidgetSettingsOf,
  drawnProps,
  isLookType,
  isLookWidgetType,
  LOOK_CHAT_START,
  LOOK_MADE_UP,
  lookIsPlayed,
  lookPath,
  NEW_LOOK_WIDGETS,
  type AlertLookReport,
  type AlertSampleAsk,
  type CardSample,
  NOW_PLAYING_WIDGET,
  nowPlayingAt,
  nowPlayingRoom,
  OVERLAY_THEMES,
  type LookChatLine,
  type LookContent,
  type LookDocument,
  type LookFrame,
  type LookOver,
  type LookOverReport,
  type LookPreviewItem,
  type LookPreviewParams,
  type LookPreviewState,
  type LookReport,
  type LookType,
  type MadeUpAt,
  type PlayerState,
  type PlayerTheme,
  type PlayerStateWidget,
  type PlayerWidget,
} from "@showsteward/protocol";
import type { Alerts } from "../alerts/index.js";
import { everyLayout, type Overlay } from "../overlay/index.js";
import { builtInLook, emptyLook } from "./built-in.js";
import { alertsToTry, TRIED, wordsOf } from "./look-over.js";
import { isStageLookType, ON_STAGES, type StageLookType } from "./looks.js";
import { lookHash } from "../look-files/index.js";
import { sampleValues } from "./samples.js";
import type { Schedule } from "../ports/index.js";
import type { LookPage, WidgetLooks } from "./widget-looks.js";

export interface LookPreviewDeps {
  looks: Pick<WidgetLooks, "document" | "asset" | "measured" | "drawMs" | "neverDrawn" | "toSee" | "sizes">;
  /** The theme a look of the streamer's is in. Left out: the one in use. */
  themeOf?: (look: string) => PlayerTheme | null;
  /** A made-up alert, for an alert's look (S-O67). Without it none is drawn. */
  sampleCard?: Alerts["sampleCard"];
  saved: () => Pick<ReturnType<Overlay["saved"]>, "canvas" | "layouts" | "groups">;
  /** With the theme and the live values, as the overlay is sent it. */
  live: (state: PlayerState) => PlayerState;
  /** The now-playing card's settings (S-M11). */
  card: () => MadeUpAt["card"];
  /** The words and the corner of a sound's small alert (S-58). Without them, ShowSteward's own. */
  sound?: () => MadeUpAt["sound"];
  /**
   * The state, and the made-up lines for its chat boxes (S-O34): real chat never comes here. `again`: a chat box's settings
   * have changed, and who is left out by them is, on stream, only for the messages that follow.
   */
  publish: (state: PlayerState, chat: { readonly lines: readonly LookChatLine[]; readonly again: boolean }) => void;
  now: () => number;
  schedule: Schedule;
}

export interface LookPreview {
  show(params: LookPreviewParams): void;
  state(): LookPreviewState;
  subscribe(listener: (state: LookPreviewState) => void): () => void;
  /** What the overlay shows may have changed: a new amount, another theme. Costs nothing with no preview open. */
  changed(): void;
  /** What the preview's page says of what it draws. */
  heard(pages: readonly LookPage[]): void;
  document(id: string, hash: string): LookDocument | null;
  asset(id: string, hash: string, file: string): string | null;
}

/** "Almost empty" isn't a look yet, so it has no id of its own. Never a saved look's: those start with "look-". */
const EMPTY_ID = "almost-empty";
/** The built-in HTML, while another style is tried on it. */
const TRIED_ID = "built-in-tried";
/** Looks kept served: what is asked for now, and the drafts just before it. */
const SERVED = 48;

/** A chat box here keeps its lines, and shows them all: they are there to be looked at. */
const CHAT_HERE = { fadeAfterSeconds: 0, hiddenNames: [] };

/** What a look for alerts is drawn on where none is asked for (looking at one in a file): the alert that matters most, stopped half-way. */
const FIRST_ALERT: AlertSampleAsk = { kind: "donation", at: 3_000, playing: false, turn: 0 };
/** Where a look is looked at out of sight. No preview has this name. */
const OVER = "look-over";

/** What the page says of a look, of either kind. */
type HowDrawn = Omit<NonNullable<LookPreviewState["items"][number]["drawn"]>, "hash">;

/** The stage is no more than the box that kind is in. A replay's is all of the stage. */
const ALONE: Readonly<Record<StageLookType, object>> = { "sound-alert": { soundAlone: true }, "name-tag": { tagAlone: true }, replay: {} };

interface Came {
  /** When the preview came, or its buttons were last put back to none. */
  readonly began: number;
  /** The newest button, and when it was pressed; `began` with none. */
  readonly step: string;
  readonly at: number;
  readonly pressed: ReadonlyMap<number, number>;
}

interface Drawing {
  readonly item: LookPreviewItem;
  readonly type: LookType;
  /** Where it is on the stream, for the one kind that is drawn by that. */
  readonly at: ReturnType<typeof nowPlayingAt>;
  readonly widget: PlayerStateWidget;
  readonly sample: boolean;
  /** Null: the built-in look. */
  readonly hash: string | null;
  /** What was asked for isn't there or doesn't pass the checks. */
  readonly gone: boolean;
}

export function createLookPreview(deps: LookPreviewDeps): LookPreview {
  const { looks } = deps;
  const listeners = new Set<(state: LookPreviewState) => void>();
  const served = new Map<string, { document: LookDocument; assets: ReadonlyMap<string, string> }>();
  let asked: LookPreviewParams = { canvas: { width: 1, height: 1 }, items: [] };
  let drawings: readonly Drawing[] = [];
  /** What its chat boxes show. One page, so one set for them all. */
  let lines: readonly LookChatLine[] = [];
  let reports: readonly LookReport[] = [];
  let alertReports: readonly AlertLookReport[] = [];
  let published = "";
  /** Each chat box's settings, by its key. */
  let chatSettings: ReadonlyMap<string, string> = new Map();
  let said = "";
  let waiting = false;
  /** When each item came, the newest button pressed for it, and when each was. */
  let came: ReadonlyMap<string, Came> = new Map();
  let stopWaiting = (): void => undefined;
  /** One moment for all that is worked out together. */
  let now = 0;

  /** Keeps what a look holds, so the page can still have it when the draft has moved on. */
  function serve(id: string, hash: string, type: LookType): boolean {
    const path = lookPath(id, hash);
    const document = looks.document(id, hash);
    const kept = document
      ? {
          document,
          assets: new Map(document.files.flatMap((f) => [[f, looks.asset(id, hash, f)] as const]).filter((f): f is [string, string] => f[1] !== null)),
        }
      : served.get(path);
    if (!kept || kept.document.type !== type) return false;
    served.delete(path);
    served.set(path, kept);
    for (const old of [...served.keys()].slice(0, -SERVED)) served.delete(old);
    return true;
  }

  function draw(item: LookPreviewItem): Drawing[] {
    const { canvas } = deps.saved();
    // What the stages draw has a box of its own here.
    const own =
      item.type && !isLookWidgetType(item.type)
        ? undefined
        : everyLayout(deps.saved())
            .find((l) => l.id === item.layout)
            ?.widgets.find((w) => w.id === item.widget);
    // A look no widget has: one of its kind as it would be if it were added now.
    const found: Pick<PlayerWidget, "type" | "width" | "height" | "props" | "locked"> | undefined =
      own ?? (item.type && { type: item.type, ...NEW_LOOK_WIDGETS[item.type] });
    const at = own ? nowPlayingAt((own.x + own.width / 2) / canvas.width, (own.y + own.height / 2) / canvas.height) : nowPlayingAt(1, 1);
    if (!found || !isLookType(found.type)) return [];
    const { type } = found;
    const { locked: _locked, ...widget } = found;
    const room = type === NOW_PLAYING_WIDGET ? nowPlayingRoom(widget) : {};
    const placed: PlayerStateWidget = { ...widget, ...room, id: item.key, x: item.x, y: item.y, layer: 0, visible: true };
    let id: string | null = null;
    let hash: string | null = null;
    let gone = false;
    if (typeof item.look === "object") {
      id = item.look.id;
      ({ hash } = item.look);
      gone = !serve(id, hash, type);
    } else {
      const made = item.look === "empty" ? emptyLook(type) : builtInTried(item, type);
      if (made) {
        id = item.look === "empty" ? EMPTY_ID : TRIED_ID;
        hash = lookHash(type, made);
        served.set(lookPath(id, hash), { document: { type, html: made.html, css: made.css, files: [] }, assets: new Map() });
      }
    }
    const frame =
      id !== null && hash !== null && !gone
        ? { look: id, hash, at: 0, turn: 0, ...(item.measure ? { measure: true } : {}), ...(item.trial ? { trial: item.trial } : {}) }
        : null;
    if (type === "alert") {
      const ownWay = id !== null && hash !== null ? served.get(lookPath(id, hash))?.document.ownWay : undefined;
      return drawAlert(item, at, frame && { ...frame, ...(ownWay ? { ownWay } : {}) }, hash, gone);
    }
    if (isStageLookType(type)) {
      const props = { lane: type === "sound-alert" ? "alerts" : "effects", plays: "animations" };
      const live = { ...ALONE[type], ...(frame ? { [ON_STAGES[type].as]: frame } : {}) };
      return [{ item, type, at, widget: { ...placed, type: "animation-stage", props, live }, sample: true, hash, gone }];
    }
    return [{ item, type, at, widget: { ...placed, ...(frame ? { lookFrame: frame } : {}) }, sample: false, hash, gone }];
  }

  /** The page draws the built-in HTML in its theme's style alone. To have another tried on it, it is a look like the streamer's own. */
  function builtInTried({ trial, theme, alert }: LookPreviewItem, type: LookType): LookContent | null {
    if (!trial) return null;
    if (type !== "alert") return theme ? builtInLook(type, theme.look) : null;
    try {
      const { animation } = deps.sampleCard!(alert ?? FIRST_ALERT, null).play;
      // Only an animation of a theme of ShowSteward's own has that theme's card.
      const set = OVERLAY_THEMES.find(({ id }) => animation.startsWith(`${id}-`));
      return set ? builtInLook(type, set.id) : null;
    } catch {
      return null;
    }
  }

  const alertsStage = (layout?: string) =>
    everyLayout(deps.saved())
      .find((l) => layout === undefined || l.id === layout)
      ?.widgets.find((w) => w.type === "animation-stage" && (w.props.lane ?? "alerts") === "alerts");
  const lengthOn = (stage: ReturnType<typeof alertsStage>): number | null => alertWidgetSettingsOf(stage?.props ?? {}).durationMs;

  /** An alert has no widget of its own: a stage with one made-up alert on it, drawn as it would be on the layout named. */
  function drawAlert(item: LookPreviewItem, at: Drawing["at"], look: LookFrame | null, hash: string | null, gone: boolean): Drawing[] {
    const { at: ms, playing, turn, ...ask } = item.alert ?? FIRST_ALERT;
    let card: CardSample;
    try {
      if (!deps.sampleCard) return [];
      const length = lengthOn(alertsStage(item.layout));
      const made = deps.sampleCard(ask, length);
      const tries =
        item.measure && look ? ALERT_KINDS_FIRST.flatMap((kind) => TRIED.flatMap((how) => wordsOf(deps.sampleCard!, { kind, ...how }, length) ?? [])) : null;
      card = { ...made, look, at: ms, playing, turn, ...(tries ? { tries } : {}) };
    } catch {
      // The alert, its variation or its animation has gone since it was picked.
      return [];
    }
    const { key, x, y } = item;
    // Its time line has the whole stage; a small picture has all of it in the box a look with no widget has.
    const size = item.alert ? ALERT_STAGE : { width: NEW_LOOK_WIDGETS.alert.width, height: NEW_LOOK_WIDGETS.alert.height };
    const props = { lane: "alerts", plays: "animations" };
    return [
      {
        item,
        type: "alert",
        at,
        widget: { id: key, type: "animation-stage", x, y, ...size, layer: 0, visible: true, props, live: { cardSample: card } },
        sample: true,
        hash,
        gone,
      },
    ];
  }

  /** The look that is looked at out of sight now, on a stage of its own beside whatever a window shows. */
  let over: LookOver | null = null;
  function lookOver(): PlayerStateWidget[] {
    const next = looks.toSee.next();
    if (!next) over = null;
    else if (over?.turn !== next.turn) {
      const { id, hash, turn, type } = next;
      const document = looks.document(id, hash);
      const { theme } = deps.live({ layout: { id: "preview", canvas: asked.canvas, widgets: [] } });
      const look = { look: id, hash, at: 0, turn: 0, ...(document?.ownWay ? { ownWay: document.ownWay } : {}) };
      const isSound = type === "sound-alert";
      const sound = isSound
        ? LOOK_MADE_UP[type]?.live({ props: {}, steps: [], since: now, began: now, pressed: [], now, card: deps.card(), sound: deps.sound?.() })
        : null;
      over = {
        ...{ turn, look, theme: deps.themeOf?.(id) ?? theme ?? { look: "marquee", accent: null, font: "theme" } },
        alerts: isSound || !deps.sampleCard ? [] : alertsToTry(deps.sampleCard, looks.sizes(), lengthOn(alertsStage())),
        ...(sound ? { sound: sound.soundSample } : {}),
      };
    }
    return over
      ? [
          {
            id: OVER,
            type: "animation-stage",
            x: 0,
            y: 0,
            ...ALERT_STAGE,
            layer: 0,
            visible: true,
            props: { lane: "alerts", plays: "animations" },
            live: { lookOver: over },
          },
        ]
      : [];
  }

  const madeUpAt = ({ key, test }: LookPreviewItem, props: MadeUpAt["props"]): MadeUpAt => {
    const { began, at: since, pressed } = came.get(key)!;
    const { steps = [], sound: one } = test ?? {};
    const sound = deps.sound?.();
    return {
      props,
      steps,
      since,
      began,
      pressed: steps.map((s) => pressed.get(s.n) ?? since),
      now,
      card: deps.card(),
      // A sound with no words of its own has those for a new one.
      sound: one ? { ...sound, name: one.name, text: one.text || sound?.text } : sound,
    };
  };

  /** Again when the first of them goes on by itself, such as a draw to its winner. */
  function wait(): void {
    stopWaiting();
    const next = Math.min(...drawings.map(({ item, type }) => LOOK_MADE_UP[type]?.next?.(madeUpAt(item, {})) ?? Infinity));
    stopWaiting = Number.isFinite(next) ? deps.schedule(refresh, next) : () => undefined;
  }

  /** On a stage, only the kind's own made-up one: whatever another part of the stage has is left out. */
  const NO_SAMPLES = { cardSample: null, soundSample: null, tagSample: null, replaySample: null };

  /** What a widget shows here: the stream's own values, but never what a viewer did or is called, with any test over them. */
  function filled({ item, type, at }: Drawing, widget: PlayerStateWidget): Pick<Drawing, "sample"> & { live: Record<string, unknown> } {
    const { lines: _lines, steps: _steps, sound: _sound, ...test } = item.test ?? {};
    const made = LOOK_MADE_UP[type];
    if (made) {
      const live = made.live(madeUpAt(item, drawnProps(widget)));
      return {
        sample: live !== null,
        live: {
          ...widget.live,
          ...(type === NOW_PLAYING_WIDGET ? { at } : {}),
          ...(type === "emote-wall" ? { hiddenNames: [] } : {}),
          ...(isStageLookType(type) ? NO_SAMPLES : {}),
          ...live,
          ...test,
        },
      };
    }
    const sample = sampleValues(type, drawnProps(widget));
    return {
      sample: sample !== undefined && test.name === undefined,
      live: { ...widget.live, ...sample, ...(type === "chat" ? CHAT_HERE : {}), ...test },
    };
  }

  function refresh(): void {
    now = deps.now();
    came = new Map(
      asked.items.map(({ key, test }) => {
        const newest = test?.steps?.at(-1);
        const step = newest ? `${newest.n} ${newest.id}` : "";
        const before = came.get(key);
        if (before?.step === step) return [key, before];
        const pressed = new Map(test?.steps?.map((s) => [s.n, before?.pressed.get(s.n) ?? now]));
        return [key, { step, at: now, began: newest ? (before?.began ?? now) : now, pressed }];
      }),
    );
    drawings = asked.items.flatMap(draw);
    wait();
    const state = deps.live({ layout: { id: "preview", canvas: asked.canvas, widgets: drawings.map((d) => d.widget) } });
    // With one in a theme of its own, each has its own and the page none: an own theme's rules reach everything inside it.
    const each = drawings.some((d) => d.item.theme !== undefined);
    drawings = drawings.map((d) => {
      const widget = state.layout.widgets.find((w) => w.id === d.item.key) ?? d.widget;
      const theme = each ? (d.item.theme ?? state.theme) : undefined;
      if (d.type === "alert") {
        // Not the looks real alerts have: only the one being tried is drawn here.
        const live = {
          ...widget.live,
          ...(theme && widget.live?.look !== undefined ? { look: theme.look } : {}),
          cardLooks: [],
          ...d.widget.live,
        };
        return { ...d, widget: { ...widget, ...(theme ? { theme } : {}), live } };
      }
      const { sample, live: filledIn } = filled(
        d,
        theme && widget.live?.look !== undefined ? { ...widget, live: { ...widget.live, look: theme.look } } : widget,
      );
      // One that stands there is told again when only its colours have changed.
      const live = isStageLookType(d.type) ? { ...filledIn, ...d.widget.live, themed: JSON.stringify(theme ?? state.theme ?? null) } : filledIn;
      return { ...d, sample, widget: { ...widget, ...(theme ? { theme } : {}), live } };
    });
    // Never the panic button's "Hide the overlay", and no volumes: it is a picture.
    const widgets = [...drawings.map((d) => d.widget), ...lookOver()];
    const next: PlayerState = { layout: { ...state.layout, widgets }, ...(state.theme && !each ? { theme: state.theme } : {}) };
    const chats = drawings.filter((d) => d.widget.type === "chat");
    lines = chats.length === 0 ? [] : (chats.find((d) => d.item.test?.lines)?.item.test?.lines ?? LOOK_CHAT_START);
    const settings = new Map(chats.map((d) => [d.item.key, JSON.stringify(drawnProps(d.widget))]));
    // One that has just come starts with the lines there are, by itself.
    const again = [...settings].some(([key, now]) => (chatSettings.get(key) ?? now) !== now);
    const text = JSON.stringify([next, lines]);
    if (text !== published) {
      published = text;
      deps.publish(next, { lines, again });
      chatSettings = settings;
    }
    tell();
  }

  /** An alert's look, and a sound alert's, says how it is by its version, wherever it is open. */
  function alertReport(hash: string): HowDrawn | undefined {
    const report = alertReports.find((r) => r.hash === hash);
    if (!report) return undefined;
    const { state, why, file, ms: readyMs, measured } = report;
    return {
      state: state === "ready" ? "shown" : state,
      ...(why === undefined ? {} : { why }),
      ...(file === undefined ? {} : { file }),
      ...measured,
      ...(readyMs === undefined ? {} : { readyMs }),
    };
  }

  const state = (): LookPreviewState => ({
    ...(over ? { looking: true } : {}),
    items: drawings.map(({ item, type, widget, sample, hash, gone }) => {
      const props = drawnProps(widget);
      const base = { key: item.key, props: widget.type === "chat" ? { ...props, lines } : props, sample };
      if (hash === null) return { ...base, drawn: null };
      if (gone) return { ...base, drawn: { hash, state: "undrawn", why: "gone" } };
      const report: HowDrawn | undefined = lookIsPlayed(type) ? alertReport(hash) : reports.find((r) => r.widget === item.key && r.hash === hash);
      const ms = report?.ms ?? looks.drawMs(hash);
      return {
        ...base,
        drawn: {
          hash,
          state: report?.state ?? "loading",
          ...(report?.why ? { why: report.why } : {}),
          ...(report?.file ? { file: report.file } : {}),
          ...(ms === undefined ? {} : { ms }),
          ...(report?.moves === undefined ? {} : { moves: report.moves }),
          ...(report?.cut === undefined ? {} : { cut: report.cut }),
          ...(report?.blank === undefined ? {} : { blank: report.blank }),
          ...(report?.readyMs === undefined ? {} : { readyMs: report.readyMs }),
          ...(report?.alerts === undefined ? {} : { alerts: report.alerts }),
        },
      };
    }),
  });

  function tell(): void {
    const next = state();
    const text = JSON.stringify(next);
    if (text === said) return;
    said = text;
    for (const listener of [...listeners]) listener(next);
  }

  return {
    show(params) {
      asked = params;
      refresh();
    },
    state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    changed() {
      // With no preview open there is only what is looked at out of sight.
      if (waiting || (asked.items.length === 0 && looks.toSee.next()?.turn === over?.turn)) return;
      waiting = true;
      // Once for everything that changes together, and after it has all been written.
      queueMicrotask(() => {
        waiting = false;
        refresh();
      });
    },
    heard(pages) {
      // The newest: one that is closing may still have its say.
      const status = pages.findLast((p) => !p.obs && p.lastStatus)?.lastStatus;
      reports = status?.looks ?? [];
      alertReports = status?.alertLooks?.looks ?? [];
      for (const { hash, state } of reports) if (state === "stuck") looks.neverDrawn(hash, null);
      for (const { hash, state, measured } of alertReports) {
        const as = measured?.alerts?.stuck ?? null;
        if (as !== null || state === "stuck") looks.neverDrawn(hash, as);
      }
      for (const { hash, ms } of [...reports, ...alertReports.map((r) => ({ hash: r.hash, ms: r.measured?.ms }))])
        if (ms !== undefined) looks.measured(hash, ms);
      looks.toSee.heard(pages.flatMap((p): LookOverReport[] => (!p.obs && p.lastStatus?.alertLooks?.over ? [p.lastStatus.alertLooks.over] : [])));
      tell();
    },
    document: (id, hash) => served.get(lookPath(id, hash))?.document ?? null,
    asset: (id, hash, file) => served.get(lookPath(id, hash))?.assets.get(file) ?? null,
  };
}
