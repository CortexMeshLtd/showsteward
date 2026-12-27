import type { AppContract, LookContent, LookDetail, LookPlace, LookType, OwnTheme, ThemeHtmlChange } from "@showsteward/protocol";
import type { IpcClient } from "../../ipc/index.js";

type Client = Pick<IpcClient<AppContract>, "request">;

/** Every widget of a kind, or every alert. */
export const every = (type: LookType): LookPlace => ({ kind: "type", type });

/** A theme of the streamer's own, a copy of the one in use at first, put on the overlay unless `use` is false. */
export async function wearOwnTheme(client: Client, name = "Creeper Cosy", use = true): Promise<OwnTheme> {
  const theme = await client.request("overlayThemes.create", { name, from: { kind: "built-in", id: "marquee" } });
  if (use) await client.request("overlayTheme.use", { theme: theme.id });
  return theme;
}

/** As the theme editor does it: types this HTML in one place, or `null` for none of its own, and saves the theme. */
export async function saveHtml(client: Client, theme: string, place: LookPlace, content: LookContent): Promise<LookDetail>;
export async function saveHtml(client: Client, theme: string, place: LookPlace, content: null): Promise<null>;
export async function saveHtml(client: Client, theme: string, place: LookPlace, content: LookContent | null): Promise<LookDetail | null> {
  const { look: there } = await client.request("widgetLooks.open", { theme, place });
  const now = (await client.request("overlayThemes.list", {})).themes.find((t) => t.id === theme)!;
  const { id, name, parts, picture, font } = now;
  const save = async (html: ThemeHtmlChange[]) => {
    const saved = await client.request("overlayThemes.save", { id, name, parts, picture, font, html });
    if (!saved.ok) throw new Error(saved.reason);
  };
  if (content === null) {
    await save([{ place, look: null, revision: there?.revision ?? null }]);
    return null;
  }
  const typed = there
    ? await client.request("widgetLooks.saveDraft", { id: there.id, revision: there.revision, content })
    : await client.request("widgetLooks.start", { theme, place, content });
  if (!typed.ok) throw new Error(typed.reason);
  const { look } = typed;
  await save([{ place, look: look.id, revision: look.revision, hash: look.check.hash }]);
  return client.request("widgetLooks.get", { id: look.id });
}
