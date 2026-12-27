/**
 * S-A01's "..." menu on the streamer's own animations (on their cards and in the preview drawer):
 * Rename and Delete. Delete asks first and names everything that plays the animation and what each
 * will play instead (sets-format.ts says it; the Core's `animations.remove` does exactly that), so
 * nothing is left pointing at an animation that is gone. One a profile not in use plays can't be
 * deleted: Delete says why instead of asking, as the Core refuses. Built-in animations have no menu.
 *
 * Also the small dialogs the set screens share: a name to type (Rename, Rename set) and a choice of
 * one of the streamer's own animations (S-A16 "Use one of mine…").
 */
import { useCallback, useId, useRef, useState, type FormEvent, type ReactElement, type ReactNode } from "react";
import type { AnimationEntry, AnimationSet } from "@showsteward/protocol";
import { autofocus, Dialog, Icon, useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { MenuButton } from "../commands/commands-ui.js";
import { deletedToast, deleteLead, deleteLines, keptForProfiles } from "./sets-format.js";

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** The "..." button and its menu. */
export function MoreMenu({
  label,
  items,
  className,
}: {
  label: string;
  items: { label: string; icon: "edit" | "trash" | "film" | "x"; danger?: boolean; divider?: boolean; onSelect: () => void }[];
  className?: string;
}): ReactElement {
  return (
    <MenuButton
      label={label}
      align="right"
      trigger={
        <button type="button" className={["btn ghost icon sm", className].filter(Boolean).join(" ")} aria-label={label} title="More">
          <Icon name="more" size="sm" />
        </button>
      }
      items={() =>
        items.map((i) => ({
          label: i.label,
          icon: i.icon,
          ...(i.danger ? { danger: true } : {}),
          ...(i.divider ? { divider: true } : {}),
          onSelect: i.onSelect,
        }))
      }
    />
  );
}

/** A name to type: Rename (S-A01), Rename set (S-A16). Resolves with the new name, or null. */
export function NameDialog({
  title,
  label,
  value,
  maxLength,
  note,
  confirmLabel,
  onDone,
}: {
  title: string;
  label: string;
  value: string;
  maxLength: number;
  note?: string;
  confirmLabel: string;
  onDone: (name: string | null) => void;
}): ReactElement {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(value);
  const result = useRef<string | null>(null);
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (!name.trim()) return;
    result.current = name.trim();
    dialog.current?.close("confirm");
  };
  return (
    <Dialog ref={dialog} labelledBy={`${id}-title`} onClose={() => onDone(result.current)}>
      <form className="col own-dialog" onSubmit={submit}>
        <h2 id={`${id}-title`}>{title}</h2>
        <div className="field">
          <label htmlFor={`${id}-name`}>{label}</label>
          <input id={`${id}-name`} ref={autofocus} className="input" value={name} maxLength={maxLength} onChange={(e) => setName(e.target.value)} />
        </div>
        {note && <p className="small">{note}</p>}
        <div className="row end">
          <button type="button" className="btn ghost" onClick={() => dialog.current?.close("cancel")}>
            Cancel
          </button>
          <button type="submit" className="btn primary" disabled={!name.trim()}>
            {confirmLabel}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/** S-A01 Delete: names everything that plays it and what each will do instead. */
function DeleteDialog({ entry, ownSets, onDone }: { entry: AnimationEntry; ownSets: readonly AnimationSet[]; onDone: (ok: boolean) => void }): ReactElement {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const lines = deleteLines(entry, ownSets);
  const sets = lines.filter((l) => l.icon === "sparkle" && l.title.startsWith("Your set")).length;
  const kept = keptForProfiles(entry);
  if (kept)
    return (
      <Dialog ref={dialog} question labelledBy={`${id}-title`} describedBy={`${id}-lead`} onClose={() => onDone(false)}>
        <div className="col own-dialog">
          <h2 id={`${id}-title`}>"{entry.name}" can't be deleted</h2>
          <p id={`${id}-lead`}>{kept}</p>
          <div className="row end">
            <button type="button" className="btn primary" ref={autofocus} onClick={() => dialog.current?.close("cancel")}>
              Close
            </button>
          </div>
        </div>
      </Dialog>
    );
  return (
    <Dialog ref={dialog} question labelledBy={`${id}-title`} describedBy={`${id}-lead`} onClose={(v) => onDone(v === "confirm")}>
      <div className="col own-dialog">
        <h2 id={`${id}-title`}>Delete "{entry.name}"?</h2>
        <p id={`${id}-lead`}>{deleteLead(entry, sets)}</p>
        {lines.length > 0 && (
          <ul className="list small own-uses">
            {lines.map((l, i) => (
              <li key={i} className="item">
                <Icon name={l.icon} size="sm" />
                <div className="grow">
                  <div className="t">{l.title}</div>
                  <div className="s">{l.text}</div>
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="small muted">This cannot be undone.</p>
        <div className="row end">
          <button type="button" className="btn ghost" ref={autofocus} onClick={() => dialog.current?.close("cancel")}>
            Cancel
          </button>
          <button type="button" className="btn danger" onClick={() => dialog.current?.close("confirm")}>
            Delete
          </button>
        </div>
      </div>
    </Dialog>
  );
}

/**
 * Rename and Delete for the streamer's own animations: `menu(entry)` is the "..." button for a
 * card or the drawer (null for a built-in), `dialogs` is rendered once. `reload` runs after a change.
 */
export function useOwnAnimationActions(
  ownSets: readonly AnimationSet[],
  reload: () => Promise<void> | void,
  className?: string,
): { menu: (entry: AnimationEntry) => ReactElement | null; dialogs: ReactNode } {
  const bridge = useBridge();
  const toaster = useToaster();
  const [pending, setPending] = useState<{ kind: "rename" | "delete"; entry: AnimationEntry } | null>(null);

  const rename = useCallback(
    async (entry: AnimationEntry, name: string | null): Promise<void> => {
      if (name === null || name === entry.name) return;
      try {
        const saved = await bridge.request("animations.rename", { id: entry.id, name });
        await reload();
        toaster.show({ kind: "done", title: `Renamed to ${saved.name}` });
      } catch (err) {
        toaster.show({ kind: "problem", title: "Not renamed", text: messageOf(err) });
      }
    },
    [bridge, reload, toaster],
  );

  const remove = useCallback(
    async (entry: AnimationEntry): Promise<void> => {
      try {
        const result = await bridge.request("animations.remove", { id: entry.id });
        await reload();
        toaster.show({ kind: "done", title: deletedToast(entry.name, result) });
      } catch (err) {
        toaster.show({ kind: "problem", title: "Not deleted", text: messageOf(err) });
      }
    },
    [bridge, reload, toaster],
  );

  const menu = (entry: AnimationEntry): ReactElement | null =>
    entry.builtIn ? null : (
      <MoreMenu
        label={`More for ${entry.name}`}
        {...(className ? { className } : {})}
        items={[
          { label: "Rename", icon: "edit", onSelect: () => setPending({ kind: "rename", entry }) },
          { label: "Delete", icon: "trash", danger: true, divider: true, onSelect: () => setPending({ kind: "delete", entry }) },
        ]}
      />
    );

  const dialogs = pending ? (
    pending.kind === "rename" ? (
      <NameDialog
        title={`Rename "${pending.entry.name}"`}
        label="Name"
        value={pending.entry.name}
        maxLength={80}
        note="It keeps playing wherever it is used now."
        confirmLabel="Rename"
        onDone={(name) => {
          setPending(null);
          void rename(pending.entry, name);
        }}
      />
    ) : (
      <DeleteDialog
        entry={pending.entry}
        ownSets={ownSets}
        onDone={(ok) => {
          setPending(null);
          if (ok) void remove(pending.entry);
        }}
      />
    )
  ) : null;

  return { menu, dialogs };
}

/** S-A16 "Use one of mine…": one of the streamer's own animations for an alert. Resolves with its id, or null. */
export function ChooseMineDialog({
  title,
  mine,
  current,
  onDone,
}: {
  title: string;
  mine: readonly AnimationEntry[];
  current: string | null;
  onDone: (id: string | null) => void;
}): ReactElement {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [chosen, setChosen] = useState(current ?? mine[0]?.id ?? "");
  const result = useRef<string | null>(null);
  return (
    <Dialog ref={dialog} labelledBy={`${id}-title`} onClose={() => onDone(result.current)}>
      <form
        className="col own-dialog"
        onSubmit={(e) => {
          e.preventDefault();
          if (!chosen) return;
          result.current = chosen;
          dialog.current?.close("confirm");
        }}
      >
        <h2 id={`${id}-title`}>{title}</h2>
        {mine.length === 0 ? (
          <p>You have no animations of your own yet.</p>
        ) : (
          <div className="field">
            <label htmlFor={`${id}-pick`}>Your animation</label>
            <select id={`${id}-pick`} ref={autofocus} className="select" value={chosen} onChange={(e) => setChosen(e.target.value)}>
              {mine.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="row end">
          <button type="button" className="btn ghost" onClick={() => dialog.current?.close("cancel")}>
            Cancel
          </button>
          <button type="submit" className="btn primary" disabled={!chosen}>
            Use it
          </button>
        </div>
      </form>
    </Dialog>
  );
}
