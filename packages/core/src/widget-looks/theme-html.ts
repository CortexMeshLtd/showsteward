/**
 * Decision 76: a theme's HTML, changed with the theme: its Save, a copy of it, "Don't save" and its deletion. Which looks a
 * theme names is the theme's (../overlay/own-themes.ts), and what is in them is here, so each change is worked out for both
 * and made in one step or not at all (../settings/together.ts).
 *
 * - `save` is the one way the streamer's own HTML gets on stream. Every place it names is checked first: that it is still
 *   what was seen (revision and hash), looked at, passes the checks, and could be drawn. One that isn't refuses the whole Save.
 * - It also tidies up: HTML of a widget, an alert or a variation that has gone is dropped with it, and so is any that was
 *   started and never came to anything.
 */
import {
  LOOK_LIMITS,
  lookPlaceKey,
  lookPlaceType,
  looksOfTheme,
  withLookAt,
  type LookPlace,
  type SavedLook,
  type ThemeHtml,
  type ThemeHtmlChange,
} from "@showsteward/protocol";
import type { AssetStore } from "../assets/index.js";
import { lookHash } from "../look-files/index.js";
import { OwnThemeError, type ThemeHtmlStore } from "../overlay/index.js";
import type { Clock, Logger } from "../ports/index.js";
import { areaChange, type AreaChange, type Settings } from "../settings/index.js";
import { widgetLooksArea } from "./area.js";
import { currentVersion, freeLookId, FULL, isNamed, lookAt, namedLook, newLook, versionOf, withNextVersion } from "./looks.js";
import type { WidgetLooks } from "./widget-looks.js";

export interface ThemeHtmlDeps {
  settings: Settings;
  looks: Pick<WidgetLooks, "check" | "undrawable" | "isThere" | "nameOf">;
  assets: Pick<AssetStore, "remove">;
  clock: Clock;
  logger: Logger;
  newId?: () => string;
}

const filesOf = (looks: readonly SavedLook[]): string[] => [
  ...new Set(looks.flatMap((l) => [...l.versions, ...(l.draft ? [l.draft] : [])].flatMap((v) => v.files.map((f) => f.asset)))),
];

export function createThemeHtml(deps: ThemeHtmlDeps): ThemeHtmlStore {
  const { settings, looks } = deps;
  const log = deps.logger.child("theme-html");
  const all = (): readonly SavedLook[] => settings.get(widgetLooksArea).looks;
  const put = (list: readonly SavedLook[]): AreaChange => areaChange(widgetLooksArea, () => ({ looks: [...list] }));

  /** The media library keeps whatever is used anywhere else, and what the streamer added themselves. */
  async function dropFiles(ids: readonly string[]): Promise<void> {
    for (const id of ids)
      await deps.assets
        .remove(id, { onlyForTheme: true })
        .catch((err: unknown) => log.warn("could not delete a file of a theme's HTML", { asset: id, error: err instanceof Error ? err.message : String(err) }));
  }

  /** Nothing of this Save is made, and why, by the name of the widget or alert it is about. */
  function refuse(place: LookPlace, why: OwnThemeError["why"], says: (name: string) => string): never {
    throw new OwnThemeError(`${says(looks.nameOf(place))} Nothing was saved.`, why, place);
  }
  const elsewhere = (name: string): string => `The HTML for ${name} was changed somewhere else. Look at it as it is now, then save again.`;

  /** A place's look as this Save leaves it. */
  function used(change: Extract<ThemeHtmlChange, { look: string }>, look: SavedLook | undefined): SavedLook {
    const { place } = change;
    if (look?.id !== change.look) return refuse(place, "gone", (name) => `The HTML for ${name} isn't there any more. Open it again.`);
    if (look.held) return refuse(place, "held", (name) => `The HTML for ${name} came from a file or a backup. Look at it first.`);
    const type = lookPlaceType(place);
    const { draft } = look;
    const content = draft ?? currentVersion(look);
    const hash = lookHash(type, content);
    if (look.revision !== change.revision || hash !== change.hash) return refuse(place, "stale", elsewhere);
    const { ok, problems } = looks.check(type, content, draft === null);
    if (!ok) {
      const first = problems.find((p) => p.severity === "error");
      const where = first ? `, line ${first.line} of its ${first.where.toUpperCase()}: ${first.text}` : ".";
      return refuse(place, "problems", (name) => `There is something to put right in the HTML for ${name}${where}`);
    }
    const undrawable = looks.undrawable(hash);
    if (undrawable !== null) return refuse(place, "problems", (name) => `There is something to put right in the HTML for ${name}. ${undrawable}`);
    return draft ? { ...withNextVersion(look, draft, { by: draft.by, from: draft.from, at: deps.clock.now().getTime() }), draft: null } : look;
  }

  return {
    save(theme, changes) {
      const before = all();
      let list = [...before];
      // First what it names and hasn't got, or for something that has gone.
      const kept = (names: Readonly<Record<string, string>> | undefined): Record<string, string> =>
        Object.fromEntries(
          Object.entries(names ?? {}).filter(([, id]) => {
            const look = before.find((l) => l.id === id);
            return look !== undefined && isNamed(look, theme) && looks.isThere(look.home.place);
          }),
        );
      let html: ThemeHtml = { looks: kept(theme.looks), ones: { widgets: kept(theme.ones?.widgets), alerts: kept(theme.ones?.alerts) } };
      for (const change of changes) {
        const { place } = change;
        // Its widget or alert went while the editor was open: there is nothing to save it for.
        if (!looks.isThere(place)) continue;
        const look = lookAt(list, { theme: theme.id, place });
        if (change.look === null) {
          if (look && look.revision !== change.revision && (change.revision !== null || isNamed(look, theme))) refuse(place, "stale", elsewhere);
          list = list.filter((l) => l !== look);
          html = withLookAt(html, place, null);
        } else {
          const next = used(change, look);
          list = list.map((l) => (l === look ? next : l));
          html = withLookAt(html, place, next.id);
        }
      }
      const names = new Set(looksOfTheme(html));
      list = list.filter((l) => l.home.theme !== theme.id || names.has(l.id) || (l.draft !== null && looks.isThere(l.home.place)));
      const same = list.length === before.length && list.every((l, i) => l === before[i]);
      return { html, change: same ? null : put(list) };
    },

    copy(from, theme) {
      const now = deps.clock.now().getTime();
      const list = all();
      const added: SavedLook[] = [];
      let html: ThemeHtml = {};
      for (const look of list) {
        const { place } = look.home;
        if (namedLook(from, place, list) !== look || !looks.isThere(place)) continue;
        const version = currentVersion(look);
        const id = freeLookId([...list, ...added], deps.newId);
        const copied = versionOf(look.type, version, { number: 1, by: version.by, from: `From ${from.name}`, at: now });
        added.push(newLook(id, { theme, place }, [copied], { held: look.held }));
        html = withLookAt(html, place, id);
      }
      if (list.length + added.length > LOOK_LIMITS.looks) throw new OwnThemeError(FULL, "full");
      return { html, change: added.length > 0 ? put([...added, ...list]) : null };
    },

    without(theme) {
      const gone = all().filter((l) => l.home.theme === theme);
      return {
        change: gone.length > 0 ? put(all().filter((l) => l.home.theme !== theme)) : null,
        dropFiles: () => dropFiles(filesOf(gone)),
      };
    },

    async discard(theme) {
      const changed: SavedLook[] = [];
      const list = all().flatMap((look) => {
        if (look.home.theme !== theme.id) return [look];
        const saved = isNamed(look, theme);
        if (saved && look.draft === null) return [look];
        changed.push(look);
        return saved ? [{ ...look, draft: null, revision: look.revision + 1 }] : [];
      });
      if (changed.length === 0) return;
      await settings.set(widgetLooksArea, { looks: list });
      await dropFiles(filesOf(changed));
      log.info("a theme's unsaved HTML was dropped", { theme: theme.id, places: changed.map((l) => lookPlaceKey(l.home.place)) });
    },
  };
}
