/**
 * D-23 Stream info (decision record 38), the words and checks: the title's count, tags as Twitch
 * takes them, the language list, and what Save sends. Pure, so it is tested on its own.
 */
import {
  CONTENT_LABEL_IDS,
  STREAM_INFO_LIMITS,
  STREAM_LANGUAGES,
  type ContentLabelId,
  type StreamCategory,
  type StreamInfo,
  type StreamInfoSaveParams,
} from "@showsteward/protocol";

const L = STREAM_INFO_LIMITS;

/** What the dialog holds while it is open. */
export interface StreamInfoDraft {
  title: string;
  category: StreamCategory | null;
  language: string;
  tags: string[];
  labels: Record<ContentLabelId, boolean>;
  brandedContent: boolean;
}

export function draftOf(info: StreamInfo): StreamInfoDraft {
  const labels = Object.fromEntries(CONTENT_LABEL_IDS.map((id) => [id, info.labels[id] === true])) as Record<ContentLabelId, boolean>;
  return { title: info.title, category: info.category, language: info.language, tags: [...info.tags], labels, brandedContent: info.brandedContent };
}

/** "48 of 140 characters", counted as Twitch counts them (by character, not by UTF-16 unit). */
export function titleCount(title: string): { text: string; over: boolean } {
  const n = [...title].length;
  return { text: `${n} of ${L.maxTitle} characters`, over: n > L.maxTitle };
}

/** The title is one line on Twitch (UX-048): a line break pasted into its box becomes a space. */
export const oneLine = (text: string): string => text.replace(/\r\n|\r|\n/g, " ");

/** The languages to offer: Twitch's common ones, plus the channel's own when it is another. */
export function languageChoices(current: string): { code: string; name: string }[] {
  if (!current || STREAM_LANGUAGES.some((l) => l.code === current)) return [...STREAM_LANGUAGES];
  return [...STREAM_LANGUAGES, { code: current, name: current.toUpperCase() }];
}

/** Adds a tag typed in "Add tag": letters and digits only, up to 25 characters and 10 tags, no repeats. */
export function addTag(tags: readonly string[], typed: string): { tags: string[] } | { problem: string } {
  const text = typed.trim();
  if (!text) return { problem: "Type the tag first." };
  if (!/^[\p{L}\p{N}]+$/u.test(text)) return { problem: "A tag is letters and digits only, with no spaces or symbols." };
  if ([...text].length > L.maxTagLength) return { problem: `A tag can be up to ${L.maxTagLength} characters.` };
  if (tags.some((t) => t.toLowerCase() === text.toLowerCase())) return { problem: `"${text}" is already a tag.` };
  if (tags.length >= L.maxTags) return { problem: `Twitch allows up to ${L.maxTags} tags.` };
  return { tags: [...tags, text] };
}

/** A problem to show before anything is sent, or null. */
export function draftProblem(draft: StreamInfoDraft): string | null {
  const title = draft.title.trim();
  if (!title) return "The title cannot be empty.";
  if (titleCount(title).over) return `That title is longer than Twitch allows (${L.maxTitle} characters).`;
  return null;
}

const sameName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The category the words in the box stand for: the one chosen, none when the box is empty, or "ask": Twitch has to be asked. */
export function typedCategory(words: string, chosen: StreamCategory | null): StreamCategory | null | "ask" {
  if (words.trim() === "") return null;
  return chosen && sameName(words, chosen.name) ? chosen : "ask";
}

/** The one of Twitch's matches with exactly the name typed, or null. */
export const exactCategory = (words: string, found: readonly StreamCategory[]): StreamCategory | null => found.find((c) => sameName(c.name, words)) ?? null;

/** Save sends everything at once, as the mock-up says. */
export function saveParams(draft: StreamInfoDraft): StreamInfoSaveParams {
  return {
    title: draft.title.trim(),
    categoryId: draft.category?.id ?? "",
    language: draft.language,
    tags: [...draft.tags],
    labels: { ...draft.labels },
    brandedContent: draft.brandedContent,
  };
}
