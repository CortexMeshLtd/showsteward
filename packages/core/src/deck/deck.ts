/**
 * The web deck's layouts (roadmap 11.5; S-22; protocol deck.ts): the settings area "deck", one
 * layout for phones and one for tablets, saved as the editor changes them. Paired devices read them
 * through the Remote API and are told at once when they change.
 */
import { deckDefaults, deckLayoutProblem, deckSettingsSchema, type DeckForm, type DeckLayout, type DeckSettings } from "@showsteward/protocol";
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
  readonly handlers: {
    "deck.get": () => DeckSettings;
    "deck.set": (params: { form: DeckForm; layout: DeckLayout }) => Promise<DeckSettings>;
    "deck.reset": (params: { form: DeckForm }) => Promise<DeckSettings>;
  };
}

export function createDeck({ settings }: { settings: Settings }): Deck {
  const get = (): DeckSettings => settings.get(deckArea);
  return {
    get,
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
