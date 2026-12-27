/** The rule editor's middle column: the checks a rule makes before it runs (D-10). */
import { type ReactElement, type ReactNode, useEffect, useState } from "react";
import type { AmountField, Condition, TextField, TextMatchMode } from "@showsteward/protocol";
import { Button, Icon, type IconName, Segmented, useConfirm, useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { OwnRolesPicker } from "../commands/own-roles.js";
import { type CheckKind, fieldCheck, groupOf, isMomentCheck, makeGroup, MAX_GROUP_DEPTH, newCheck, shapeOf } from "./rule-form.js";
import {
  amountLabel,
  amountUnit,
  CHECK_MENU,
  conditionTitle,
  detailLabel,
  GROUP_MODES,
  pointsNameOf,
  ROLE_CHOICES,
  SERVICE_CHOICES,
  TEXT_LABELS,
} from "./rule-words.js";
import { Block, Labelled, NumberBox, RuleMenu, SelectBox, TextBox, useEditor } from "./rule-inputs.js";

// ---------- checks ----------

const CHECK_ICONS: Readonly<Record<string, IconName>> = {
  live: "tv",
  role: "users",
  amount: "dollar",
  text: "chat",
  cooldown: "clock",
  chatActivity: "chat",
  field: "filter",
  timeOfDay: "clock",
  obsScene: "obs",
  firstChat: "chat",
  firstTimeChatter: "chat",
  // Decision record 60: a command's price.
  points: "coin",
  group: "layers",
  all: "layers",
  any: "layers",
  not: "layers",
};

const TEXT_MODES: readonly { value: TextMatchMode; label: string }[] = [
  { value: "contains", label: "contains" },
  { value: "startsWith", label: "starts with" },
  { value: "exact", label: "is exactly" },
  { value: "word", label: "has the word" },
  { value: "pattern", label: "matches the pattern" },
];

type AmountHow = "atLeast" | "atMost" | "between" | "exactly";
const AMOUNT_HOW: readonly { value: AmountHow; label: string }[] = [
  { value: "atLeast", label: "at least" },
  { value: "atMost", label: "at most" },
  { value: "between", label: "between" },
  { value: "exactly", label: "exactly" },
];
const howOf = (c: Extract<Condition, { kind: "amount" }>): AmountHow =>
  c.min !== null && c.max !== null ? (c.min === c.max ? "exactly" : "between") : c.max !== null ? "atMost" : "atLeast";

/** "true" -> true, "12" -> 12, else the text: a field check's value as the Core compares it. */
function typedValue(text: string): string | number | boolean | null {
  const t = text.trim();
  if (t === "true") return true;
  if (t === "false") return false;
  if (t === "null") return null;
  if (t !== "" && /^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  return text;
}

const shownValue = (v: string | number | boolean | null): string => (v === null ? "null" : String(v));

/** Changes a list of checks from what it is now (a rule's, a group's or a variation's). */
type UpdateChecks = (fn: (list: Condition[]) => Condition[]) => void;

function CheckFields({
  check,
  update,
  focus,
  blockKey,
  depth,
  allowMoment,
}: {
  check: Condition;
  /** Changes this check from what it is now. */
  update: (fn: (c: Condition) => Condition) => void;
  focus: string;
  blockKey: string;
  depth: number;
  allowMoment: boolean;
}): ReactElement | null {
  const api = useEditor();
  const shape = shapeOf(api.draft.triggers);
  const points = pointsNameOf(api.draft.triggers, api.labels);
  const set = (next: Condition): void => update(() => next);
  switch (check.kind) {
    case "timeOfDay":
      return (
        <>
          <Labelled label="From">
            <input
              className="input num re-time"
              type="time"
              aria-label="From"
              data-re-focus={focus}
              value={check.from}
              onChange={(e) => e.currentTarget.value && set({ ...check, from: e.currentTarget.value })}
            />
            <span className="small muted" aria-hidden="true">
              until
            </span>
            <input
              className="input num re-time"
              type="time"
              aria-label="Until"
              value={check.to}
              onChange={(e) => e.currentTarget.value && set({ ...check, to: e.currentTarget.value })}
            />
          </Labelled>
          <p className="small dim">The time on this PC. A time that ends earlier than it starts runs past midnight.</p>
        </>
      );
    case "obsScene": {
      const listId = `re-check-scenes-${focus}`;
      const scenes = check.scenes.length ? check.scenes : [""];
      const setScenes = (next: string[]): void => set({ ...check, scenes: next });
      return (
        <>
          <Labelled label="The scene">
            <SelectBox
              label="The OBS scene is or is not"
              focusKey={focus}
              value={check.is ? "is" : "not"}
              choices={[
                { value: "is", label: "is" },
                { value: "not", label: "is not" },
              ]}
              onChange={(v) => set({ ...check, is: v === "is" })}
            />
          </Labelled>
          {scenes.map((scene, i) => (
            <div key={i} className="row re-list-row">
              <TextBox
                label={scenes.length === 1 ? "OBS scene" : `OBS scene ${i + 1}`}
                list={listId}
                value={scene}
                placeholder="Gaming"
                onChange={(v) => setScenes(scenes.map((x, j) => (j === i ? v : x)))}
              />
              {scenes.length > 1 && (
                <Button
                  label={`Remove scene ${i + 1}`}
                  icon="x"
                  iconOnly
                  variant="ghost"
                  size="sm"
                  onClick={() => setScenes(scenes.filter((_, j) => j !== i))}
                />
              )}
            </div>
          ))}
          <datalist id={listId}>
            {api.scenes.map((x) => (
              <option key={x} value={x} />
            ))}
          </datalist>
          <Button label="Add another scene" icon="plus" variant="ghost" size="sm" disabled={scenes.length >= 20} onClick={() => setScenes([...scenes, ""])} />
          <p className="small dim">
            {api.scenes.length
              ? "The scene on air in OBS when the rule runs. While OBS is not connected, this check does not pass."
              : "Type the scene's name as OBS shows it. With OBS connected, its scenes are offered here."}
          </p>
        </>
      );
    }
    case "all":
    case "any":
    case "not": {
      const group = groupOf(check) ?? { mode: "any" as const, items: [] };
      const inner: UpdateChecks = (fn) =>
        update((c) => {
          const g = groupOf(c);
          return g ? makeGroup(g.mode, fn(g.items)) : c;
        });
      return (
        <>
          <Labelled label="Passes when">
            <SelectBox
              label="The group passes when"
              focusKey={focus}
              value={group.mode}
              choices={GROUP_MODES}
              onChange={(mode) =>
                update((c) => {
                  const g = groupOf(c);
                  return g ? makeGroup(mode, g.items) : c;
                })
              }
            />
          </Labelled>
          <CheckList
            checks={group.items}
            update={inner}
            keyBase={`${blockKey}.`}
            menuId={`check-${blockKey}`}
            depth={depth + 1}
            allowMoment={allowMoment}
            empty="No checks in the group yet."
          />
        </>
      );
    }
    case "live":
      return (
        <Labelled label="The stream">
          <SelectBox
            label="The stream is"
            focusKey={focus}
            value={check.when}
            choices={[
              { value: "live", label: "is live" },
              { value: "offline", label: "is offline" },
            ]}
            onChange={(when) => set({ ...check, when })}
          />
        </Labelled>
      );
    case "role": {
      const roles = check.anyOf;
      const toggle = (role: (typeof ROLE_CHOICES)[number]["role"], on: boolean): void => {
        const next = on ? [...roles.filter((r) => r !== "everyone"), role] : roles.filter((r) => r !== role);
        set({ ...check, anyOf: next });
      };
      return (
        <>
          <fieldset className="re-roles">
            <legend className="small muted">Only for</legend>
            {ROLE_CHOICES.map((c, i) => (
              <label key={c.role} className="check">
                <input
                  className="box"
                  type="checkbox"
                  data-re-focus={i === 0 ? focus : undefined}
                  checked={roles.includes(c.role)}
                  onChange={(e) => toggle(c.role, e.currentTarget.checked)}
                />
                <span>{c.label}</span>
              </label>
            ))}
          </fieldset>
          {/* S-17-roles: one or more of the streamer's own roles, as well as the ticks. */}
          <OwnRolesPicker
            picked={check.ownRoles ?? []}
            what="this check"
            onChange={(next) => set({ ...check, ownRoles: next.length > 0 ? next : undefined })}
          />
          {roles.includes("subscriber") && (
            <Labelled label="Sub tier">
              <SelectBox
                label="Lowest sub tier"
                value={String(check.minTier ?? 1)}
                choices={[
                  { value: "1", label: "Any tier" },
                  { value: "2", label: "Tier 2 or 3" },
                  { value: "3", label: "Tier 3 only" },
                ]}
                onChange={(v) => set({ ...check, minTier: v === "1" ? null : Number(v) })}
              />
            </Labelled>
          )}
          <p className="small dim">You always pass this check.</p>
        </>
      );
    }
    case "amount": {
      const fields = [...new Set<AmountField>([...shape.amounts, check.field])];
      const how = howOf(check);
      const money = check.field === "amount";
      const setHow = (next: AmountHow): void => {
        const v = check.min ?? check.max ?? 1;
        if (next === "atLeast") set({ ...check, min: v, max: null });
        else if (next === "atMost") set({ ...check, min: null, max: v });
        else if (next === "exactly") set({ ...check, min: v, max: v });
        else set({ ...check, min: v, max: Math.max(v, check.max ?? v * 10) });
      };
      const unit = money ? undefined : check.field === "tier" ? undefined : amountUnit(check.field, points);
      return (
        <>
          <Labelled label="What">
            <SelectBox
              label="Which amount"
              focusKey={focus}
              value={check.field}
              choices={fields.map((f) => ({ value: f, label: amountLabel(f, points) }))}
              onChange={(field) => set({ ...check, field, currency: field === "amount" ? (check.currency ?? "GBP") : null })}
            />
          </Labelled>
          <Labelled label="Is">
            <SelectBox label="How it compares" value={how} choices={AMOUNT_HOW} onChange={setHow} />
            {how !== "atMost" && (
              <NumberBox
                label={how === "between" ? "From" : "Amount"}
                min={0}
                max={1_000_000_000}
                decimals={money}
                unit={how === "between" ? undefined : unit}
                value={check.min}
                onCommit={(n) => n !== null && set({ ...check, min: n, ...(how === "exactly" ? { max: n } : {}) })}
              />
            )}
            {how === "between" && (
              <span className="small muted" aria-hidden="true">
                and
              </span>
            )}
            {(how === "atMost" || how === "between") && (
              <NumberBox
                label={how === "between" ? "To" : "Amount"}
                min={0}
                max={1_000_000_000}
                decimals={money}
                unit={unit}
                value={check.max}
                onCommit={(n) => n !== null && set({ ...check, max: n })}
              />
            )}
          </Labelled>
          {money && (
            <Labelled label="In">
              <TextBox
                label="Currency, a three-letter code such as GBP"
                mono
                value={check.currency ?? ""}
                placeholder="GBP"
                onChange={(v) => set({ ...check, currency: v.trim() ? v.trim().toUpperCase().slice(0, 3) : null })}
              />
            </Labelled>
          )}
          {money && <p className="small dim">Money in another currency does not pass. Leave the currency empty for any.</p>}
        </>
      );
    }
    case "text": {
      const fields = [...new Set<TextField>([...shape.texts, check.field])];
      return (
        <>
          <Labelled label="Look at">
            <SelectBox
              label="Which words"
              focusKey={focus}
              value={check.field}
              choices={fields.map((f) => ({ value: f, label: TEXT_LABELS[f] ?? f }))}
              onChange={(field) => set({ ...check, field })}
            />
          </Labelled>
          <Labelled label="It">
            <SelectBox label="How to match" value={check.mode} choices={TEXT_MODES} onChange={(mode) => set({ ...check, mode })} />
          </Labelled>
          <TextBox label="Words to look for" value={check.value} placeholder="hello" onChange={(value) => set({ ...check, value })} />
          <label className="check">
            <input className="box" type="checkbox" checked={check.caseSensitive} onChange={(e) => set({ ...check, caseSensitive: e.currentTarget.checked })} />
            <span>Capital letters must match</span>
          </label>
        </>
      );
    }
    case "cooldown": {
      const mods = check.bypass.includes("moderator");
      return (
        <>
          <Labelled label="Wait">
            <NumberBox
              label="Cooldown, in seconds"
              unit="seconds"
              min={0}
              max={86_400}
              focusKey={focus}
              value={check.seconds}
              onCommit={(n) => n !== null && set({ ...check, seconds: n })}
            />
          </Labelled>
          <Labelled label="For">
            <SelectBox
              label="Cooldown for"
              value={check.per}
              choices={[
                { value: "rule", label: "everyone" },
                { value: "user", label: "each viewer" },
              ]}
              onChange={(per) => set({ ...check, per })}
            />
          </Labelled>
          <label className="check">
            <input
              className="box"
              type="checkbox"
              checked={mods}
              onChange={(e) =>
                set({
                  ...check,
                  bypass: e.currentTarget.checked ? ["broadcaster", "moderator"] : check.bypass.filter((r) => r !== "moderator" && r !== "broadcaster"),
                })
              }
            />
            <span>Mods skip the cooldown</span>
          </label>
        </>
      );
    }
    case "chatActivity":
      return (
        <>
          <Labelled label="At least">
            <NumberBox
              label="Chat lines needed"
              unit="chat lines"
              min={0}
              max={10_000}
              focusKey={focus}
              value={check.minMessages}
              onCommit={(n) => n !== null && set({ ...check, minMessages: n })}
            />
          </Labelled>
          <label className="check">
            <input
              className="box"
              type="checkbox"
              checked={check.withinMinutes === null}
              onChange={(e) => set({ ...check, withinMinutes: e.currentTarget.checked ? null : 10 })}
            />
            <span>Since the rule last ran</span>
          </label>
          {check.withinMinutes !== null && (
            <Labelled label="In the last">
              <NumberBox
                label="In the last, in minutes"
                unit="min"
                min={1}
                max={240}
                value={check.withinMinutes}
                onCommit={(n) => n !== null && set({ ...check, withinMinutes: n })}
              />
            </Labelled>
          )}
        </>
      );
    case "field": {
      const listId = `re-details-${focus}`;
      return (
        <>
          <Labelled label="Detail">
            <TextBox
              label="Which detail of the event"
              mono
              list={listId}
              focusKey={focus}
              value={check.field}
              onChange={(typed) => {
                const field = typed.trim();
                // A value from before means nothing to the donation service's list of names.
                set(field === "provider" && check.field !== "provider" ? fieldCheck(field) : { ...check, field });
              }}
            />
            <datalist id={listId}>
              {shape.details.map((d) => (
                <option key={d} value={d}>
                  {detailLabel(d)}
                </option>
              ))}
            </datalist>
          </Labelled>
          <Labelled label="Is">
            {check.field === "provider" ? (
              <SelectBox<string>
                label="Which donation service"
                value={String(check.equals)}
                choices={SERVICE_CHOICES.filter((c) => c.value !== "")}
                onChange={(equals) => set({ ...check, equals })}
              />
            ) : (
              <TextBox
                label="Its value"
                value={shownValue(check.equals)}
                tidy={(v) => shownValue(typedValue(v))}
                onChange={(v) => set({ ...check, equals: typedValue(v) })}
              />
            )}
          </Labelled>
          {check.field !== "provider" && <p className="small dim">true, false and numbers are compared as they are.</p>}
        </>
      );
    }
    case "firstTimeChatter":
      return <SeenChattersFields focus={focus} />;
    default:
      return null;
  }
}

/** What "First time in your chat" means, under its name. */
const FIRST_TIME_WHY = "The first time ShowSteward has seen them in your chat (it starts counting when you first connect).";

/** "First time in your chat": how many viewers ShowSteward has seen, and forgetting them. */
function SeenChattersFields({ focus }: { focus: string }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [confirm, dialog] = useConfirm();
  const [count, setCount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let current = true;
    void bridge.request("rules.seenChatters", {}).then(
      (r) => current && setCount(r.count),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [bridge]);
  async function forget(): Promise<void> {
    const ok = await confirm({
      title: "Forget who has chatted?",
      body: "Everyone counts as a first-time chatter again, your regulars too. This cannot be undone.",
      confirmLabel: "Forget",
      icon: "trash",
    });
    if (!ok) return;
    setBusy(true);
    try {
      await bridge.request("rules.forgetChatters", {});
      setCount(0);
      toaster.show({ kind: "done", title: "Forgot who has chatted", text: "Everyone counts as new in your chat again." });
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not forgotten", text: failureText(err, "change") });
    } finally {
      setBusy(false);
    }
  }
  const seen =
    count === null
      ? "ShowSteward keeps the Twitch ID of each viewer it sees in your chat, and nothing else. It is stored locally on this computer, and we have no access to it."
      : `ShowSteward has seen ${count.toLocaleString("en-GB")} ${count === 1 ? "viewer" : "viewers"} in your chat. It keeps their Twitch IDs and nothing else, stored locally on this computer, and we have no access to them.`;
  return (
    <>
      <p className="small muted">{seen} You and chat bots never count.</p>
      <div className="row">
        <Button label="Forget who has chatted" icon="trash" size="sm" disabled={busy} data-re-focus={focus} onClick={() => void forget()} />
      </div>
      {dialog}
    </>
  );
}

const MOMENT_WHY = "A variation is chosen from the event alone, so it cannot use this check.";

/**
 * A list of checks with its "Add a check" menu: the rule's own, a group's, or an alert
 * variation's (a "first" case). Block keys are `keyBase` and the index ("c0", "c0.1").
 */
export function CheckList({
  checks,
  update,
  keyBase,
  menuId,
  menuFocus,
  depth,
  allowMoment,
  empty,
  head,
}: {
  /** The column's heading: Add goes at its end instead of under the list (the Checks column). */
  head?: ReactNode;
  checks: readonly Condition[];
  update: UpdateChecks;
  keyBase: string;
  menuId: string;
  menuFocus?: string;
  depth: number;
  allowMoment: boolean;
  empty?: string;
}): ReactElement {
  const api = useEditor();
  const points = pointsNameOf(api.draft.triggers, api.labels);
  const full = checks.length >= api.limits.maxConditions;
  const addFocus = menuFocus ?? `add-check-${keyBase}`;
  const chat = api.draft.triggers.length === 0 || api.draft.triggers.some((t) => t.event === "chat.message" || t.event === "chat.command");
  const add = (kind: CheckKind): void => {
    const index = checks.length;
    update((list) => [...list, newCheck(kind, api.draft.triggers, { scene: api.scenes[0] ?? null })]);
    // "First time in your chat" opens only on request: its settings are the list it keeps.
    const fields = kind !== "live" && kind !== "firstChat" && kind !== "firstTimeChatter";
    if (fields) api.setOpen(`${keyBase}${index}`, true);
    api.focusLater(fields ? `${keyBase}${index}:field` : `${keyBase}${index}:head`);
    api.announce(`Check added: ${CHECK_MENU.find((c) => c.kind === kind)?.label ?? kind}.`);
  };
  const remove = (index: number): void => {
    update((list) => list.filter((_, i) => i !== index));
    for (let i = index; i < checks.length; i++) api.setOpen(`${keyBase}${i}`, api.isOpen(`${keyBase}${i + 1}`));
    api.focusLater(checks.length > 1 ? `${keyBase}${Math.min(index, checks.length - 2)}:head` : addFocus);
    api.announce("Check removed.");
  };
  const why = (kind: CheckKind): string | undefined => {
    if (
      !allowMoment &&
      (kind === "live" ||
        kind === "cooldown" ||
        kind === "chatActivity" ||
        kind === "timeOfDay" ||
        kind === "obsScene" ||
        kind === "firstChat" ||
        kind === "firstTimeChatter")
    )
      return MOMENT_WHY;
    if ((kind === "firstChat" || kind === "firstTimeChatter") && !chat) return "Only for a rule started by a chat message or a command.";
    if (kind === "group" && depth >= MAX_GROUP_DEPTH) return "Groups go at most three deep.";
    return undefined;
  };
  const menu = (
    <RuleMenu
      id={menuId}
      label="Add a check"
      buttonLabel={head ? "Add" : "Add a check"}
      focusKey={addFocus}
      disabled={full}
      disabledWhy={`A list of checks can have at most ${api.limits.maxConditions} checks.`}
      groups={[
        {
          heading: null,
          entries: CHECK_MENU.map((c) => {
            const unavailable = why(c.kind);
            return { label: c.label, icon: CHECK_ICONS[c.kind] ?? "filter", onSelect: () => add(c.kind), ...(unavailable ? { unavailable } : {}) };
          }),
        },
      ]}
    />
  );
  return (
    <>
      {head && (
        <div className="row re-col-head">
          {head}
          <span className="spacer" />
          {menu}
        </div>
      )}
      {checks.length === 0 && empty && <p className="small muted re-empty">{empty}</p>}
      {checks.map((c, i) => {
        const key = `${keyBase}${i}`;
        const hasFields = c.kind !== "firstChat";
        const moment = !allowMoment && isMomentCheck(c);
        return (
          <Block
            key={i}
            blockKey={key}
            icon={CHECK_ICONS[c.kind] ?? "filter"}
            title={conditionTitle(c, points, api.labels.roleName)}
            detail={moment ? MOMENT_WHY : c.kind === "firstTimeChatter" ? FIRST_TIME_WHY : null}
            fields={
              hasFields ? (
                <CheckFields
                  check={c}
                  update={(fn) => update((list) => list.map((x, j) => (j === i ? fn(x) : x)))}
                  focus={`${key}:field`}
                  blockKey={key}
                  depth={depth}
                  allowMoment={allowMoment}
                />
              ) : null
            }
            removeLabel={`Remove the check ${conditionTitle(c, points, api.labels.roleName)}`}
            onRemove={() => remove(i)}
          />
        );
      })}
      {!head && menu}
    </>
  );
}

export function ChecksColumn(): ReactElement {
  const api = useEditor();
  const { checks, checksMode } = api.draft;
  return (
    <section className="rule-col re-col" aria-labelledby="re-checks">
      {/* The mock-up's heading (decision 62, commands-rule-editor): "Run when" in it, and Add at its end. */}
      <CheckList
        head={
          <>
            <Icon name="filter" size="sm" />
            <h2 id="re-checks" className="re-col-title">
              Checks
            </h2>
            <Segmented
              label="Run when"
              className="re-seg re-run-when"
              value={checksMode === "all" ? 0 : 1}
              options={[{ label: "all must pass" }, { label: "any one" }]}
              onChange={(i) => api.change((d) => ({ ...d, checksMode: i === 0 ? "all" : "any" }))}
            />
          </>
        }
        checks={checks}
        update={(fn) => api.change((d) => ({ ...d, checks: fn(d.checks) }))}
        keyBase="c"
        menuId="check"
        menuFocus="add-check"
        depth={0}
        allowMoment
        empty="No checks: the rule always runs."
      />
    </section>
  );
}
