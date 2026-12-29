/** What a saved look says of itself and which one a theme has where, pure but for new ids (decisions 72 and 76). */
import { randomBytes } from "node:crypto";
import {
  isLookWidgetType,
  LOOK_LIMITS,
  LOOKS_ON_STAGES,
  lookHomeKey,
  lookNamedAt,
  lookPlaceType,
  WIDGET_TYPES,
  type LookContent,
  type LookDocument,
  type LookHome,
  type LookPlace,
  type LookType,
  type LookVersion,
  type LookWidgetType,
  type OwnTheme,
  type PlayerWidget,
  type SavedLook,
} from "@showsteward/protocol";
import { lookHash } from "../look-files/index.js";

/** The version used on stream: the last. */
export const currentVersion = (look: Pick<SavedLook, "versions">): LookVersion => look.versions.at(-1)!;

/** What is in a look and nothing else, for keeping. Only one for alerts has a way in and out of its own. */
export const contentFor = (type: LookType, { html, css, files, ownWay }: LookContent): LookContent => ({
  html,
  css,
  files,
  ...(type === "alert" && ownWay ? { ownWay: { inMs: ownWay.inMs, outMs: ownWay.outMs } } : {}),
});

/** What the HTML of a kind is called: "Goal bar". Alerts, a sound's small alert, a name tag and a replay are no widgets. */
export const lookKindName = (type: LookType): string => (isLookWidgetType(type) ? WIDGET_TYPES[type].name : LOOKS_ON_STAGES[type]);
/** "a goal bar", "alerts": what the HTML is for. */
export function whatFor(type: LookType): string {
  if (type === "alert") return "alerts";
  const name = lookKindName(type).toLowerCase();
  return `${/^[aeiou]/.test(name) ? "an" : "a"} ${name}`;
}

type Stage = Pick<PlayerWidget, "props">;
const laneOf = ({ props }: Stage): unknown => props.lane ?? "alerts";
/**
 * The kinds the stages draw besides alerts: which stages each is on, and what the page is told its look as (WIDGET_TYPES
 * "animation-stage"). Every stage of animations has name tags; only that of effects has a replay (O-14).
 */
export const ON_STAGES = {
  "sound-alert": { as: "soundLook", on: (stage: Stage) => laneOf(stage) === "alerts" },
  "name-tag": { as: "tagLook", on: () => true },
  replay: { as: "replayLook", on: (stage: Stage) => laneOf(stage) === "effects" },
} as const satisfies Record<Exclude<LookType, LookWidgetType | "alert">, { readonly as: string; readonly on: (stage: Stage) => boolean }>;
export type StageLookType = keyof typeof ON_STAGES;
export const STAGE_LOOK_TYPES = Object.keys(ON_STAGES) as StageLookType[];
export const isStageLookType = (type: string): type is StageLookType => Object.hasOwn(ON_STAGES, type);

/** The kind of look a widget of this type can have; null for one that can have none. */
export const lookTypeOf = (widgetType: string): LookWidgetType | null => (isLookWidgetType(widgetType) ? widgetType : null);

/** What the closed frame is sent. A file it has and doesn't use can't keep it from being drawn. */
export const lookDocument = (type: LookType, { html, css, files, ownWay }: LookContent): LookDocument => ({
  type,
  html,
  css,
  ...(ownWay ? { ownWay } : {}),
  files: files.map((f) => f.name).filter((name) => html.includes(name) || css.includes(name)),
});

/** One version, called by what is in it. `from`: where it started, in words. */
export const versionOf = (type: LookType, content: LookContent, more: Pick<LookVersion, "number" | "by" | "from" | "at">): LookVersion => ({
  ...contentFor(type, content),
  number: more.number,
  hash: lookHash(type, content),
  by: more.by,
  from: more.from?.slice(0, 120) ?? null,
  at: more.at,
});

/** With this as the version used. The draft stays as it is. */
export function withNextVersion(look: SavedLook, content: LookContent, { by, from, at }: Pick<LookVersion, "by" | "from" | "at">): SavedLook {
  const last = currentVersion(look);
  // Every version is newer than the one before it, also after the clock went back.
  const version = versionOf(look.type, content, { number: last.number + 1, by, from, at: Math.max(at, last.at + 1) });
  return { ...look, versions: [...look.versions, version].slice(-LOOK_LIMITS.versions), stopped: null, revision: look.revision + 1 };
}

export function newLook(id: string, home: LookHome, versions: LookVersion[], more: Partial<Pick<SavedLook, "draft" | "held">> = {}): SavedLook {
  return { id, home, type: lookPlaceType(home.place), revision: 1, versions, draft: null, held: false, stopped: null, created: versions.at(-1)!.at, ...more };
}

export function freeLookId(taken: readonly SavedLook[], newId: () => string = () => `look-${randomBytes(6).toString("hex")}`): string {
  for (;;) {
    const id = newId();
    if (!taken.some((l) => l.id === id)) return id;
  }
}

export const lookAt = (looks: readonly SavedLook[], home: LookHome): SavedLook | undefined => {
  const key = lookHomeKey(home);
  return looks.find((l) => l.home.theme === home.theme && lookHomeKey(l.home) === key);
};

/** The look a theme has in this place: the one it names, if that is really this place's. */
export function namedLook(theme: OwnTheme, place: LookPlace, looks: readonly SavedLook[]): SavedLook | undefined {
  const id = lookNamedAt(theme, place);
  const look = id === undefined ? undefined : looks.find((l) => l.id === id);
  return look && lookHomeKey(look.home) === lookHomeKey({ theme: theme.id, place }) ? look : undefined;
}
export const isNamed = (look: SavedLook, theme: OwnTheme): boolean => namedLook(theme, look.home.place, [look]) !== undefined;

/** Too many, in words. */
export const FULL = `You can keep HTML for up to ${LOOK_LIMITS.looks} widgets and alerts, over all your themes. Put some back to the built-in one, or delete a theme.`;
