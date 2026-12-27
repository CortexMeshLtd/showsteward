/**
 * S-A03's "Add to an animation": which of the streamer's own animations the chosen file goes into,
 * or a new one made round it. The file becomes a new layer in front (a font: a line of text written
 * in it), the animation is saved, and it opens in the editor's Timeline view with that layer chosen.
 * When the asset browser was opened from the editor (S-A07 "Browse assets"), that animation is
 * chosen to start with. Built-in animations cannot be changed, so they are not offered.
 */
import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import type { AnimationEntry } from "@showsteward/protocol";
import { Button, Dialog, Icon, useToaster } from "@showsteward/ui";
import { useBridge } from "../../../bridge.js";
import { newAnimationId } from "../../templates-format.js";
import type { AddedThing } from "./media-edit.js";
import { animationNameFor, editorHref, ownAnimations } from "./media-format.js";

const NEW = "";

export interface AddToAnimationProps {
  thing: AddedThing;
  /** What the file is called, for the title. */
  name: string;
  /** The animation the browser was opened from, if any. */
  forId: string | null;
  onClose: () => void;
  /** Where focus goes on closing if the button that opened it has gone. */
  fallbackFocus?: () => HTMLElement | null;
}

export function AddToAnimationDialog({ thing, name, forId, onClose, fallbackFocus }: AddToAnimationProps): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const dialog = useRef<HTMLDialogElement>(null);
  const ids = useId();
  const [mine, setMine] = useState<AnimationEntry[] | null>(null);
  const [taken, setTaken] = useState<ReadonlySet<string>>(new Set());
  const [choice, setChoice] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const loaded = mine !== null;
  // Once the list is there, the choice has focus (arrow keys move it), unless the streamer has moved on.
  useEffect(() => {
    if (!loaded) return;
    const active = document.activeElement;
    if (active && active !== document.body && !active.closest(".md-add .pane-h, .md-add > .row:first-child")) return;
    list.current?.querySelector<HTMLInputElement>("input:checked")?.focus();
  }, [loaded]);

  useEffect(() => {
    let current = true;
    bridge.request("animations.list", {}).then(
      (list) => {
        if (!current) return;
        const own = ownAnimations(list.animations);
        setMine(own);
        setTaken(new Set(list.animations.map((a) => a.id)));
        setChoice((c) => c ?? (own.some((a) => a.id === forId) ? forId : (own[0]?.id ?? NEW)));
      },
      (err: unknown) => current && setProblem(err instanceof Error ? err.message : String(err)),
    );
    return () => {
      current = false;
    };
  }, [bridge, forId]);

  const add = async (): Promise<void> => {
    if (busy || choice === null) return;
    setBusy(true);
    setProblem(null);
    try {
      const edit = await import("./media-edit.js");
      let id: string;
      let title: string;
      if (choice === NEW) {
        const named = animationNameFor(name);
        id = newAnimationId(named, taken);
        const saved = await bridge.request("animations.save", { document: edit.newAnimationWith(thing, { id, name: named }) });
        id = saved.id;
        title = `Made "${saved.name}" with ${name} in it`;
      } else {
        const opened = await bridge.request("animations.open", { id: choice });
        if (!opened) throw new Error("That animation has been deleted. Choose another one.");
        const doc = opened.document;
        const next = edit.withLayer(doc, thing);
        if (!next) throw new Error(`"${doc.name}" already has as many layers as an animation can have. Remove one first.`);
        await bridge.request("animations.save", { document: next, madeFrom: opened.updatedAt });
        id = doc.id;
        title = `Added to "${doc.name}" as a new layer`;
      }
      toaster.show({ kind: "done", title });
      dialog.current?.close("added");
      location.hash = editorHref(id, "timeline");
    } catch (err) {
      setProblem(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const option = (value: string, label: string, hint?: string): ReactElement => (
    <label key={value || "new"} className={choice === value ? "item hover on md-add-option" : "item hover md-add-option"}>
      <input type="radio" className="radio" name={`${ids}-to`} checked={choice === value} onChange={() => setChoice(value)} />
      <span className="grow truncate">{label}</span>
      {hint && <span className="s">{hint}</span>}
    </label>
  );

  return (
    <Dialog
      ref={dialog}
      className="dialog md-add"
      labelledBy={`${ids}-title`}
      describedBy={`${ids}-text`}
      onClose={onClose}
      {...(fallbackFocus ? { fallbackFocus } : {})}
    >
      <div className="row">
        <h2 className="grow truncate" id={`${ids}-title`}>
          Add {name} to an animation
        </h2>
        <Button label="Close" icon="x" iconOnly variant="ghost" size="sm" onClick={() => dialog.current?.close("")} />
      </div>
      <p className="small" id={`${ids}-text`}>
        {thing.kind === "asset" && thing.asset.kind === "font"
          ? "It goes in as a new line of text, written in this font."
          : thing.kind === "system-font"
            ? "It goes in as a new line of text, written in this font."
            : "It goes in as a new layer, in front of the others."}{" "}
        Then the animation opens so you can place it.
      </p>
      {mine === null && !problem ? (
        <p className="muted">Loading your animations…</p>
      ) : (
        <div className="panel">
          <div className="list md-add-list" role="radiogroup" aria-label="Add it to" ref={list}>
            {(mine ?? []).map((a) => option(a.id, a.name, a.id === forId ? "The one you were editing" : undefined))}
            {option(NEW, "A new animation", `Named "${animationNameFor(name)}"`)}
          </div>
        </div>
      )}
      {mine !== null && mine.length === 0 && (
        <p className="small dim">
          You have no animations of your own yet. Built-in ones cannot be changed; use "Duplicate and edit" in the library to make your own copy.
        </p>
      )}
      {problem && (
        <p className="error" role="alert">
          {problem}
        </p>
      )}
      <div className="row end">
        <Button label="Cancel" variant="ghost" onClick={() => dialog.current?.close("")} />
        <button
          type="button"
          className="btn primary"
          aria-busy={busy ? "true" : undefined}
          aria-disabled={busy || choice === null ? "true" : undefined}
          onClick={() => void add()}
        >
          <Icon name="plus" size="sm" /> {busy ? "Adding…" : "Add and open"}
        </button>
      </div>
    </Dialog>
  );
}
