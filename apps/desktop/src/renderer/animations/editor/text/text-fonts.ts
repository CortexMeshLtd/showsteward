/**
 * The fonts S-A10's menu offers, in three groups:
 *
 *   Built in           the fonts that ship with ShowSteward (BUILT_IN_FONTS, files in the media library)
 *   On this computer   read with the Local Font Access API (`queryLocalFonts`). The window process
 *                      grants that one permission to the app's own pages (window/policy.ts); where it
 *                      is not there or is refused, the group says so instead of guessing a list
 *   Yours              font files in the streamer's media library (`assets.list`); "Add a font…"
 *                      opens the file dialog for fonts and adds the file through `assets.import`
 *
 * Each is shown in its own face: a built-in or own font's file is loaded with the FontFace API under
 * the name the player gives it (fontFamilies), so the menu and the stage use the same face.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { BUILT_IN_FONTS, builtInFont, fontHasItalic, type Asset, type FontFaceRef } from "@showsteward/protocol";
import { fontFamilies } from "@showsteward/player";
import type { ShowStewardBridge } from "../../../../bridge/api.js";
import { assetFamily, localFamilies, sfntFamily, type LocalFace, type LocalFamily } from "./text-format.js";
import { faceKey, type FontChoice } from "./text-model.js";

export type SystemFonts = { kind: "loading" } | { kind: "ready"; families: readonly LocalFamily[] } | { kind: "unavailable"; reason: string };

type QueryLocalFonts = () => Promise<readonly LocalFace[]>;

/** The fonts on this computer, asked for once per window (the answer does not change while it is open). */
let systemCache: Promise<readonly LocalFamily[]> | null = null;

/** Why the list could not be read, in the streamer's words. */
function systemProblem(err: unknown): string {
  const name = err instanceof Error ? err.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "ShowSteward was not allowed to read the names of the fonts on this computer.";
  return "The fonts on this computer could not be listed.";
}

function querySystemFonts(): Promise<readonly LocalFamily[]> | null {
  const query = (globalThis as { queryLocalFonts?: QueryLocalFonts }).queryLocalFonts;
  if (typeof query !== "function") return null;
  if (!systemCache) {
    systemCache = query.call(globalThis).then((faces) =>
      localFamilies(
        faces.map((f) => ({
          family: String(f.family),
          style: String(f.style),
        })),
      ),
    );
    // A refusal is not remembered: opening the menu (a click) asks again.
    systemCache.catch(() => {
      systemCache = null;
    });
  }
  return systemCache;
}

/** The built-in fonts, as BUILT_IN_FONTS lists them. */
export function builtInChoices(): FontChoice[] {
  return BUILT_IN_FONTS.map((f) => {
    const face: FontFaceRef = {
      kind: "built-in",
      id: f.id as "bungee" | "nunito",
    };
    return {
      key: faceKey(face),
      face,
      label: f.family,
      group: "built-in",
      weights: f.weights,
      italic: f.italicAsset !== null,
    };
  });
}

export const systemChoice = (family: LocalFamily): FontChoice => {
  const face: FontFaceRef = { kind: "system", family: family.family };
  return {
    key: faceKey(face),
    face,
    label: family.family,
    group: "system",
    weights: family.weights.length > 0 ? family.weights : [400],
    italic: family.italic,
  };
};

/**
 * A font file of the streamer's own: one file, one weight as it is drawn. Called by the family the
 * file names itself by when that is known (UX-142: "Rocket", not "rocket-display-heavy"), else by
 * its file name; the file name is kept for the tooltip.
 */
export const assetChoice = (asset: Pick<Asset, "id" | "name">, family: string | null = null): FontChoice => {
  const name = family ?? assetFamily(asset.name);
  const face: FontFaceRef = {
    kind: "asset",
    asset: asset.id,
    family: name,
  };
  return {
    key: faceKey(face),
    face,
    label: name,
    group: "mine",
    weights: [400],
    italic: false,
    fileName: asset.name,
  };
};

/** Each own font file's own family name, read once per window (null: not a file whose name table can be read here). */
const families = new Map<string, Promise<string | null>>();

/** The family a font file of the streamer's own names itself by, read from the file the overlay server serves. */
function fileFamily(asset: Pick<Asset, "id" | "format">): Promise<string | null> {
  if (asset.format !== "ttf" && asset.format !== "otf") return Promise.resolve(null);
  let found = families.get(asset.id);
  if (!found) {
    found = fetch(`/assets/${encodeURIComponent(asset.id)}`)
      .then(async (res) => (res.ok ? sfntFamily(new Uint8Array(await res.arrayBuffer())) : null))
      .catch(() => null);
    families.set(asset.id, found);
  }
  return found;
}

/**
 * The choice for the face a layer has now, even when no list has it (a font on someone else's
 * computer, a file since removed): its weights are then not known, so the common ones are offered.
 */
export function choiceFor(face: FontFaceRef, lists: readonly (readonly FontChoice[])[]): FontChoice {
  const key = faceKey(face);
  for (const list of lists) {
    const found = list.find((c) => c.key === key);
    if (found) return found;
  }
  const label = face.kind === "built-in" ? (builtInFont(face.id)?.family ?? face.id) : face.family;
  return {
    key,
    face,
    label,
    group: face.kind === "built-in" ? "built-in" : face.kind === "system" ? "system" : "mine",
    weights: face.kind === "asset" ? [400] : [400, 700],
    italic: face.kind === "system" ? null : (fontHasItalic(face) ?? false),
  };
}

// ---------- showing a font in its own face ----------

const loaded = new Set<string>();

/** Loads a built-in or own font's file into this window under the name the player uses, so `fontFamilies(face)` shows it. */
export function loadFace(face: FontFaceRef): void {
  if (face.kind === "system" || typeof FontFace === "undefined") return;
  const font = face.kind === "built-in" ? builtInFont(face.id) : null;
  const asset = face.kind === "asset" ? face.asset : font?.asset;
  if (!asset || loaded.has(asset)) return;
  loaded.add(asset);
  const alias = face.kind === "asset" ? `ss-font-${face.asset}` : `ss-builtin-${face.id}`;
  const [low, high] = font?.weightRange ?? [400, 400];
  const descriptors = font ? { weight: low === high ? String(low) : `${low} ${high}`, style: "normal" } : {};
  const loading = new FontFace(alias, `url("/assets/${encodeURIComponent(asset)}")`, descriptors);
  document.fonts.add(loading);
  loading.load().catch(() => {
    // The name in the menu is then shown in the next font in its list, and the file is asked for
    // again the next time the menu shows it.
    loaded.delete(asset);
    document.fonts.delete(loading);
  });
}

/** The CSS font-family that shows a face, as the stage does. */
export const faceFamily = (face: FontFaceRef): string => fontFamilies(face);

// ---------- the hook ----------

export interface FontLists {
  readonly builtIn: readonly FontChoice[];
  readonly system: SystemFonts;
  readonly mine: readonly FontChoice[] | null;
  /** Asks for the computer's fonts again (after a refusal; from a click, which some browsers need). */
  readonly askSystem: () => void;
  /** "Add a font…": the file dialog, then the media library. The font added, or null. Notes say what happened to each file. */
  readonly add: () => Promise<FontChoice | null>;
  readonly adding: boolean;
  readonly notes: readonly string[];
}

export function useFontLists(bridge: ShowStewardBridge): FontLists {
  const builtIn = useMemo(builtInChoices, []);
  const [system, setSystem] = useState<SystemFonts>({ kind: "loading" });
  const [mine, setMine] = useState<readonly FontChoice[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [notes, setNotes] = useState<readonly string[]>([]);

  const askSystem = useCallback(() => {
    const asking = querySystemFonts();
    if (!asking) {
      setSystem({
        kind: "unavailable",
        reason: "This copy of ShowSteward cannot read the fonts on this computer.",
      });
      return;
    }
    asking.then(
      (families) => setSystem({ kind: "ready", families }),
      (err: unknown) => setSystem({ kind: "unavailable", reason: systemProblem(err) }),
    );
  }, []);

  const loadMine = useCallback(async (): Promise<readonly FontChoice[]> => {
    const list = await bridge.request("assets.list", { kind: "font" });
    const fonts = list.assets.filter((a) => a.kind === "font" && a.origin === "mine");
    const named = await Promise.all(fonts.map((a) => fileFamily(a)));
    const own = fonts.map((a, i) => assetChoice(a, named[i] ?? null));
    setMine(own);
    return own;
  }, [bridge]);

  useEffect(() => {
    askSystem();
    loadMine().catch(() => setMine([]));
  }, [askSystem, loadMine]);

  const add = useCallback(async (): Promise<FontChoice | null> => {
    if (adding) return null;
    setAdding(true);
    const said: string[] = [];
    let last: string | null = null;
    try {
      for (const file of await bridge.files.pick("font")) {
        try {
          const result = await bridge.request("assets.import", {
            path: file.path,
          });
          if (!result.added) said.push(`${file.name} was not added. ${result.reason}`);
          else if (result.asset.kind !== "font") said.push(`${file.name} was added to your media library, but it is not a font.`);
          else {
            last = result.asset.id;
            if (result.duplicate) said.push(`${file.name} was already in your media library, as "${result.asset.name}".`);
            else said.push(...result.warnings.map((w) => `${file.name}: ${w}`));
          }
        } catch (err) {
          said.push(`${file.name} was not added. ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      const own = await loadMine();
      return own.find((c) => c.face.kind === "asset" && c.face.asset === last) ?? null;
    } catch (err) {
      said.push(err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      setNotes(said);
      setAdding(false);
    }
  }, [adding, bridge, loadMine]);

  return { builtIn, system, mine, askSystem, add, adding, notes };
}
