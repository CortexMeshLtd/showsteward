/**
 * S-12 Group settings and New group (mock-up studio.html #S-12-groups, #group-dialog): a group's name, who can
 * use its commands, its cooldowns, and a tick for each command in it. What a command in it uses unless it sets
 * its own in the command editor. Delete the group is asked about by the list, once this has closed.
 */
import { useId, useRef, useState, type ReactElement } from "react";
import { COMMANDS_LIMITS, type ChatCommandMessage, type CommandGroupMessage, type CommandPermissionLevel } from "@showsteward/protocol";
import { Banner, Button, Dialog, Icon, Segmented } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { groupNameProblem } from "./command-groups-format.js";
import { failureText, minutesText, PERMISSION_CHOICES, readNumber } from "./commands-format.js";
import { OwnRolesPicker } from "./own-roles.js";

export interface GroupDialogProps {
  /** The group to change; null makes a new one. */
  group: CommandGroupMessage | null;
  groups: readonly CommandGroupMessage[];
  commands: readonly ChatCommandMessage[];
  /** Ticked when it opens, for New group (the editor's "New group…" ticks the command it is on). */
  ticked?: readonly string[];
  /** Called once it is saved, with the group the Core saved. */
  onSaved: (group: CommandGroupMessage) => void;
  /** Delete the group was pressed: the dialog closes and the list asks first. */
  onDelete?: (group: CommandGroupMessage) => void;
  onClose: () => void;
}

/** A group's "Who can use them": the five buttons (a group is never "only you"). */
const whoIndex = (permission: CommandPermissionLevel): number =>
  Math.max(
    0,
    PERMISSION_CHOICES.findIndex((c) => c.value === permission),
  );

export function GroupDialog({ group, groups, commands, ticked: startTicked, onSaved, onDelete, onClose }: GroupDialogProps): ReactElement {
  const bridge = useBridge();
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const nameBox = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(group?.name ?? "");
  const [permission, setPermission] = useState<CommandPermissionLevel>(group?.permission === "broadcaster" ? "moderators" : (group?.permission ?? "everyone"));
  const [roles, setRoles] = useState<string[]>([...(group?.roles ?? [])]);
  const [cooldown, setCooldown] = useState(String(group?.cooldownSeconds ?? 0));
  const [userCooldown, setUserCooldown] = useState(minutesText(group?.userCooldownSeconds ?? 0));
  const [ticked, setTicked] = useState<Set<string>>(() => new Set(group ? commands.filter((c) => c.group === group.id).map((c) => c.id) : (startTicked ?? [])));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const groupName = (id: string | null | undefined): string | null => (id ? (groups.find((g) => g.id === id)?.name ?? null) : null);
  const listed = [...commands].sort((a, b) => a.name.localeCompare(b.name));

  async function save(): Promise<void> {
    if (busy) return;
    const nameProblem = groupNameProblem(name, groups, group?.id ?? null, COMMANDS_LIMITS.maxGroupNameLength);
    const all = readNumber(cooldown, "a number of seconds for everyone");
    const each = readNumber(userCooldown, "a number of minutes for each person");
    setNameError(nameProblem);
    if (nameProblem) {
      nameBox.current?.focus();
      return;
    }
    if (!all.ok || !each.ok) {
      setProblem(`Cooldown: ${!all.ok ? all.error : !each.ok ? each.error : ""}`);
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const saved = await bridge.request("commands.saveGroup", {
        group: {
          ...(group ? { id: group.id } : {}),
          name,
          permission,
          roles: permission === "everyone" ? [] : roles,
          cooldownSeconds: all.value,
          userCooldownSeconds: Math.round(each.value * 60),
        },
        commands: [...ticked],
      });
      onSaved(saved);
      dialog.current?.close("saved");
    } catch (err) {
      setProblem(failureText(err, "save"));
    } finally {
      setBusy(false);
    }
  }

  const tick = (id: string, on: boolean): void =>
    setTicked((before) => {
      const next = new Set(before);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  return (
    <Dialog ref={dialog} className="dialog wide cmd-group-dialog" labelledBy={`${ids}-title`} describedBy={`${ids}-text`} onClose={onClose}>
      <div className="row">
        <h2 className="grow" id={`${ids}-title`}>
          {group ? group.name : "New group"}
        </h2>
        <button type="button" className="btn ghost icon sm" aria-label="Close" onClick={() => dialog.current?.close()}>
          <Icon name="x" />
        </button>
      </div>
      <p id={`${ids}-text`}>What a command in this group uses, unless it sets its own in the command editor.</p>
      <div role="alert">{problem && <Banner tone="warn" title="The group was not saved" text={problem} asWritten />}</div>
      <div className="field">
        <label htmlFor={`${ids}-name`}>Name</label>
        <input
          ref={nameBox}
          id={`${ids}-name`}
          className="input cmd-group-name"
          value={name}
          maxLength={COMMANDS_LIMITS.maxGroupNameLength}
          autoComplete="off"
          aria-invalid={nameError ? "true" : undefined}
          aria-describedby={nameError ? `${ids}-name-error` : undefined}
          onChange={(event) => {
            setName(event.currentTarget.value);
            setNameError(null);
          }}
        />
        {nameError && (
          <span className="error" id={`${ids}-name-error`}>
            <Icon name="alert" size="sm" />
            {nameError}
          </span>
        )}
      </div>
      <div className="field">
        <span className="cmd-when-label" id={`${ids}-who`}>
          Who can use them
        </span>
        <Segmented
          label="Who can use them"
          className="cmd-who"
          value={whoIndex(permission)}
          onChange={(index) => setPermission(PERMISSION_CHOICES[index]?.value ?? "everyone")}
          options={PERMISSION_CHOICES.map((c) => ({ label: c.label }))}
        />
        {permission === "everyone" ? (
          <div className="own-roles">
            <span className="own-roles-label own-roles-note small">Everyone can use them, so roles add nothing.</span>
          </div>
        ) : (
          <OwnRolesPicker picked={roles} what="Who can use them" onChange={setRoles} />
        )}
      </div>
      <div className="field">
        <span className="cmd-when-label">Cooldown</span>
        <div className="row wrap cmd-when-line">
          <input
            id={`${ids}-cd`}
            className="input num cmd-num"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={cooldown}
            onChange={(event) => setCooldown(event.currentTarget.value)}
          />
          <label className="muted small" htmlFor={`${ids}-cd`}>
            s for everyone
          </label>
          <input
            id={`${ids}-ucd`}
            className="input num cmd-num"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={userCooldown}
            onChange={(event) => setUserCooldown(event.currentTarget.value)}
          />
          <label className="muted small" htmlFor={`${ids}-ucd`}>
            min each
          </label>
        </div>
      </div>
      <fieldset className="field cmd-group-members">
        <legend>Commands in it</legend>
        {listed.length === 0 ? (
          <span className="small muted">You have no commands yet.</span>
        ) : (
          <div className="col cmd-group-ticks">
            {listed.map((c) => {
              const other = c.group && c.group !== group?.id ? groupName(c.group) : null;
              return (
                <label key={c.id} className="row cmd-group-tick">
                  <input
                    type="checkbox"
                    className="box"
                    checked={ticked.has(c.id)}
                    disabled={c.editable === false}
                    onChange={(event) => tick(c.id, event.currentTarget.checked)}
                  />
                  <span className="mono">{`!${c.name}`}</span>
                  {other && <span className="small dim">{`in ${other}`}</span>}
                </label>
              );
            })}
          </div>
        )}
        <span className="help">A command you tick uses the group's choices above until you give it its own.</span>
      </fieldset>
      <div className="row">
        {group && onDelete && (
          <Button
            label="Delete the group"
            icon="trash"
            variant="danger"
            size="sm"
            onClick={() => {
              onDelete(group);
              dialog.current?.close("delete");
            }}
          />
        )}
        <span className="spacer" />
        <Button label="Cancel" variant="ghost" onClick={() => dialog.current?.close()} />
        <Button label="Save" variant="primary" busy={busy} disabled={name.trim() === ""} onClick={() => void save()} />
      </div>
    </Dialog>
  );
}
