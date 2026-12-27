/**
 * S-O81 (decision 77): the drop-down at the top of Overlay layouts with every group of layouts, and Add.
 * Default is the one everybody has. Choosing another opens it for editing and changes nothing on
 * stream. Rename, Duplicate and Delete are in the drop-down, for the one that is open; Default can
 * only be duplicated. Nothing here says which games use a group: a game picks its layouts, never the
 * other way round.
 */
import { useId, useRef, useState, type ReactElement } from "react";
import { GAME_LAYOUT_LIMITS, layoutGroupNameProblem, type LayoutGroupInfo, type LayoutGroupRemoved } from "@showsteward/protocol";
import { autofocus, Banner, Button, Dialog, Icon, MenuButton, useToaster, type MenuItem } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import type { GameLayoutsData } from "./game-layouts-data.js";
import { deleteGroupWords, groupHint } from "./game-layouts-format.js";
import { NameDialog } from "./name-dialog.js";

export function LayoutGroups({
  groups: { state, settle },
  open,
  offline,
  onOpen,
}: {
  groups: GameLayoutsData;
  /** The group being edited; null for Default. */
  open: string | null;
  offline: boolean;
  /** Opens a group: one chosen, one just made, and Default once the one open is deleted. */
  onOpen: (group: string | null) => void;
}): ReactElement | null {
  const bridge = useBridge();
  const toaster = useToaster();
  const pick = useRef<HTMLButtonElement>(null);
  const [dialog, setDialog] = useState<{ kind: "add" } | { kind: "rename" | "delete"; group: LayoutGroupInfo & { id: string } } | null>(null);
  const group = state?.groups.find((g) => g.id === open);
  if (!state || !group) return null;
  const { id, name } = group;
  const full = state.groups.length > GAME_LAYOUT_LIMITS.groups;
  const most = `${GAME_LAYOUT_LIMITS.groups} is the most`;

  /** Opens the group just made, and says what OBS would not do, if anything. */
  const made = (group: string, words: string | null, problem: string | null): void => {
    onOpen(group);
    if (problem) toaster.show({ kind: "warning", title: words ?? "Added in ShowSteward", text: problem });
    else if (words) toaster.show({ kind: "done", title: words });
  };
  const add = async (name: string): Promise<void> => {
    const added = await settle(bridge.request("layoutGroups.create", { name }));
    made(added.id, null, added.problem);
  };
  const rename = async (group: string, name: string): Promise<void> => {
    const { problem } = await settle(bridge.request("layoutGroups.rename", { group, name }));
    if (problem) toaster.show({ kind: "warning", title: "Renamed in ShowSteward", text: problem });
  };
  const duplicate = async (): Promise<void> => {
    try {
      const copy = await settle(bridge.request("layoutGroups.duplicate", { group: id }));
      made(copy.id, `${copy.state.groups.find((g) => g.id === copy.id)?.name ?? "The copy"} is open`, copy.problem);
    } catch (err) {
      toaster.show({ kind: "problem", title: `${name} was not duplicated`, text: failureText(err, "change") });
    }
  };

  const items = (): MenuItem[] => [
    ...state.groups.map((g): MenuItem => ({ label: g.name, title: g.name, checked: g.id === open, hint: groupHint(g), onSelect: () => onOpen(g.id) })),
    ...(id === null
      ? []
      : [{ label: `Rename ${name}…`, icon: "edit" as const, divider: true, onSelect: () => setDialog({ kind: "rename", group: { ...group, id } }) }]),
    { label: `Duplicate ${name}`, icon: "copy", divider: id === null, onSelect: () => void duplicate(), ...(full ? { later: most } : {}) },
    ...(id === null
      ? []
      : [{ label: `Delete ${name}…`, icon: "trash" as const, danger: true, onSelect: () => setDialog({ kind: "delete", group: { ...group, id } }) }]),
  ];
  const asking = { onClose: () => setDialog(null), fallbackFocus: () => pick.current };

  return (
    <div className="ol-groups">
      <MenuButton
        label="Your layouts"
        heading="Your layouts"
        align="left"
        className="gl-menu"
        items={items}
        trigger={
          <button
            ref={pick}
            type="button"
            className="btn sm gl-pick"
            title={`${name}: which layouts you are editing`}
            aria-label={`Which layouts you are editing: ${name}`}
            disabled={offline}
          >
            <Icon name="layers" size="sm" />
            <b>{name}</b>
            <Icon name="down" size="sm" />
          </button>
        }
      />
      <Button
        label="Add"
        icon="plus"
        size="sm"
        aria-label="Add layouts"
        title={full ? most : "Add a new workspace of layouts"}
        disabled={offline || full}
        onClick={() => setDialog({ kind: "add" })}
      />
      {dialog?.kind === "add" && (
        <NameDialog
          {...asking}
          title="Add layouts"
          text="A new workspace, separate from your other layouts. It starts with one layout holding just Alerts."
          label="Name"
          confirm="Add"
          problemOf={(typed) => layoutGroupNameProblem(typed, state.groups)}
          onSave={add}
        />
      )}
      {dialog?.kind === "rename" && (
        <NameDialog
          {...asking}
          title={`Rename ${dialog.group.name}`}
          label="Name"
          start={dialog.group.name}
          confirm="Rename"
          problemOf={(typed) => layoutGroupNameProblem(typed, state.groups, dialog.group.id)}
          onSave={(typed) => rename(dialog.group.id, typed)}
        />
      )}
      {dialog?.kind === "delete" && <DeleteGroupDialog {...asking} group={dialog.group} settle={settle} onOpen={onOpen} />}
    </div>
  );
}

function DeleteGroupDialog({
  group,
  settle,
  onOpen,
  onClose,
  fallbackFocus,
}: {
  group: LayoutGroupInfo & { id: string };
  settle: GameLayoutsData["settle"];
  onOpen: (group: string | null) => void;
  onClose: () => void;
  fallbackFocus: () => HTMLElement | null;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const restore = async (removed: LayoutGroupRemoved): Promise<void> => {
    try {
      await settle(bridge.request("layoutGroups.restore", { removed }));
      onOpen(group.id);
    } catch (err) {
      toaster.show({ kind: "problem", title: `${group.name} was not brought back`, text: failureText(err, "change") });
    }
  };
  const remove = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const { removed, later, problem: left } = await settle(bridge.request("layoutGroups.remove", { group: group.id }));
      onOpen(null);
      const text = left ?? (later ? "Its sources come out of OBS when it next connects." : null);
      toaster.show({
        kind: left ? "warning" : "done",
        title: `${group.name} deleted`,
        ...(text ? { text } : {}),
        action: { label: "Undo", run: () => void restore(removed) },
      });
      dialog.current?.close("deleted");
    } catch (err) {
      setProblem(failureText(err, "delete"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog ref={dialog} question labelledBy={`${ids}-title`} describedBy={`${ids}-body`} onClose={onClose} fallbackFocus={fallbackFocus}>
      <h2 id={`${ids}-title`}>{`Delete ${group.name}?`}</h2>
      <p id={`${ids}-body`}>{deleteGroupWords(group)}</p>
      {problem && <Banner tone="bad" title="Not deleted" text={problem} asWritten />}
      <div className="row end">
        <Button ref={autofocus} label="Cancel" variant="ghost" onClick={() => dialog.current?.close("cancel")} />
        <Button label="Delete" variant="danger" busy={busy} onClick={() => void remove()} />
      </div>
    </Dialog>
  );
}
