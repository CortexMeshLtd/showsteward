/** The rule editor's last column: the steps a rule takes, in order, and adding, moving, copying and removing them (D-10). */
import { createContext, type DragEvent, type ReactElement, type ReactNode, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ActionNode, Condition } from "@showsteward/protocol";
import { Button, Icon, MenuButton, type MenuItem, useToaster } from "@showsteward/ui";
import { useTopic } from "../bridge.js";
import {
  getIn,
  innerLists,
  insertStep,
  moveStep,
  newAction,
  newGroup,
  type NodePath,
  removeStep,
  replaceStep,
  setIn,
  shapeOf,
  stepNumber,
  stepPath,
  stepsAt,
} from "./rule-form.js";
import { actionMenu, columnOrder, REWARD_DONE_NEEDS_REWARD, stepDetail, stepTitle, triggerGives } from "./rule-words.js";
import { useLightsStart } from "./lights-fields.js";
import { useReadAloud } from "../read-aloud/read-aloud-step.js";
import { DISCORD_NOT_CONNECTED } from "./discord-step-words.js";
import { createPlaces, placeBack } from "../shell/put-back.js";
import { chanceWords, copiedStep, type CopiedStep, copyStep, createStepNames, everyStep, findStep, listExists, onCopiedStep, pasteable } from "./step-tools.js";
import { Block, Labelled, listKey, type MenuEntry, MessageBox, NumberBox, pathKey, RuleMenu, TextBox, useEditor } from "./rule-inputs.js";
import { ACTION_ICONS, ActionFields, stepIcon } from "./rule-step-fields.js";
import { CheckList } from "./rule-checks.js";

/** The dots: drag to move, or focus them and use the up and down arrow keys. */
function Grip({
  list,
  index,
  count,
  title,
  onArm,
  move,
}: {
  list: NodePath;
  index: number;
  count: number;
  title: string;
  onArm: (armed: boolean) => void;
  /** Moves the step to `to` in its list (in range), keeping the open step open. */
  move: (to: number) => void;
}): ReactElement {
  const api = useEditor();
  const key = pathKey(stepPath(api.draft.actions, list, index));
  const go = (to: number): void => {
    if (to < 0 || to >= count || to === index) return;
    move(to);
  };
  return (
    <button
      className="re-grip"
      type="button"
      data-re-focus={`${key}:grip`}
      aria-label={`Move ${title}, step ${index + 1} of ${count}`}
      aria-describedby="re-grip-help"
      title="Drag to move, or use the up and down arrow keys"
      onPointerDown={() => onArm(true)}
      onPointerUp={() => onArm(false)}
      onKeyDown={(event) => {
        if (event.key === "ArrowUp" || event.key === "ArrowDown") {
          event.preventDefault();
          go(index + (event.key === "ArrowUp" ? -1 : 1));
        } else if (event.key === "Home" || event.key === "End") {
          event.preventDefault();
          go(event.key === "Home" ? 0 : count - 1);
        }
      }}
    >
      <Icon name="grip" size="sm" />
    </button>
  );
}

/** "Add a step"'s entries. `opens`: the new step has settings to fill in. */
export function actionGroups(
  menu: ReturnType<typeof actionMenu>,
  start: Parameters<typeof newAction>[1],
  add: (node: ActionNode, opens: boolean, words: string) => void,
): { heading: string | null; entries: MenuEntry[]; column?: number }[] {
  return columnOrder([
    ...menu.map((g) => ({
      heading: g.heading,
      column: g.column,
      entries: g.items.map((item): MenuEntry => ({
        label: item.label,
        icon: ACTION_ICONS[item.action] ?? (g.heading === "Music" ? "music" : g.heading === "Twitch" ? "megaphone" : "play"),
        ...(item.unavailable ? { unavailable: item.unavailable } : {}),
        ...(item.note ? { note: item.note } : {}),
        // Decision record 38: "New" until used once.
        ...(item.isNew ? { newKey: `action:${item.action}` } : {}),
        onSelect: () => add(newAction(item.action, start), true, item.label),
      })),
    })),
    {
      heading: "Arrange",
      column: 2,
      entries: [
        { label: "Do several at the same time", icon: "layers", onSelect: () => add(newGroup("parallel"), false, "At the same time") },
        { label: "Pick one at random", icon: "shuffle", onSelect: () => add(newGroup("random"), false, "One at random") },
        { label: "Set a text for later steps", icon: "type", onSelect: () => add(newGroup("set"), true, "A text") },
      ] satisfies MenuEntry[],
    },
  ]);
}

/** The step that was copied last, in every list of the window (UX-058's Paste). */
function useCopied(): CopiedStep | null {
  return useSyncExternalStore(onCopiedStep, copiedStep);
}

/**
 * Which steps "one step open at a time" covers: every step under the top list ([]) in the rule and
 * command editors; only the steps inside its group where a page draws the top steps itself (a running
 * order part's things open and close by their own rows).
 */
const StepScope = createContext<NodePath | null>(null);
const inScope = (scope: NodePath, path: NodePath): boolean => path.length > scope.length && scope.every((part, i) => path[i] === part);

/** How long a deleted step can be brought back (UX-058: "Undo for 10 s"). */
const UNDO_MS = 10_000;

/**
 * What a step list does to its steps: add, remove (with Undo), move, duplicate, copy and paste.
 * After each change the step that was open is the only one open, wherever it went (one step open at
 * a time), and the focus goes where the change is.
 */
function useStepOps(list: NodePath): StepOps {
  const api = useEditor();
  const toaster = useToaster();
  const scope = useContext(StepScope) ?? list;
  // The editor as last drawn, for an Undo pressed later.
  const latest = useRef(api);
  latest.current = api;
  const undos = useRef(new Set<number>());
  // An Undo that can no longer reach its list goes with it.
  useEffect(() => {
    const pending = undos.current;
    return () => {
      for (const id of pending) toaster.dismiss(id);
      pending.clear();
    };
  }, [toaster]);

  const steps = stepsAt(api.draft.actions, list);
  const [names] = useState(createStepNames);
  const [places] = useState(createPlaces);
  names.follow(steps);
  const lkey = listKey(list);
  const scoped = (tree: ActionNode): { node: ActionNode; path: NodePath }[] => everyStep(tree).filter((s) => inScope(scope, s.path));
  const openNode = (tree: ActionNode): ActionNode | null => scoped(tree).find((s) => latest.current.isOpen(pathKey(s.path)))?.node ?? null;
  /** Only `keep` open (or none), in its place in `after`. */
  const reopen = (before: ActionNode, after: ActionNode, keep: ActionNode | null): void => {
    const ed = latest.current;
    const target = keep ? findStep(after, keep) : null;
    const targetKey = target ? pathKey(target) : null;
    for (const key of new Set([...scoped(before), ...scoped(after)].map((s) => pathKey(s.path)))) if (key !== targetKey) ed.setOpen(key, false);
    if (targetKey) ed.setOpen(targetKey, true);
  };
  /** Changes the steps; `keep` stays (or becomes) the open step. Gives the steps as they will be. */
  const apply = (change: (tree: ActionNode) => ActionNode, keep: (before: ActionNode) => ActionNode | null): ActionNode => {
    const ed = latest.current;
    const before = ed.draft.actions;
    const after = change(before);
    ed.change((d) => ({ ...d, actions: change(d.actions) }));
    reopen(before, after, keep(before));
    return after;
  };
  const keyAt = (tree: ActionNode, index: number): string => pathKey(stepPath(tree, list, index));

  const add = (node: ActionNode, opens: boolean, words: string, at?: number): void => {
    const index = at ?? stepsAt(latest.current.draft.actions, list).length;
    const after = apply(
      (t) => insertStep(t, list, index, node),
      (before) => (opens ? node : openNode(before)),
    );
    const key = keyAt(after, index);
    latest.current.focusLater(opens ? `${key}:field` : `${key}:head`);
    latest.current.announce(`${words} added.`);
  };
  /** `name` and `order`: which step it was, and the list's order when it was taken out (shell/put-back.ts). */
  const putBack = (node: ActionNode, name: string, order: readonly string[], title: string): void => {
    const ed = latest.current;
    // Lesson 98: back in the same list, between the same steps, as the same step; not if its group has gone.
    if (!listExists(ed.draft.actions, list)) {
      ed.announce(`${title} can't be put back: the group it was in has gone.`);
      return;
    }
    const at = placeBack(names.follow(stepsAt(ed.draft.actions, list)), name, order);
    const after = apply(
      (t) => insertStep(t, list, at, node),
      (before) => openNode(before),
    );
    ed.focusLater(`${keyAt(after, at)}:head`);
    ed.announce(`${title} put back.`);
  };
  const remove = (index: number, title: string): void => {
    const now = stepsAt(latest.current.draft.actions, list);
    const node = now[index];
    if (!node) return;
    const ids = names.follow(now);
    const order = places.order(ids);
    const after = apply(
      (t) => removeStep(t, list, index),
      (before) => {
        const open = openNode(before);
        return open === node ? null : open;
      },
    );
    const left = stepsAt(after, list).length;
    latest.current.focusLater(left > 0 ? `${keyAt(after, Math.min(index, left - 1))}:head` : `add-action-${lkey}`);
    latest.current.announce(`${title} deleted. Undo puts it back.`);
    let toast = 0;
    toast = toaster.show({
      kind: "info",
      title: "Step deleted",
      text: title,
      lifetimeMs: UNDO_MS,
      action: { label: "Undo", run: () => putBack(node, ids[index]!, order, title) },
      onClose: () => undos.current.delete(toast),
    });
    undos.current.add(toast);
  };
  const move = (index: number, to: number, focus: "grip" | "more"): void => {
    const count = stepsAt(latest.current.draft.actions, list).length;
    if (to < 0 || to >= count || to === index) return;
    const after = apply(
      (t) => moveStep(t, list, index, to),
      (before) => openNode(before),
    );
    latest.current.focusLater(`${keyAt(after, to)}:${focus}`);
    latest.current.announce(`Moved to ${to + 1} of ${count}.`);
  };
  const duplicate = (index: number, title: string): void => {
    const node = stepsAt(latest.current.draft.actions, list)[index];
    if (!node) return;
    const copy = structuredClone(node);
    const after = apply(
      (t) => insertStep(t, list, index + 1, copy),
      (before) => openNode(before),
    );
    latest.current.focusLater(`${keyAt(after, index + 1)}:head`);
    latest.current.announce(`${title} duplicated: the copy is step ${index + 2}.`);
  };
  const copy = (index: number, title: string): void => {
    const node = stepsAt(latest.current.draft.actions, list)[index];
    if (!node) return;
    copyStep(node, title);
    toaster.show({ kind: "done", title: "Step copied", text: `Paste "${title}" from any Add menu.` });
  };
  const paste = (step: CopiedStep, at?: number): void => add(pasteable(step), false, `"${step.title}"`, at);
  /** Opens one step and closes every other (UX-058: one step open at a time). */
  const toggle = (index: number, open: boolean): void => {
    const ed = latest.current;
    const node = stepsAt(ed.draft.actions, list)[index];
    if (!node) return;
    if (!open) ed.setOpen(keyAt(ed.draft.actions, index), false);
    else reopen(ed.draft.actions, ed.draft.actions, node);
  };
  return { steps, lkey, add, remove, move, duplicate, copy, paste, toggle };
}

interface StepOps {
  steps: ActionNode[];
  lkey: string;
  add: (node: ActionNode, opens: boolean, words: string, at?: number) => void;
  remove: (index: number, title: string) => void;
  move: (index: number, to: number, focus: "grip" | "more") => void;
  duplicate: (index: number, title: string) => void;
  copy: (index: number, title: string) => void;
  paste: (step: CopiedStep, at?: number) => void;
  toggle: (index: number, open: boolean) => void;
}

/** What a new step starts with in this rule, and "Add a step"'s entries for a list. */
function useAddMenu(add: (node: ActionNode, opens: boolean, words: string) => void): ReturnType<typeof actionGroups> {
  const api = useEditor();
  const hasCommand = api.draft.triggers.some((t) => t.event === "chat.command");
  const hasChat = api.draft.triggers.some((t) => t.event === "chat.command" || t.event === "chat.message");
  const usualSpeed = useReadAloud()?.settings.usualSpeed ?? 1;
  // Decision record 63: each app's first room, area or light, and whether it is connected.
  const lights = useLightsStart();
  // Decision record 34: Post to Discord is greyed until a webhook works (S-17-discord).
  const discord = useTopic("discord.state");
  const discordWhy = discord?.hook && !discord.needs ? null : DISCORD_NOT_CONNECTED;
  const start = {
    hueTarget: lights.hueTarget,
    haTarget: lights.haTarget,
    speed: usualSpeed,
    chat: hasChat,
    animation: api.catalogue?.groups.flatMap((g) => g.animations)[0]?.id ?? null,
    scene: api.scenes[0] ?? null,
    sound: api.catalogue?.sounds[0]?.id ?? null,
    viewer: shapeOf(api.draft.triggers).viewer,
  };
  // "Mark a reward as done" works only for a reward ShowSteward made (Twitch's Update Redemption Status).
  const rewardTriggers = api.draft.triggers.filter((t) => t.event === "twitch.reward.redeemed");
  const madeOnTwitch = rewardTriggers.map((t) => (t.reward?.id ? api.rewards.find((r) => r.id === t.reward?.id) : undefined));
  const rewardDoneWhy =
    rewardTriggers.length === 0
      ? REWARD_DONE_NEEDS_REWARD
      : madeOnTwitch.every((r) => r !== undefined && !r.madeHere)
        ? `"${madeOnTwitch[0]?.title ?? ""}" was made on Twitch: Twitch lets only the app that made a reward mark it as done.`
        : null;
  return actionGroups(actionMenu(api.installed, hasCommand, rewardDoneWhy, hasChat, { ...lights.why, discord: discordWhy }), start, add);
}

/**
 * A list's own Add buttons (the mock-up's "Add a step" and "Add a wait", and "Paste" once a step was
 * copied). The top list's go in its column's heading (ActionsColumn, the command editor's "What it
 * does"); StepList draws them under the list when it is not told otherwise.
 */
export function StepAdds({ list }: { list: NodePath }): ReactElement {
  const ops = useStepOps(list);
  const groups = useAddMenu(ops.add);
  const copied = useCopied();
  return (
    <div className="row re-add-row">
      <RuleMenu id={`action-${ops.lkey}`} label="Add a step" buttonLabel="Add a step" focusKey={`add-action-${ops.lkey}`} groups={groups} />
      <button className="btn ghost sm" type="button" data-re-focus={`add-wait-${ops.lkey}`} onClick={() => ops.add(newGroup("wait"), false, "Wait")}>
        <Icon name="clock" size="sm" />
        <span>Add a wait</span>
      </button>
      {copied && (
        <button className="btn ghost sm re-paste" type="button" title={`Paste "${copied.title}"`} onClick={() => ops.paste(copied)}>
          <Icon name="copy" size="sm" />
          <span className="truncate">{`Paste "${copied.title}"`}</span>
        </button>
      )}
    </div>
  );
}

/** One "Add" in a group's branch (UX-058): a step from the full list, a wait, or what was copied. */
function BranchAdd({ list, name }: { list: NodePath; name: string }): ReactElement {
  const api = useEditor();
  const ops = useStepOps(list);
  const groups = useAddMenu(ops.add);
  const copied = useCopied();
  const button = useRef<HTMLButtonElement>(null);
  const items = (): MenuItem[] => [
    { label: "A step", icon: "play", hint: "the full list", onSelect: () => api.setOpenMenu(`action-${ops.lkey}`) },
    { label: "A wait", icon: "clock", onSelect: () => ops.add(newGroup("wait"), false, "Wait") },
    ...(copied ? [{ label: `Paste "${copied.title}"`, icon: "copy" as const, divider: true, title: copied.title, onSelect: () => ops.paste(copied) }] : []),
  ];
  return (
    <div className="row re-add-row re-branch-add">
      <MenuButton
        label={`Add to ${name.toLowerCase()}`}
        align="left"
        className="re-add-menu"
        trigger={
          <button ref={button} className="btn ghost sm" type="button" aria-label={`Add to ${name.toLowerCase()}`} data-re-focus={`add-action-${ops.lkey}`}>
            <Icon name="plus" size="sm" />
            <span>Add</span>
          </button>
        }
        items={items}
      />
      <RuleMenu
        id={`action-${ops.lkey}`}
        label="Add a step"
        buttonLabel="Add a step"
        focusKey={`add-action-${ops.lkey}`}
        groups={groups}
        opener={() => button.current}
      />
    </div>
  );
}

/** A step's ⋯ menu (UX-058, mock-up commands-editor-steps "after, step menu"). */
function stepMenu(ops: StepOps, index: number, count: number, title: string, key: string, node: ActionNode): ReactElement {
  return (
    <MenuButton
      label={title}
      align="right"
      className="re-step-menu"
      trigger={
        <Button
          label={`More for ${title}`}
          icon="more"
          iconOnly
          variant="ghost"
          size="sm"
          title="More"
          asWritten
          className="re-more"
          data-re-focus={`${key}:more`}
        />
      }
      items={() => [
        { label: "Duplicate this step", icon: "copy", onSelect: () => ops.duplicate(index, title) },
        { label: "Copy", icon: "copy", onSelect: () => ops.copy(index, title) },
        { label: "Move to the top", icon: "up", onSelect: () => ops.move(index, 0, "more"), ...(index === 0 ? { later: "already first" } : {}) },
        {
          label: "Move to the bottom",
          icon: "down",
          onSelect: () => ops.move(index, count - 1, "more"),
          ...(index === count - 1 ? { later: "already last" } : {}),
        },
        ...(node.type === "wait"
          ? []
          : [{ label: "Add a wait after it", icon: "clock" as const, onSelect: () => ops.add(newGroup("wait"), false, "Wait", index + 1) }]),
        { label: "Delete", icon: "trash", danger: true, divider: true, hint: "Undo for 10 s", onSelect: () => ops.remove(index, title) },
      ]}
    />
  );
}

/**
 * A step list: a sequence's steps, each a one-line row with its ⋯ menu, and its Add buttons. The top
 * list keeps "Add a step" and "Add a wait" (under it, or where `adds` is false, wherever the page puts
 * StepAdds); a group's branch has one "Add" (`name`: the branch, "Together 1").
 */
export function StepList({ list, top = false, adds = true, name }: { list: NodePath; top?: boolean; adds?: boolean; name?: string }): ReactElement {
  const api = useEditor();
  const ops = useStepOps(list);
  const { steps } = ops;
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const [armed, setArmed] = useState<number | null>(null);
  const setAt = (index: number, next: ActionNode): void => api.change((d) => ({ ...d, actions: replaceStep(d.actions, list, index, next) }));

  const dropProps = (index: number) => ({
    onDragOver: (event: DragEvent) => {
      if (dragFrom === null) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      setDragOver(index);
    },
    onDrop: (event: DragEvent) => {
      if (dragFrom === null) return;
      event.preventDefault();
      event.stopPropagation();
      const from = dragFrom;
      setDragFrom(null);
      setDragOver(null);
      if (from !== index) ops.move(from, index, "grip");
    },
  });

  const outer = useContext(StepScope);
  return (
    <StepScope.Provider value={outer ?? (top ? [] : list)}>
      <div className={top ? "col re-steps re-top-steps" : "col re-steps"} data-re-list={ops.lkey}>
        {steps.map((node, i) => {
          const path = stepPath(api.draft.actions, list, i);
          const key = pathKey(path);
          const title = stepTitle(node, api.labels);
          const grip = (
            <Grip list={list} index={i} count={steps.length} title={title} onArm={(on) => setArmed(on ? i : null)} move={(to) => ops.move(i, to, "grip")} />
          );
          const drag = {
            // Only while the dots are held, so text in the step can still be selected.
            draggable: armed === i,
            onDragStart: (event: DragEvent) => {
              event.stopPropagation();
              if (armed !== i) return;
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData("text/plain", title);
              setDragFrom(i);
            },
            onDragEnd: () => {
              setArmed(null);
              setDragFrom(null);
              setDragOver(null);
            },
            ...dropProps(i),
          };
          const over = dragOver === i && dragFrom !== null && dragFrom !== i ? (dragFrom < i ? " re-drop-after" : " re-drop-before") : "";
          if (node.type === "wait") {
            return (
              <div key={i} className={`wait re-wait${over}`} role="group" aria-label={title} data-re-key={key} {...drag}>
                {grip}
                <Icon name="clock" size="sm" />
                <span>then wait</span>
                <NumberBox
                  label="Wait, in seconds"
                  focusKey={`${key}:head`}
                  min={0}
                  max={3600}
                  decimals
                  value={node.ms / 1000}
                  onCommit={(n) => n !== null && setAt(i, { type: "wait", ms: Math.round(n * 1000) })}
                />
                <span>seconds</span>
                <Button
                  label={`Remove the wait of ${title.replace(/^Wait /, "")}`}
                  asWritten
                  icon="x"
                  iconOnly
                  variant="ghost"
                  size="sm"
                  title="Remove"
                  onClick={() => ops.remove(i, title)}
                />
              </div>
            );
          }
          const thumb = node.type === "action" && node.action === "overlay.animation";
          const detail = stepDetail(node, api.labels);
          let fields: ReactNode | null = null;
          let inner: ReactNode = null;
          if (node.type === "action") fields = <ActionFields node={node} set={(next) => setAt(i, next)} focus={`${key}:field`} />;
          else if (node.type === "set")
            fields = (
              <>
                <Labelled label="Name">
                  <TextBox
                    label="Name of the text"
                    mono
                    focusKey={`${key}:field`}
                    value={node.name}
                    onChange={(name) => setAt(i, { ...node, name: name.trim() })}
                  />
                </Labelled>
                <MessageBox label="The text" value={node.template} onChange={(template) => setAt(i, { ...node, template })} />
                <p className="small dim">{`Later steps can use {${node.name || "name"}}.`}</p>
              </>
            );
          else inner = <GroupLists node={node} path={path} />;
          return (
            <div key={i} className={`re-step${over}`} {...drag}>
              <Block
                blockKey={key}
                icon={thumb ? undefined : stepIcon(node)}
                number={top ? (stepNumber(api.draft.actions, i) ?? undefined) : undefined}
                title={title}
                detail={detail}
                detailRepeats={fields !== null && detail !== null && /^["“]/.test(detail)}
                fields={fields}
                menu={stepMenu(ops, i, steps.length, title, key, node)}
                onToggle={(open) => ops.toggle(i, open)}
                grip={grip}
                className={inner ? "re-group" : undefined}
              >
                {inner}
              </Block>
            </div>
          );
        })}
        {top
          ? adds && (
              <div className="re-add-end" {...(steps.length ? dropProps(steps.length - 1) : {})}>
                <StepAdds list={list} />
              </div>
            )
          : adds && <BranchAdd list={list} name={name ?? "this list"} />}
        {top && (
          <p className="small dim re-grip-help" id="re-grip-help">
            Drag by the dots to reorder, or focus the dots and use the up and down arrow keys. Steps run one after another; a wait holds everything below it.
            Each step's ⋯ menu can duplicate, copy, move or delete it.
          </p>
        )}
      </div>
    </StepScope.Provider>
  );
}

/** Inside a group step: its lists (each branch, choice or case), each with its own steps; side by side when each has the room. */
export function GroupLists({ node, path }: { node: ActionNode; path: NodePath }): ReactElement {
  const api = useEditor();
  const lists = innerLists(node, path);
  const setNode = (next: ActionNode): void => api.change((d) => ({ ...d, actions: setIn(d.actions, path, next) }));
  const weights = node.type === "random" ? node.choices.map((c) => c.weight) : [];
  const outer = useContext(StepScope);
  return (
    <StepScope.Provider value={outer ?? path}>
      <div className="col re-inner">
        <div className="re-branches" data-n={lists.length}>
          {lists.map((inner, i) => {
            const isCase = node.type === "first" && inner.when !== undefined;
            const removable =
              (node.type === "parallel" && node.branches.length > 1) ||
              (node.type === "random" && node.choices.length > 1) ||
              (isCase && node.type === "first" && node.cases.length > 1);
            const whenPath = [...path, "cases", i, "when"];
            return (
              <div key={inner.list.join(".")} className="col re-branch" role="group" aria-label={inner.label || undefined}>
                {inner.label && (
                  <div className="row re-branch-head">
                    <b className="small">{inner.label}</b>
                    {inner.when && (
                      <span className="small muted truncate">{inner.when.length ? "When all of these pass" : "Always, when no case above fits"}</span>
                    )}
                    {node.type === "random" && inner.weight !== undefined && (
                      <span className="row re-weight">
                        <span className="small muted">chance</span>
                        <NumberBox
                          label={`Chance of ${inner.label.toLowerCase()}`}
                          min={0}
                          max={1000}
                          value={inner.weight}
                          onCommit={(n) =>
                            n !== null &&
                            node.type === "random" &&
                            setNode({ ...node, choices: node.choices.map((c, j) => (j === i ? { ...c, weight: n } : c)) })
                          }
                        />
                        {/* What the chance means against the others' (the mock-up's "2 in 3"). */}
                        <span className="small muted re-chance" aria-live="polite">
                          {chanceWords(inner.weight, weights)}
                        </span>
                      </span>
                    )}
                    <span className="spacer" />
                    {removable && (
                      <Button
                        label={`Remove ${inner.label.toLowerCase()}`}
                        asWritten
                        icon="x"
                        iconOnly
                        variant="ghost"
                        size="sm"
                        title="Remove"
                        className="re-branch-remove"
                        onClick={() =>
                          setNode(
                            node.type === "parallel"
                              ? { ...node, branches: node.branches.filter((_, j) => j !== i) }
                              : node.type === "random"
                                ? { ...node, choices: node.choices.filter((_, j) => j !== i) }
                                : node.type === "first"
                                  ? { ...node, cases: node.cases.filter((_, j) => j !== i) }
                                  : node,
                          )
                        }
                      />
                    )}
                  </div>
                )}
                {isCase && inner.when && (
                  <div className="col re-case-when" role="group" aria-label={`Checks for ${inner.label.toLowerCase()}`}>
                    <CheckList
                      checks={inner.when}
                      update={(fn) =>
                        api.change((d) => ({ ...d, actions: setIn(d.actions, whenPath, fn((getIn(d.actions, whenPath) as Condition[] | undefined) ?? [])) }))
                      }
                      keyBase={`${pathKey(path)}~case${i}.`}
                      menuId={`check-${pathKey(path)}~case${i}`}
                      depth={1}
                      allowMoment={false}
                      empty="No checks: this case always fits."
                    />
                  </div>
                )}
                <StepList list={inner.list} name={inner.label || "this list"} />
              </div>
            );
          })}
        </div>
        {node.type === "first" && (
          <Button
            label="Add another case"
            icon="plus"
            variant="ghost"
            size="sm"
            className="re-add-another"
            onClick={() => setNode({ ...node, cases: [...node.cases, { when: [], action: { type: "sequence", steps: [], stopOnError: false } }] })}
          />
        )}
        {(node.type === "parallel" || node.type === "random") && (
          <Button
            label={node.type === "parallel" ? "Add another group" : "Add another choice"}
            icon="plus"
            variant="ghost"
            size="sm"
            className="re-add-another"
            onClick={() =>
              setNode(
                node.type === "parallel"
                  ? { ...node, branches: [...node.branches, { type: "sequence", steps: [], stopOnError: false }] }
                  : { ...node, choices: [...node.choices, { weight: 1, action: { type: "sequence", steps: [], stopOnError: false } }] },
              )
            }
          />
        )}
      </div>
    </StepScope.Provider>
  );
}

/** "12 steps, top to bottom; a wait holds everything below it" (mock-up commands-rule-editor). */
export function stepsWords(actions: ActionNode): string {
  const count = stepsAt(actions, []).filter((s) => s.type !== "wait").length;
  if (count === 0) return "do this, top to bottom";
  return `${count === 1 ? "1 step" : `${count.toLocaleString("en-GB")} steps`}, top to bottom; a wait holds everything below it`;
}

export function ActionsColumn(): ReactElement {
  const api = useEditor();
  // Decision record 38 (S-17-triggers): what its new triggers give, under the steps.
  const gives = triggerGives(api.draft.triggers);
  return (
    <section className="rule-col re-col re-actions" aria-labelledby="re-actions">
      {/* The mock-up's heading: the count, then "Add a step" and "Add a wait" at its end. */}
      <div className="row re-col-head">
        <Icon name="play" size="sm" />
        <h2 id="re-actions" className="re-col-title">
          Actions
        </h2>
        <span className="small dim truncate re-col-sub">{stepsWords(api.draft.actions)}</span>
        <span className="spacer" />
        <StepAdds list={[]} />
      </div>
      <StepList list={[]} top adds={false} />
      {gives && gives.length > 0 && (
        <div className="row wrap re-gives">
          <span className="small muted">This trigger gives:</span>
          {gives.map((name) => (
            <span key={name} className="var">{`{${name}}`}</span>
          ))}
        </div>
      )}
    </section>
  );
}
