/** The path of an animation's pages, for their Back bar: Themes, then the folder, then what is under it. */
import { BASE_FOLDER } from "@showsteward/protocol";
import type { Crumb } from "@showsteward/ui";
import { studioCrumbs } from "../studio/studio-routes.js";
import { ANIMATIONS_ROUTE, folderRoute } from "./animation-routes.js";

export const animationsCrumbs = (...below: readonly Crumb[]): Crumb[] =>
  studioCrumbs("overlay-themes", { label: "Animations", href: ANIMATIONS_ROUTE }, ...below);

/** `name`: the folder's, when it is a theme's. */
export const folderCrumbs = (folder: string, name: string | undefined, ...below: readonly Crumb[]): Crumb[] =>
  folder === BASE_FOLDER
    ? animationsCrumbs({ label: "Base animations", href: folderRoute(folder) }, ...below)
    : studioCrumbs("overlay-themes", { label: name ?? "Theme", href: folderRoute(folder), asWritten: true }, ...below);
