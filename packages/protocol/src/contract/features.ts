/** The app's contract, one subject: decision 85, which pages are in the Studio's menu (W-29, S-65). Joined in app-contract.ts. */
import { z } from "zod";
import { defineMethod, defineTopic } from "../contract.js";
import { featuresSetParamsSchema, featuresStateSchema } from "../features.js";

export const featuresMethods = {
  "features.get": defineMethod({ params: z.object({}), result: featuresStateSchema }),
  /** Puts pages in the menu or takes them out. Nothing is switched off or deleted. */
  "features.set": defineMethod({ params: featuresSetParamsSchema, result: featuresStateSchema }),
};

export const featuresTopics = {
  "features.state": defineTopic({ payload: featuresStateSchema }),
};
