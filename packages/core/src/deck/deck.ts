/**
 * The web deck's layouts (roadmap 11.5; S-22; protocol deck.ts): the settings area "deck", one
 * layout for phones and one for tablets, saved as the editor changes them. Paired devices read them
 * through the Remote API and are told at once when they change.
 */
import {
  deckButtonFor,
  deckDefaults,
  deckLayoutProblem,
  deckSettingsSchema,
  remoteAction,
  type DeckButton,
  type DeckForm,
  type DeckLayout,
  type DeckSettings,
  type RemoteTargetKind,
} from "@showsteward/protocol";
import { IpcMethodError } from "../ipc/index.js";
import { defineArea, type Settings } from "../settings/index.js";

export const deckArea = defineArea<DeckSettings>({
  name: "deck",
  version: 1,
  defaults: deckDefaults(),
  parse: (data) => deckSettingsSchema.parse(data),
});

export interface Deck {
  get(): DeckSettings;
  /**
   * Something a button can point at may have another name now, or the buttons are others. A button that was made with the
   * old name gets the new one; words the streamer wrote on it stay.
   */
  namesChanged(): Promise<void>;
  readonly handlers: {
    "deck.get": () => DeckSettings;
    "deck.set": (params: { form: DeckForm; layout: DeckLayout }) => Promise<DeckSettings>;
    "deck.reset": (params: { form: DeckForm }) => Promise<DeckSettings>;
  };
}

const withButtons = (layout: DeckLayout, each: (button: DeckButton) => DeckButton): DeckLayout => ({
  ...layout,
  pages: layout.pages.map((page) => ({ ...page, buttons: page.buttons.map((button) => button && each(button)) })),
});

export function createDeck({ settings, nameOf }: { settings: Settings; nameOf: (kind: RemoteTargetKind, id: string) => string | undefined }): Deck {
  const get = (): DeckSettings => settings.get(deckArea);
  /** What everything on a button was last called. */
  const names = new Map<string, string>();
  return {
    get,
    async namesChanged() {
      const renamed = new Map<string, { from: string; to: string }>();
      const { phone, tablet } = get();
      for (const { action, input } of [...phone.pages, ...tablet.pages].flatMap(({ buttons }) => buttons.filter((one) => one !== null))) {
        const kind = remoteAction(action)?.target;
        if (!kind || !input.target) continue;
        const thing = `${kind}:${input.target}`;
        const to = nameOf(kind, input.target);
        if (to === undefined) continue;
        const from = names.get(thing);
        names.set(thing, to);
        if (from !== undefined && from !== to) renamed.set(thing, { from, to });
      }
      if (renamed.size === 0) return;
      const called = (button: DeckButton): DeckButton => {
        const { action, input } = button;
        const name = renamed.get(`${remoteAction(action)?.target}:${input.target}`);
        if (!name || button.label !== deckButtonFor(action, input, name.from).label) return button;
        return { ...button, label: deckButtonFor(action, input, name.to).label };
      };
      await settings.update(deckArea, (s) => ({ ...s, phone: withButtons(s.phone, called), tablet: withButtons(s.tablet, called) }));
    },
    handlers: {
      "deck.get": get,
      "deck.set": async ({ form, layout }) => {
        const problem = deckLayoutProblem(form, layout);
        if (problem) throw new IpcMethodError("bad_request", problem);
        await settings.update(deckArea, (s) => ({ ...s, [form]: layout }));
        return get();
      },
      "deck.reset": async ({ form }) => {
        await settings.update(deckArea, (s) => ({ ...s, [form]: deckDefaults()[form] }));
        return get();
      },
    },
  };
}
