/**
 * The streamer's own roles (decision record 63), as S-46 Viewers and D-09's card draw them: a role's dot and chip,
 * the list of roles with a tick by each one somebody has (D-09 "Add a role", S-46 "Change their roles"), and the
 * New role box (S-46), which also renames and recolours a role. A new role takes the first colour nobody uses.
 * What is saved is only ever what the Core answered (lesson 1): a refusal (a rehearsal, a name in use) is shown.
 */
import { useId, useRef, useState, type FormEvent, type ReactElement } from "react";
import { REGULARS_LIMITS, ROLE_COLOUR_WORDS, ROLE_COLOURS, type OwnRole, type OwnRoleShown, type RegularWho, type RoleColour } from "@showsteward/protocol";
import { autofocus, Dialog, Icon, spell } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { roleColour } from "../commands/own-roles.js";
import { freeColour } from "./regulars-format.js";
import { whyNot } from "../shell/why-not.js";

export const NO_ANSWER = "ShowSteward's background service did not answer. Try again.";

/** A role's colour dot; the colour is the theme's own (lesson 183). */
export function RoleDot({ colour }: { colour: RoleColour }): ReactElement {
  return <span className="vw-dot" style={{ background: roleColour({ colour }) }} aria-hidden="true" />;
}

/**
 * D-09 "Add a role" and S-46 "Change their roles": a tick by each role they have; a press gives or takes it, and the
 * list stays open. "New role…" last. With no roles yet, a line says what a role is.
 */
export function RoleTicks({
  roles,
  has,
  onToggle,
  onNew,
}: {
  roles: readonly OwnRoleShown[];
  has: readonly string[];
  onToggle: (id: string, give: boolean) => void;
  onNew: () => void;
}): ReactElement {
  return (
    <>
      {roles.length === 0 ? (
        <div className="vw-ticks-none">You haven't made any roles. A role is a label of your own, such as Friend, that commands can use.</div>
      ) : (
        roles.map((r) => {
          const on = has.includes(r.id);
          return (
            <button key={r.id} type="button" className="vw-tick" aria-pressed={on} onClick={() => onToggle(r.id, !on)}>
              <span className="cmd-menu-tick" aria-hidden="true">
                {on && <Icon name="check" size="sm" />}
              </span>
              <RoleDot colour={r.colour} />
              <span className="grow truncate">{r.name}</span>
            </button>
          );
        })
      )}
      <hr />
      <button type="button" className="vw-tick" onClick={onNew}>
        <Icon name="plus" size="sm" /> New role…
      </button>
    </>
  );
}

/** Gives or takes one role; null when the Core did it, else what it said. */
export function useGiveRole(): (who: RegularWho, role: string, has: boolean) => Promise<string | null> {
  const bridge = useBridge();
  return async (who, role, has) => {
    try {
      const answer = await bridge.request("regulars.giveRole", { who, role, has });
      return answer.ok ? null : answer.reason;
    } catch (err) {
      return whyNot(err, NO_ANSWER);
    }
  };
}

/**
 * S-46 "New role": "Called" and "Colour". With `editing`, the same box renames or recolours that role (S-46's role
 * menu). `onDone` has the role the Core saved, or null when the box was closed without one.
 */
export function RoleDialog({
  roles,
  editing = null,
  onDone,
  fallbackFocus,
}: {
  roles: readonly OwnRoleShown[];
  editing?: OwnRole | null;
  onDone: (role: OwnRole | null) => void;
  fallbackFocus?: () => HTMLElement | null;
}): ReactElement {
  const bridge = useBridge();
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const result = useRef<OwnRole | null>(null);
  const [name, setName] = useState(editing?.name ?? "");
  const [colour, setColour] = useState<RoleColour>(editing?.colour ?? freeColour(roles));
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const answer = await bridge.request("regulars.saveRole", { ...(editing ? { id: editing.id } : {}), name, colour });
      if (answer.ok) {
        result.current = answer.role ?? null;
        dialog.current?.close("confirm");
        return;
      }
      setProblem(answer.reason);
    } catch (err) {
      setProblem(whyNot(err, NO_ANSWER));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      ref={dialog}
      labelledBy={`${id}-title`}
      describedBy={`${id}-body`}
      onClose={() => onDone(result.current)}
      {...(fallbackFocus ? { fallbackFocus } : {})}
    >
      <form className="col own-dialog vw-role-dialog" onSubmit={(e) => void submit(e)}>
        <h2 id={`${id}-title`}>{editing ? `Change the role ${editing.name}` : "New role"}</h2>
        <p id={`${id}-body`}>A label for people you choose. Nobody sees it but you, unless a command uses it.</p>
        <div className="field">
          <label htmlFor={`${id}-name`}>Called</label>
          <input
            id={`${id}-name`}
            ref={autofocus}
            className="input"
            maxLength={REGULARS_LIMITS.roleName}
            autoComplete="off"
            value={name}
            aria-invalid={problem ? "true" : undefined}
            aria-describedby={problem ? `${id}-why` : undefined}
            onChange={(e) => {
              setName(e.currentTarget.value);
              setProblem(null);
            }}
          />
          {problem && (
            <span id={`${id}-why`} className="error" role="alert">
              {problem}
            </span>
          )}
        </div>
        <div className="field">
          <span className="label" id={`${id}-colour`}>
            {spell("Colour")}
          </span>
          <div className="row vw-swatches" role="group" aria-labelledby={`${id}-colour`}>
            {ROLE_COLOURS.map((c) => (
              <button
                key={c}
                type="button"
                className="vw-swatch"
                style={{ background: roleColour({ colour: c }) }}
                aria-label={spell(ROLE_COLOUR_WORDS[c])}
                title={spell(ROLE_COLOUR_WORDS[c])}
                aria-pressed={c === colour}
                onClick={() => setColour(c)}
              />
            ))}
          </div>
        </div>
        <div className="row end">
          <button type="button" className="btn ghost" onClick={() => dialog.current?.close("cancel")}>
            Cancel
          </button>
          <button type="submit" className="btn primary" aria-busy={busy || undefined}>
            {editing ? "Save the role" : "Make the role"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
