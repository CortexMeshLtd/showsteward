/** The app's contract, one subject: looks AI assistants suggest (decision 72; S-O36, S-O37). Joined in app-contract.ts. */
import { z } from "zod";
import { defineMethod, defineTopic } from "../contract.js";
import {
  lookSuggestionAnswerParamsSchema,
  lookSuggestionGetResultSchema,
  lookSuggestionKeepParamsSchema,
  lookSuggestionResultSchema,
  lookSuggestionsStateSchema,
  lookSuggestionTargetSchema,
  lookSuggestionTurnDownParamsSchema,
  lookSuggestionTurnDownResultSchema,
} from "../look-suggestions.js";

/** The streamer's answers, from the app's own windows only: no assistant's tool reaches these (assistants/rule-guard.ts). */
export const lookSuggestionsMethods = {
  /** What waits. The same as `lookSuggestions.state`. */
  "lookSuggestions.list": defineMethod({ params: z.object({}), result: lookSuggestionsStateSchema }),
  /** One, with its HTML and CSS and what it would change. */
  "lookSuggestions.get": defineMethod({ params: lookSuggestionTargetSchema, result: lookSuggestionGetResultSchema }),
  /** "Use on stream": the next version of the place's HTML, by the assistant, or its first. The theme names it from then on. */
  "lookSuggestions.use": defineMethod({ params: lookSuggestionAnswerParamsSchema, result: lookSuggestionResultSchema }),
  /** Kept as the place's draft, for the theme's page. Nothing on stream changes. */
  "lookSuggestions.keep": defineMethod({ params: lookSuggestionKeepParamsSchema, result: lookSuggestionResultSchema }),
  /** "Don't use it". Nothing changes; the assistant is told when it next asks. */
  "lookSuggestions.turnDown": defineMethod({ params: lookSuggestionTurnDownParamsSchema, result: lookSuggestionTurnDownResultSchema }),
};

export const lookSuggestionsTopics = {
  /** What waits for the streamer, after any change; the current state arrives first on subscribe. */
  "lookSuggestions.state": defineTopic({ payload: lookSuggestionsStateSchema }),
};
