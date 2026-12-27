/**
 * The closed frame a widget's own look is drawn in (decision 72): `/look/<id>/<hash>/` is the frame's document, and the
 * look's pictures and fonts are beside it. This policy, with the sandbox, is what keeps the stream safe whatever a look
 * holds; the checker (../look-files/check.ts) only says early what will not work.
 *
 * - `sandbox allow-scripts`, here and on the frame: it has no origin of its own, so the overlay page round it, its feed and
 *   anything stored are out of reach. OBS puts `window.obsstudio` in every frame, this one too, so no script of the
 *   author's may ever run, and ShowSteward's own takes it away before anything else.
 * - One script by its exact address, the frame's own (LOOK_SCRIPT). No inline ones, no handlers, no eval.
 * - Pictures and fonts from this look's own folder only. Nothing else may be loaded, connected to, framed or sent.
 * - A look with a chat message in it (the chat and the chat highlight) and a now playing one may show `blob:` pictures as well
 *   (lookHasPictures), which come from no address: Twitch's emotes and badges, and a track's cover, whose bytes the overlay
 *   page hands in through the port. Only ShowSteward's script can make one, and only inside this one frame.
 * - Only the overlay page may hold it, and that page's own policy (pageCsp) lets a frame go nowhere but here.
 *
 * The look is in the document as data, not as HTML: the frame's script builds it, leaving out what may not be in one.
 */
import {
  LOOK_FILE_NAME,
  LOOK_MOUNT,
  LOOK_SCRIPT,
  lookHashSchema,
  lookHasPictures,
  lookIdSchema,
  lookPath,
  type LookDocument,
  type LookType,
} from "@showsteward/protocol";
import { OVERLAY_HOST } from "./access.js";
import type { AssetFile } from "./http.js";
import { OVERLAY_PAGE_MOUNT, type Route } from "./routes.js";

/** Where looks come from: only versions that pass the checks (WidgetLooks). */
export interface LookSource {
  document(id: string, hash: string): LookDocument | null;
  file(id: string, hash: string, name: string): Promise<AssetFile | null>;
}

export interface LookTarget {
  readonly id: string;
  readonly hash: string;
  /** Null: the document. */
  readonly file: string | null;
}

/** What `/look/…` asks for; null for anything that isn't a look's document or one of its files. */
export function lookTarget(route: Route): LookTarget | null {
  if (route.kind !== "file" || route.mount !== LOOK_MOUNT) return null;
  const [id = "", hash = "", file, more] = route.segments;
  if (more !== undefined || route.directory === (file !== undefined) || !lookIdSchema.safeParse(id).success || !lookHashSchema.safeParse(hash).success)
    return null;
  return file === undefined ? { id, hash, file: null } : LOOK_FILE_NAME.test(file) ? { id, hash, file } : null;
}

/** A frame without an origin asks for a font with `Origin: null` (pictures send none). Only for this exact kind of file. */
export const isLookFont = (target: LookTarget | null): boolean => /\.(?:ttf|otf|woff2)$/.test(target?.file ?? "");

/** The one script a look's frame loads (lookHtml), from the overlay page's folder. */
export const isLookScript = (route: Route): boolean =>
  route.kind === "file" && route.mount === OVERLAY_PAGE_MOUNT && !route.directory && route.segments.length === 1 && route.segments[0] === LOOK_SCRIPT;

const bothNames = (port: number, path: string): string => `http://${OVERLAY_HOST}:${port}${path} http://localhost:${port}${path}`;

/** For the overlay page: the only place a frame in it may go. */
export const lookFrameSource = (port: number): string => `frame-src ${bothNames(port, `/${LOOK_MOUNT}/`)}`;

export function lookCsp(port: number, { id, hash }: LookTarget, type?: LookType): string {
  const own = bothNames(port, lookPath(id, hash));
  return [
    "default-src 'none'",
    `script-src ${bothNames(port, `/${OVERLAY_PAGE_MOUNT}/${LOOK_SCRIPT}`)}`,
    "script-src-attr 'none'",
    "style-src 'unsafe-inline'",
    `img-src ${own}${type && lookHasPictures(type) ? " blob:" : ""}`,
    `font-src ${own}`,
    "connect-src 'none'",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    `frame-ancestors ${bothNames(port, "")}`,
    "sandbox allow-scripts",
  ].join("; ");
}

/** The look as data: with every "<" written as an escape, nothing in it can end the block it is in. */
export function lookHtml(look: LookDocument): string {
  const data = JSON.stringify(look).replaceAll("<", "\\u003c");
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<title>Widget look</title>
<script src="/${OVERLAY_PAGE_MOUNT}/${LOOK_SCRIPT}"></script>
</head>
<body>
<script type="application/json" id="look">${data}</script>
</body>
</html>
`;
}
