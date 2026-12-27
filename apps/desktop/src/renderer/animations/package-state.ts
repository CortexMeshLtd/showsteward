/**
 * What passes between the library and the package screens while the window is open: the file last
 * chosen with "Import" (the open dialog's answer, which the route cannot carry), and the tab the
 * library opens on: after an import or "Duplicate and edit", "Mine", where the animation went;
 * otherwise the one it was last on.
 *
 * Also where the editor's Done goes (studio-routes.ts editorReturnAfter): the Studio window tells
 * this every route change (`noteRouteChange`), and Done asks `leaveEditor`.
 */
import type { AnimationGroup } from "@showsteward/protocol";
import type { PackageOpened } from "../../bridge/packages-api.js";
import { editorDoneRoute, editorReturnAfter, LIBRARY_ROUTE, type EditorReturn } from "../studio/studio-routes.js";
import { setRouteOf } from "./sets-format.js";

let opened: PackageOpened | null = null;
let nextTab: AnimationGroup | null = null;
/** The tab the library was last on, so it opens there again after the editor (S-A05 Done) or another screen. */
let lastTab: AnimationGroup | null = null;

export const openedPackage = (): PackageOpened | null => opened;

export function setOpenedPackage(next: PackageOpened | null): void {
  opened = next;
}

/** The library opens on this tab next time, once. */
export function openLibraryOn(tab: AnimationGroup): void {
  nextTab = tab;
}

export function takeLibraryTab(): AnimationGroup | null {
  const tab = nextTab ?? lastTab;
  nextTab = null;
  return tab;
}

/** The library is on this tab now. */
export function rememberLibraryTab(tab: AnimationGroup): void {
  lastTab = tab;
}

let editorReturn: EditorReturn | null = null;
/** A route the window process asked for (another window's "Edit in Animation Studio"): it did not come from this window's page. */
let outside: string | null = null;
/** The animation Done just left, for the set page to show its card. */
let edited: string | null = null;

/** The window process is about to show this route. */
export function arriveFromOutside(route: string): void {
  outside = route;
}

/** The route went from `from` to `next` (a hashchange). `useFrom` is where S-A11 goes back to. */
export function noteRouteChange(from: string, next: string, useFrom: string | null): void {
  const fromOutside = outside === next;
  outside = null;
  editorReturn = editorReturnAfter(editorReturn, fromOutside ? null : from, next, useFrom);
}

/** Where Done in the editor of `id` will go (for the breadcrumb). */
export function editorReturnRoute(id: string, setExists: (set: string) => boolean): string {
  return editorDoneRoute(editorReturn, id, setExists);
}

/** Done in the editor of `id`: back where it was opened from (the library on Mine after a copy or a new one). */
export function leaveEditor(id: string, setExists: (set: string) => boolean): void {
  const to = editorDoneRoute(editorReturn, id, setExists);
  if (to === LIBRARY_ROUTE && editorReturn?.forId === id) {
    // After a copy or a new one, Mine; when the set it came from has gone, the sets tab, as Delete set does.
    if (editorReturn.mine) openLibraryOn("mine");
    else if (setRouteOf(editorReturn.to) !== null) openLibraryOn("alert-sets");
  }
  edited = setRouteOf(to) !== null ? id : null;
  location.hash = to;
}

/** The animation whose editor the set page was just returned to from, once. */
export function takeEditedCard(): string | null {
  const id = edited;
  edited = null;
  return id;
}
