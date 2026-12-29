/**
 * The addresses of the animations, the media library and what they were before decision 92 (docs/v2/screens). Pure and light: the
 * title bar and every page with a link to one use it.
 *
 *   #overlay-themes/animations                        the folders (S-O85); /import a package (S-A14)
 *   #overlay-themes/animations/base                   the Base folder (S-O86)
 *   #overlay-themes/animations/base/<animation>       one animation: its HTML (S-O87) or its video (S-O88); then /versions
 *                                                     and /export (S-A13)
 *   #overlay-themes/<theme>/animations/<animation>    the same for one kept with a theme. A theme's own folder is a tab of the
 *                                                     theme, which the theme's pages draw
 *   #overlay-themes/files                             Your files, the third tab of Themes (S-A03); /add what is being added (S-A04)
 */
import { BASE_FOLDER, type AnimationEntry } from "@showsteward/protocol";

const THEMES = "#overlay-themes";
export const ANIMATIONS_ROUTE = `${THEMES}/animations`;
export const BASE_ROUTE = `${ANIMATIONS_ROUTE}/${BASE_FOLDER}`;
export const IMPORT_ROUTE = `${ANIMATIONS_ROUTE}/import`;
export const FILES_ROUTE = `${THEMES}/files`;
export const ADDING_FILES_ROUTE = `${FILES_ROUTE}/add`;

export const folderRoute = (folder: string): string => (folder === BASE_FOLDER ? BASE_ROUTE : `${THEMES}/${folder}/animations`);

const SUBS = ["versions", "export"] as const;
export type AnimationSub = (typeof SUBS)[number];
export const animationRoute = ({ id, folder }: Pick<AnimationEntry, "id" | "folder">, sub: AnimationSub | null = null): string =>
  [folderRoute(folder), id, sub].filter(Boolean).join("/");
/** Where one is when only its id is known: its page finds its folder. */
export const animationRouteById = (id: string): string => `${BASE_ROUTE}/${id}`;

export type AnimationPage =
  | { readonly page: "folders" | "folder" | "files" | "files-add" }
  /** `given`: a file opened from the computer, which is already read. */
  | { readonly page: "import"; readonly given: boolean }
  | { readonly page: "animation"; readonly folder: string; readonly id: string; readonly sub: AnimationSub | null };

const isId = (id: string | undefined): id is string => id !== undefined && /^[a-z0-9][a-z0-9-]{0,63}$/.test(id);

/** Which of these pages an address opens; null for the other pages of Themes. */
export function animationPageOf(hash: string): AnimationPage | null {
  const [root, first, ...rest] = hash.split("/").filter((part, i) => i === 0 || part !== "");
  if (root !== THEMES || first === undefined) return null;
  const one = (folder: string, [id, sub, ...more]: readonly string[]): AnimationPage | null => {
    const page = SUBS.find((s) => s === sub) ?? null;
    return isId(id) && more.length === 0 && (sub === undefined || page) ? { page: "animation", folder, id, sub: page } : null;
  };
  if (first === "files") return { page: rest[0] === "add" ? "files-add" : "files" };
  if (first === "animations") {
    if (rest[0] === "import") return { page: "import", given: rest[1] === "opened" };
    if (rest[0] !== BASE_FOLDER) return { page: "folders" };
    return rest.length === 1 ? { page: "folder" } : (one(BASE_FOLDER, rest.slice(1)) ?? { page: "folder" });
  }
  return rest[0] === "animations" && rest.length > 1 ? one(first, rest.slice(1)) : null;
}

/** The address now of one from Animation Studio, which decision 92 took apart; null for any other. */
export function movedAnimationRoute(hash: string): string | null {
  const [root, first, second] = hash.split("/");
  if (root !== "#animations") return null;
  switch (first) {
    case undefined:
    case "":
      return ANIMATIONS_ROUTE;
    case "assets":
      return second === "add" ? ADDING_FILES_ROUTE : FILES_ROUTE;
    case "import":
      return second === "opened" ? `${IMPORT_ROUTE}/opened` : IMPORT_ROUTE;
    case "new":
    case "new-set":
    case "set":
      return ANIMATIONS_ROUTE;
    default:
      if (!isId(first)) return ANIMATIONS_ROUTE;
      return second === "export" ? `${animationRouteById(first)}/export` : animationRouteById(first);
  }
}

/** The title bar's words after "Studio · "; null for any other page. */
export function animationTitle(hash: string, nameOf: (id: string) => string | undefined): string | null {
  const at = animationPageOf(hash);
  switch (at?.page) {
    case undefined:
      return null;
    case "folders":
      return "Animations";
    case "folder":
      return "Base animations";
    case "files":
      return "Your files";
    case "files-add":
      return "Add files";
    case "import":
      return "Import an animation";
    case "animation":
      return [nameOf(at.id) ?? "Animation", at.sub === "export" && "Export", at.sub === "versions" && "Versions"].filter(Boolean).join(" · ");
  }
}
