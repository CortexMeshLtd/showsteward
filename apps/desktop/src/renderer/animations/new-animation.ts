/** Making a new animation: it is saved in its folder at once and its page opens, so there is never a new one that isn't kept. */
import { useState } from "react";
import type { AnimationDocument, AnimationEntry } from "@showsteward/protocol";
import { useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { animationRoute } from "./animation-routes.js";
import { useAnimations } from "./animations-data.js";
import { freeName } from "./examples.js";

/** The animation ids the Core takes: small letters and digits. */
const newId = (): string => `a${crypto.randomUUID().replaceAll("-", "").slice(0, 15)}`;

export interface NewAnimation {
  readonly making: boolean;
  /** `build` is given its id. True when it was made, and its page is opening. */
  readonly make: (build: (id: string) => AnimationDocument, folder: string) => Promise<boolean>;
}

export function useNewAnimation(): NewAnimation {
  const bridge = useBridge();
  const toaster = useToaster();
  const { entries, load } = useAnimations();
  const [making, setMaking] = useState(false);
  const make: NewAnimation["make"] = async (build, folder) => {
    if (making) return false;
    setMaking(true);
    try {
      const document = build(newId());
      const made: AnimationEntry = await bridge.request("animations.save", { document: { ...document, name: freeName(document.name, entries ?? []) }, folder });
      await load();
      location.hash = animationRoute(made);
      return true;
    } catch (err) {
      toaster.show({ kind: "problem", title: "It wasn't made", text: failureText(err, "save") });
      return false;
    } finally {
      setMaking(false);
    }
  };
  return { making, make };
}
