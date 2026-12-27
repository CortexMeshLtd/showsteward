/**
 * Rename set and Delete set for one of the streamer's own alert sets: the "..." menu on S-A16 and
 * on each set's row in the library's Mine (UX-025). Delete asks first; the set's animations go too
 * only when its box is ticked.
 */
import { useCallback, useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import { ANIMATION_SET_LIMITS, type AnimationEntry, type AnimationSet } from "@showsteward/protocol";
import { autofocus, Dialog, useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { NameDialog } from "./own-actions.js";
import { ownAnimationsIn } from "./sets-format.js";

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export interface SetMenuItem {
  label: string;
  icon: "edit" | "trash";
  danger?: boolean;
  divider?: boolean;
  onSelect: () => void;
}

/**
 * `items(set)` are the set's Rename set and Delete set, for a MoreMenu; `dialogs` is rendered once.
 * `afterDelete` runs once the Core has deleted it, before the library loads again (S-A16 leaves for the library).
 */
export function useSetActions(
  entries: readonly Pick<AnimationEntry, "id" | "builtIn">[],
  reload: () => Promise<void> | void,
  afterDelete?: () => void,
): { items: (set: AnimationSet) => SetMenuItem[]; dialogs: ReactNode } {
  const bridge = useBridge();
  const toaster = useToaster();
  const [pending, setPending] = useState<{ kind: "rename" | "delete"; set: AnimationSet } | null>(null);

  const rename = useCallback(
    async (set: AnimationSet, name: string | null): Promise<void> => {
      if (name === null || name === set.name) return;
      try {
        const saved = await bridge.request("animationSets.update", { id: set.id, name });
        await reload();
        toaster.show({ kind: "done", title: `Renamed to ${saved.name}` });
      } catch (err) {
        toaster.show({ kind: "problem", title: "Not renamed", text: messageOf(err) });
      }
    },
    [bridge, reload, toaster],
  );

  const remove = useCallback(
    async (set: AnimationSet, withAnimations: boolean): Promise<void> => {
      try {
        await bridge.request("animationSets.remove", { id: set.id, withAnimations });
        afterDelete?.();
        await reload();
        toaster.show({ kind: "done", title: `${set.name} deleted` });
      } catch (err) {
        toaster.show({ kind: "problem", title: "Not deleted", text: messageOf(err) });
      }
    },
    [afterDelete, bridge, reload, toaster],
  );

  const items = (set: AnimationSet): SetMenuItem[] => [
    { label: "Rename set", icon: "edit", onSelect: () => setPending({ kind: "rename", set }) },
    { label: "Delete set", icon: "trash", danger: true, divider: true, onSelect: () => setPending({ kind: "delete", set }) },
  ];

  const dialogs = pending ? (
    pending.kind === "rename" ? (
      <NameDialog
        title={`Rename "${pending.set.name}"`}
        label="Name"
        value={pending.set.name}
        maxLength={ANIMATION_SET_LIMITS.maxNameLength}
        note="Its animations keep their own names."
        confirmLabel="Rename"
        onDone={(name) => {
          setPending(null);
          void rename(pending.set, name);
        }}
      />
    ) : (
      <SetDeleteDialog
        set={pending.set}
        animations={ownAnimationsIn(pending.set, entries)}
        onDone={(choice) => {
          setPending(null);
          if (choice) void remove(pending.set, choice.withAnimations);
        }}
      />
    )
  ) : null;

  return { items, dialogs };
}

/** S-A16 Delete set: the set goes; its animations go too only when the box is ticked. */
function SetDeleteDialog({
  set,
  animations,
  onDone,
}: {
  set: AnimationSet;
  animations: number;
  onDone: (choice: { withAnimations: boolean } | null) => void;
}): ReactElement {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [withAnimations, setWith] = useState(false);
  const result = useRef<{ withAnimations: boolean } | null>(null);
  return (
    <Dialog ref={dialog} labelledBy={`${id}-title`} describedBy={`${id}-lead`} onClose={() => onDone(result.current)}>
      <div className="col own-dialog">
        <h2 id={`${id}-title`}>Delete "{set.name}"?</h2>
        <p id={`${id}-lead`}>The set leaves your library and the Alerts screen's set menu. Alerts keep playing what they play now.</p>
        {animations > 0 && (
          <>
            <label className="check">
              <input type="checkbox" className="box" checked={withAnimations} onChange={(e) => setWith(e.target.checked)} />
              <span>Also delete its {animations === 1 ? "animation" : `${animations} animations`}</span>
            </label>
            <p className="small muted own-indent">
              Alerts that play them go back to the animations ShowSteward gave them; commands and rewards stop playing them. This cannot be undone.
            </p>
          </>
        )}
        <div className="row end">
          <button type="button" className="btn ghost" ref={autofocus} onClick={() => dialog.current?.close("cancel")}>
            Cancel
          </button>
          <button
            type="button"
            className="btn danger"
            onClick={() => {
              result.current = { withAnimations };
              dialog.current?.close("confirm");
            }}
          >
            Delete set
          </button>
        </div>
      </div>
    </Dialog>
  );
}
