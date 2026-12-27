/** Checking a file somebody else made before anything in it is added: what the import dialogs for a theme (S-O45) and a game (S-O83) share. */
import { useCallback, useEffect, useRef, useState } from "react";
import { useToaster } from "@showsteward/ui";
import type { PickedFile } from "../../bridge/api.js";
import { failureText } from "../commands/commands-format.js";

/** "Checking usually takes less than a second; the steps show only if it takes longer." */
const SLOW_AFTER_MS = 1000;

/** A file to check. The same file again is a new one of these. */
export interface FileToCheck {
  readonly file: PickedFile;
}

/** What is on the screen: a file, and what the Core said of it. */
export interface Checked<T> {
  readonly file: PickedFile;
  readonly inspection: T;
}

export interface FileCheck<T> {
  /** Null until the first answer. It stays while another file is checked. */
  readonly shown: Checked<T> | null;
  readonly checking: { readonly file: PickedFile; readonly slow: boolean } | null;
  readonly check: (file: PickedFile) => Promise<void>;
}

/** What went wrong when nothing was added. */
export const notAdded = (err: unknown): string => failureText(err, "change").replace("Nothing was changed", "Nothing was added");

/** Checks `chosen`, and again whenever it changes. Only the newest check's answer counts. */
export function useFileCheck<T>(
  chosen: FileToCheck,
  {
    ask,
    onAnswer,
    onNothing,
  }: {
    ask: (path: string) => Promise<T>;
    /** An answer, just before it is shown; `before` is what was on the screen. */
    onAnswer: (now: Checked<T>, before: Checked<T> | null) => void;
    /** The first file couldn't be checked, so there is nothing to show. */
    onNothing: () => void;
  },
): FileCheck<T> {
  const toaster = useToaster();
  const [shown, setShown] = useState<Checked<T> | null>(null);
  const [checking, setChecking] = useState<FileCheck<T>["checking"]>(null);
  const latest = useRef(0);
  const shownNow = useRef<Checked<T> | null>(null);
  const now = useRef({ ask, onAnswer, onNothing });
  now.current = { ask, onAnswer, onNothing };

  const check = useCallback(
    async (file: PickedFile): Promise<void> => {
      const mine = ++latest.current;
      setChecking({ file, slow: false });
      const slow = setTimeout(() => mine === latest.current && setChecking({ file, slow: true }), SLOW_AFTER_MS);
      try {
        const next: Checked<T> = { file, inspection: await now.current.ask(file.path) };
        if (mine !== latest.current) return;
        now.current.onAnswer(next, shownNow.current);
        shownNow.current = next;
        setShown(next);
        setChecking(null);
      } catch (err) {
        if (mine !== latest.current) return;
        setChecking(null);
        toaster.show({ kind: "problem", title: "The file couldn't be checked", text: notAdded(err) });
        if (!shownNow.current) now.current.onNothing();
      } finally {
        clearTimeout(slow);
      }
    },
    [toaster],
  );

  useEffect(() => {
    const counter = latest;
    void check(chosen.file);
    return () => void counter.current++;
  }, [check, chosen]);

  return { shown, checking, check };
}
