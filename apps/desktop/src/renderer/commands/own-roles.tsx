/**
 * "Or anyone with" (decision record 63; S-13-roles and S-17-roles): the streamer's own roles, picked beside a
 * command's Who can use it buttons or a rule's "viewer is a sub, VIP or mod" ticks. Roles widen who can use it,
 * never narrow it. The roles themselves are made in Viewers (S-46); "+ Role" opens the same list everywhere, with
 * a tick by each one picked, and stays open while ticks are given or taken.
 */
import type { OwnRoleShown } from "@showsteward/protocol";
import { Icon, MenuButton, type MenuItem } from "@showsteward/ui";
import { useRef, type ReactElement } from "react";
import { useTopic } from "../bridge.js";

/** Where roles are made (S-46). */
export const VIEWERS_HASH = "#regulars";

/** A role's colour, as the CSS custom property each theme sets (lesson 183). */
export const roleColour = (role: Pick<OwnRoleShown, "colour">): string => `var(--own-role-${role.colour})`;

/** The streamer's roles, in the order they were made; empty until Viewers has answered. */
export function useOwnRoles(): readonly OwnRoleShown[] {
  return useTopic("regulars.state")?.roles ?? [];
}

/** "Friend, Artist": the picked roles that still exist, in the order they were made. */
export function pickedRoleNames(picked: readonly string[] | undefined, roles: readonly OwnRoleShown[]): string[] {
  const ids = new Set(picked ?? []);
  return roles.filter((r) => ids.has(r.id)).map((r) => r.name);
}

/** The + Role list: a tick by each picked role, then "Make a role in Viewers" (the only item with no roles yet). */
export function roleMenuItems(roles: readonly OwnRoleShown[], picked: readonly string[], toggle: (id: string, on: boolean) => void): MenuItem[] {
  return [
    ...roles.map((r): MenuItem => ({
      label: r.name,
      toggle: true,
      checked: picked.includes(r.id),
      stayOpen: true,
      dot: roleColour(r),
      onSelect: () => toggle(r.id, !picked.includes(r.id)),
    })),
    {
      label: "Make a role in Viewers",
      icon: "plus",
      divider: roles.length > 0,
      onSelect: () => {
        location.hash = VIEWERS_HASH;
      },
    },
  ];
}

export interface OwnRolesPickerProps {
  /** The ids picked. */
  picked: readonly string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
  /** What the roles are picked for, spoken on "+ Role" and each ×: "Who can use it". */
  what: string;
}

/** The "Or anyone with" row: a chip with × for each picked role, then "+ Role". */
export function OwnRolesPicker({ picked, onChange, disabled = false, what }: OwnRolesPickerProps): ReactElement {
  const roles = useOwnRoles();
  const shown = roles.filter((r) => picked.includes(r.id));
  // Two quick ticks build on each other, not on what was last drawn (lesson 48).
  const latest = useRef(picked);
  latest.current = picked;
  // A role deleted elsewhere is dropped by the Core; until then it isn't shown, and a change sends only known ones.
  const toggle = (id: string, on: boolean): void => {
    const known = latest.current.filter((p) => p !== id && roles.some((r) => r.id === p));
    const next = on ? [...known, id] : known;
    latest.current = next;
    onChange(next);
  };
  return (
    <div className="own-roles row wrap">
      <span className="own-roles-label small">Or anyone with</span>
      {shown.map((r) => (
        <span key={r.id} className="chip own-role-chip">
          <span className="own-role-dot" style={{ background: roleColour(r) }} aria-hidden="true" />
          {r.name}
          <button className="cmd-chip-x hit" type="button" disabled={disabled} aria-label={`Take ${r.name} out of ${what}`} onClick={() => toggle(r.id, false)}>
            <Icon name="x" size="sm" />
          </button>
        </span>
      ))}
      {!disabled && (
        <MenuButton
          label={`Roles for ${what}`}
          align="left"
          trigger={
            <button className="btn ghost sm own-roles-add" type="button">
              <Icon name="plus" size="sm" /> Role
            </button>
          }
          items={() => roleMenuItems(roles, picked, toggle)}
        />
      )}
    </div>
  );
}
