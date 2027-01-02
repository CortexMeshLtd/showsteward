/**
 * The command editor: audit mock-up commands-editor-steps (decision 62, UX-001 and UX-016, changing
 * decision record 4 at the owner's word). A command is edited as its own list of steps, the rule
 * editor's own (rules/rule-steps StepList, hosted with rules/steps-host), so it can grow without
 * leaving this screen and is never read-only. Its heading holds the name viewers type and its other
 * names; what it does comes first; under it, "When it runs" holds who can use it, the cooldowns, the price
 * (decision record 60), Mods skip and Only while live, with any other triggers and checks as chips. That card
 * is folded to one line that says what is set (command-when-format, decision 99), and opens by itself when
 * something in it is wrong. The preview shows the animation and every chat line the steps send, in order,
 * with the waits. A new command waits for Save;
 * from then on its changes save as they are made, typed ones as their box is left (decision 94). The
 * Core checks every command and its words show next to what they are about.
 *
 * The Core keeps the price round the steps, its check last, and whatever else the rule editor gave the
 * command (packages/core/src/commands/compile.ts), so nothing done in either editor is lost in the other.
 * "Open in the rule editor" stays under the preview, for Running and Test this rule.
 */
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FocusEvent, type ReactElement } from "react";
import type {
  ActionNode,
  AlertPreview,
  AlertsCatalogue,
  ChatCommandMessage,
  CommandGroupMessage,
  CommandPermissionLevel,
  CommandsList,
  Condition,
  Trigger,
} from "@showsteward/protocol";
import { Badge, Banner, Button, EditorFooter, Icon, PageHeader, Segmented, Switch, useConfirm, useToaster } from "@showsteward/ui";
import { PlayButton, PreviewStage } from "../alerts/alert-preview.js";
import { playBlocked, type PreviewStatus } from "../alerts/alerts-format.js";
import { useBridge, useTopic } from "../bridge.js";
import {
  clockText,
  commandErrorField,
  commandStepProblems,
  sendableSteps,
  countText,
  failureText,
  fillReply,
  minutesText,
  sharedCooldownWords,
  PERMISSION_CHOICES,
  placeholderChips,
  readNumber,
  sameCommandForm,
  savedText,
  stripBang,
  usesLine,
  type CommandField,
} from "./commands-format.js";
import { roleLetInLine } from "./builtin-format.js";
import { findAnimation, useCommandTest } from "./commands-list.js";
import { ErrorLine, invalidProps } from "./commands-ui.js";
import { openRuleEditor, ruleRoute } from "../rules/rule-routes.js";
import { conditionTitle, runByWords, triggerTitle, whoRuns } from "../rules/rule-words.js";
import { ChecksColumn } from "../rules/rule-checks.js";
import { EditorContext, pathKey, type EditorApi } from "../rules/rule-inputs.js";
import { StepAdds, StepList, stepsWords } from "../rules/rule-steps.js";
import { TriggersColumn } from "../rules/rule-triggers.js";
import { newDraft, type RuleDraft } from "../rules/rule-form.js";
import { readAloudStepOf } from "../rules/read-aloud-words.js";
import { useStepsHost } from "../rules/steps-host.js";
import { useLeaveGuard } from "../shell/leave-guard.js";
import { useFormSaver } from "../shell/form-saver.js";
import { typingIn } from "../shell/typing.js";
import { ChangedElsewhere, clashReason } from "../shell/newer-version.js";
import { COMMAND_SAMPLE } from "../read-aloud/read-aloud-format.js";
import { ReadAloudPreview } from "../read-aloud/read-aloud-preview.js";
import { studioCrumbs } from "../studio/studio-routes.js";
import { CommandPriceSection, priceFormOf, priceOut, priceProblem, type PriceForm } from "./command-price.js";
import { OwnRolesPicker, pickedRoleNames, useOwnRoles } from "./own-roles.js";
import { deleteGroupQuestion, groupDefaults } from "./command-groups-format.js";
import { refusedInWhen, whenItRunsWords } from "./command-when-format.js";
import { GroupDialog } from "./group-dialog.js";
import { SharedCooldownDialog } from "./shared-cooldown.js";
import { MakeItASound } from "../sounds/sounds-links.js";

export interface CommandEditorProps {
  /** The command, or null for a new one. */
  command: ChatCommandMessage | null;
  data: () => CommandsList | null;
  /** The animations to pick from (the Alerts screens' catalogue); null if the Core did not send it. */
  catalogue: () => AlertsCatalogue | null;
  reload: () => Promise<void>;
  /** Fetches the lists and the animation catalogue again (a copy made to edit). */
  refresh: () => Promise<void>;
  /** A new command has been saved for the first time and has this id. */
  onSaved: (id: string) => void;
}

/** A new command starts with these (the Core's defaults are 10 s and 30 s). */
const NEW_COOLDOWN_SECONDS = 10;
const NEW_USER_COOLDOWN_SECONDS = 60;
const SAMPLE_VIEWER = "tin_can_tom";
/** S-13-roles' viewer whom a role lets in. */
const ROLE_VIEWER = "mossy_owl";
const SAMPLE_ARG = "rookwood";
const AUTOSAVE_MS = 700;

type Act = Extract<ActionNode, { type: "action" }>;

interface Values {
  name: string;
  aliases: string[];
  permission: CommandPermissionLevel;
  /** S-13 "Or anyone with" (decision record 63): role ids, kept while Everyone is chosen. */
  roles: string[];
  cooldown: string;
  userCooldown: string;
  modsSkip: boolean;
  liveOnly: boolean;
  enabled: boolean;
  /** S-13 "Costs points" (decision record 60). */
  price: PriceForm;
  /** What it does, top to bottom (UX-001). */
  steps: ActionNode[];
  /** "Also starts when": triggers besides its chat command. */
  extraTriggers: Trigger[];
  /** "Only if": its own checks, all of them or any one. */
  extraChecks: Condition[];
  checksMode: "all" | "any";
  /** S-13 "Group" (mock-up #S-13-groups): the group's id, or null for none. */
  group: string | null;
  /** In a group: "Use the group's" for who can use it, and for the cooldowns. */
  groupWho: boolean;
  groupWait: boolean;
}

/** A new command: one "Reply in chat", waiting for its words. */
const newSteps = (): ActionNode[] => [{ type: "action", action: "chat.command-reply", params: { text: "" } }];

/** The steps a command has; one from before steps were sent is made from its form, as the Core made it. */
function stepsOf(c: ChatCommandMessage | null): ActionNode[] {
  if (!c) return newSteps();
  if (c.steps) return c.steps;
  const steps: ActionNode[] = [];
  if (c.animation) steps.push({ type: "action", action: "overlay.animation", params: { animation: c.animation, lane: "effects", wait: Boolean(c.readAloud) } });
  if (c.reply) steps.push({ type: "action", action: "chat.command-reply", params: { text: c.reply } });
  if (c.readAloud) steps.push({ type: "action", action: "read-aloud", params: { ...c.readAloud, minAmount: null } });
  return steps;
}

/** Its own checks as the card shows them: one "any of these" check is shown as its parts, any one. */
function checksOf(c: ChatCommandMessage | null): { checks: Condition[]; mode: "all" | "any" } {
  const list = c?.extraChecks ?? [];
  const only = list.length === 1 ? list[0] : undefined;
  if (only?.kind === "any") return { checks: [...only.conditions], mode: "any" };
  return { checks: [...list], mode: "all" };
}
const checksOut = (checks: readonly Condition[], mode: "all" | "any"): Condition[] =>
  mode === "any" && checks.length > 1 ? [{ kind: "any", conditions: [...checks] }] : [...checks];

/** What the form shows for a command; for a new one, what it starts as. */
function formOf(c: ChatCommandMessage | null): Values {
  const { checks, mode } = checksOf(c);
  return {
    name: c ? `!${c.name}` : "",
    aliases: [...(c?.aliases ?? [])],
    permission: c?.permission ?? "everyone",
    roles: [...(c?.roles ?? [])],
    cooldown: String(c?.cooldownSeconds ?? NEW_COOLDOWN_SECONDS),
    userCooldown: minutesText(c?.userCooldownSeconds ?? NEW_USER_COOLDOWN_SECONDS),
    modsSkip: c?.modsSkipCooldown ?? true,
    liveOnly: c?.liveOnly ?? false,
    enabled: c?.enabled ?? true,
    price: priceFormOf(c?.price, c?.name ?? ""),
    steps: stepsOf(c),
    extraTriggers: [...(c?.extraTriggers ?? [])],
    extraChecks: checks,
    checksMode: mode,
    group: c?.group ?? null,
    groupWho: c?.groupWho ?? true,
    groupWait: c?.groupWait ?? true,
  };
}

/** Every action in the steps, in the order they come. */
function actionsIn(nodes: readonly ActionNode[]): Act[] {
  return nodes.flatMap((n): Act[] => {
    if (n.type === "action") return [n];
    if (n.type === "sequence") return actionsIn(n.steps);
    if (n.type === "parallel") return actionsIn(n.branches);
    if (n.type === "random") return actionsIn(n.choices.map((c) => c.action));
    if (n.type === "first") return actionsIn([...n.cases.map((c) => c.action), ...(n.otherwise ? [n.otherwise] : [])]);
    return [];
  });
}
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const isMessage = (a: Act): boolean => a.action === "chat.command-reply" || a.action === "chat.send";
/** A step with something in it: a chat step needs words. */
const meaningful = (steps: readonly ActionNode[]): boolean => actionsIn(steps).some((a) => !isMessage(a) || str(a.params.text).trim() !== "");

/** What the preview's chat card shows, in order: the chat lines the steps send, the waits between them, and what is read aloud. */
type PreviewLine = { kind: "chat"; text: string } | { kind: "wait"; ms: number } | { kind: "read"; text: string };
function previewLines(steps: readonly ActionNode[], fill: (text: string) => string): PreviewLine[] {
  const out: PreviewLine[] = [];
  const walk = (nodes: readonly ActionNode[]): void => {
    for (const n of nodes) {
      if (n.type === "wait") {
        const last = out.at(-1);
        if (last?.kind === "wait") last.ms += n.ms;
        else if (out.length > 0) out.push({ kind: "wait", ms: n.ms });
      } else if (n.type === "sequence") walk(n.steps);
      else if (n.type === "parallel") walk(n.branches);
      else if (n.type === "action" && isMessage(n) && str(n.params.text).trim()) out.push({ kind: "chat", text: fill(str(n.params.text).trim()) });
      else if (n.type === "action" && n.action === "read-aloud") {
        const step = readAloudStepOf(n.params);
        out.push({ kind: "read", text: step.read === "words" ? fill(step.text) : COMMAND_SAMPLE.input });
      }
    }
  };
  walk(steps);
  while (out.at(-1)?.kind === "wait") out.pop();
  return out;
}
const laterWords = (ms: number): string => {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} ${s === 1 ? "second" : "seconds"} later` : `${Math.round(s / 60)} ${Math.round(s / 60) === 1 ? "minute" : "minutes"} later`;
};

const whoIndexOf = (permission: CommandPermissionLevel): number =>
  permission === "broadcaster"
    ? -1
    : Math.max(
        0,
        PERMISSION_CHOICES.findIndex((c) => c.value === permission),
      );

const navigate = (hash: string): void => {
  location.hash = hash;
};

export function CommandEditor({ command: openedAs, data, catalogue, reload, refresh, onSaved }: CommandEditorProps): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const runTest = useCommandTest();
  const [confirm, confirmDialog] = useConfirm();
  const uid = useId();
  const ids = {
    title: `cmd-ed-title-${uid}`,
    name: `cmd-name-${uid}`,
    aliasLabel: `cmd-alias-label-${uid}`,
    when: `cmd-when-${uid}`,
    whenBody: `cmd-when-body-${uid}`,
    steps: `cmd-steps-${uid}`,
    who: `cmd-who-${uid}`,
    cooldown: `cmd-cd-${uid}`,
    userCooldown: `cmd-ucd-${uid}`,
    cooldownUnit: `cmd-unit-cd-${uid}`,
    userCooldownUnit: `cmd-unit-ucd-${uid}`,
    more: `cmd-more-${uid}`,
    preview: `cmd-preview-${uid}`,
  };
  const errorId = (field: CommandField): string => `cmd-error-${field}-${uid}`;
  const root = useRef<HTMLElement>(null);

  // ---------- the form ----------
  const [form, setForm] = useState<Values>(() => formOf(openedAs));
  /** The form as it is now, also between two drawings. */
  const values = useRef(form);
  const put = (change: Partial<Values>): void => {
    values.current = { ...values.current, ...change };
    setForm(values.current);
  };
  const { name, aliases, permission, roles, cooldown, userCooldown, modsSkip, liveOnly, enabled, price } = form;
  const { steps, extraTriggers, extraChecks, checksMode, group, groupWho, groupWait } = form;
  const [groupDialog, setGroupDialog] = useState(false);
  /** Group settings, open on the group it is in. */
  const [groupSettings, setGroupSettings] = useState<CommandGroupMessage | null>(null);
  /** Delete the group was pressed in Group settings: asked once that dialog has closed. */
  const deleteGroupAfter = useRef<CommandGroupMessage | null>(null);
  const [cooldownDialog, setCooldownDialog] = useState(false);
  const points = useTopic("points.state");
  const ownRoles = useOwnRoles();
  const roleName = (id: string): string | undefined => ownRoles.find((r) => r.id === id)?.name;
  const [aliasOpen, setAliasOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  /** "When it runs" opened from its line. */
  const [whenOpen, setWhenOpen] = useState(false);
  /** The Core refused something in it that isn't one of its boxes. */
  const [whenRefused, setWhenRefused] = useState(false);
  /** The boxes of its other triggers and checks that can't be read. */
  const whenBoxes = useRef(new Set<string>());
  const [whenUnreadable, setWhenUnreadable] = useState(false);
  const [previewFolded, setPreviewFolded] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<CommandField, string>>>({});
  /** The Core's words about one step, shown on it. */
  const [stepNote, setStepNote] = useState<{ key: string; text: string } | null>(null);
  const [, setTick] = useState(0);
  const [saveBusy, setSaveBusy] = useState(false);
  const [testBusy, setTestBusy] = useState(false);
  const [playCount, setPlayCount] = useState(0);
  const [stageStatus, setStageStatus] = useState<PreviewStatus>("loading");
  const [speaker, setSpeaker] = useState({ name: "you", bot: false });
  const [fromNote, setFromNote] = useState("Replies are sent from your own Twitch account.");
  const [variables] = useState(() =>
    placeholderChips(data()?.placeholders.command ?? [])
      .filter((chip) => chip.available)
      .map((chip) => chip.token.slice(1, -1)),
  );
  const [opened] = useState(() => Date.now());

  const titleEl = useRef<HTMLHeadingElement>(null);
  const problemEl = useRef<HTMLDivElement>(null);
  const nameBox = useRef<HTMLInputElement>(null);
  const cooldownBox = useRef<HTMLInputElement>(null);
  const priceBox = useRef<HTMLInputElement>(null);
  const userCooldownBox = useRef<HTMLInputElement>(null);
  const addAlias = useRef<HTMLButtonElement>(null);
  const aliasRow = useRef<HTMLDivElement>(null);
  const [focusNext, setFocusNext] = useState<{ to: () => HTMLElement | null | undefined } | null>(null);
  const focusLater = (to: () => HTMLElement | null | undefined): void => setFocusNext({ to });
  useLayoutEffect(() => {
    focusNext?.to()?.focus();
  }, [focusNext]);

  /** The form as it was sent, for what a refusal says about it. */
  const sent = useRef(form);
  const [asNew] = useState(() => crypto.randomUUID());
  const { saver, checkNewer } = useFormSaver<ChatCommandMessage>(bridge, {
    delayMs: AUTOSAVE_MS,
    opened: openedAs,
    clash: clashReason("command"),
    stamp: (c) => c.updated,
    same: sameCommandForm,
    // Only a command whose chat command was taken away in the rule editor is changed there instead.
    readOnly: (c) => c?.editable === false,
    held: (): string | null => (saver.version ? null : "A new command waits for Save."),
    typing: () => typingIn(root.current),
    dirty: (): boolean => host.unreadable !== null || (saver.version ? saver.edited() : touched()),
    read: async (): Promise<ChatCommandMessage | null> => {
      const current = saver.version?.id;
      return current ? ((await bridge.request("commands.list", {})).commands.find((c) => c.id === current) ?? null) : null;
    },
    got: (newer) => {
      const before = saver.version;
      // The same version: only what needs a look can have changed (a connection taken away since the list was read).
      if (saver.seen(newer) === "nothing" && before && JSON.stringify(before.problems ?? []) !== JSON.stringify(newer.problems ?? []))
        saver.renew({ ...before, problems: newer.problems });
    },
    send: (from, ask) => {
      if (host.unreadable) return { why: host.unreadable };
      const v = (sent.current = values.current);
      setErrors({});
      setStepNote(null);
      setWhenRefused(false);
      const all = readNumber(v.cooldown, "a number of seconds");
      const each = readNumber(v.userCooldown, "a number of minutes");
      if (!all.ok || !each.ok) {
        setErrors({ ...(all.ok ? {} : { cooldown: all.error }), ...(each.ok ? {} : { userCooldown: each.error }) });
        // After the drawing: its part may be folded until then.
        if (ask) focusLater(() => (all.ok ? userCooldownBox : cooldownBox).current);
        return { why: !all.ok ? all.error : !each.ok ? each.error : "", shown: true };
      }
      const priceWrong = priceProblem(v.price);
      if (priceWrong) {
        setErrors({ price: priceWrong });
        if (ask) focusLater(() => priceBox.current);
        return { why: priceWrong, shown: true };
      }
      return bridge.request("commands.save", {
        command: { ...(from ? { id: from.id } : {}), name: stripBang(v.name), ...fields(v, all.value, each.value) },
        ...(from?.updated === undefined ? {} : { readAt: from.updated }),
        ...(from ? {} : { asNew }),
      });
    },
    refused: (err, ask) => {
      const why = failureText(err, "save");
      const key = commandErrorField(why, sent.current.name);
      // "Step 3, Reply in chat …": said on that step.
      const step = /^Step (\d+)\b/.exec(why);
      const at = step ? sendableSteps(sent.current.steps).at[Number(step[1]) - 1] : undefined;
      if (at !== undefined) setStepNote({ key: pathKey(["steps", at]), text: why });
      else if (key && key !== "reply") setErrors({ [key]: why });
      else setWhenRefused(refusedInWhen(why));
      if (!key || key === "reply") {
        if (ask) problemEl.current?.focus();
        return { why, shown: at !== undefined };
      }
      const box = { name: nameBox, aliases: addAlias, permission: null, cooldown: cooldownBox, userCooldown: userCooldownBox, price: priceBox }[key];
      if (ask) focusLater(() => box?.current);
      return { why, shown: true };
    },
    saved: (saved, { first }) => {
      onSaved(saved.id);
      if (first && !saver.left) history.replaceState(null, "", `#commands/${saved.id}`);
      void reload();
    },
    show: (version) => {
      put(formOf(version));
      setErrors({});
    },
    // Its switch is followed unless it was pressed here as well.
    adopt: (version, before) => {
      if (values.current.enabled === before?.enabled) put({ enabled: version.enabled });
    },
  });
  const { version: command, state: saveState, problem, clash } = saver;
  const id = command?.id ?? null;
  const savedName = command?.name ?? "";
  const editable = command?.editable !== false;

  const cat = catalogue();
  const actions = actionsIn(steps);
  const firstAnimation = str(actions.find((a) => a.action === "overlay.animation")?.params.animation) || null;
  const option = findAnimation(cat, firstAnimation);
  const animationName = firstAnimation ? (option?.name ?? firstAnimation) : null;
  const firstRead = actions.find((a) => a.action === "read-aloud");

  // ---------- the steps, in the rule editor's own list (UX-001) ----------
  const typedName = stripBang(name).toLowerCase();
  const draft: RuleDraft = useMemo(
    () => ({
      ...newDraft(),
      id,
      name: `!${typedName || "command"}`,
      kind: "command",
      enabled,
      triggers: [{ event: "chat.command", command: { name: typedName || "command", aliases } }, ...extraTriggers],
      checksMode,
      checks: extraChecks,
      actions: { type: "sequence", steps, stopOnError: false },
      whileRunning: "parallel",
    }),
    [id, typedName, enabled, aliases, extraTriggers, checksMode, extraChecks, steps],
  );
  const draftRef = useRef(draft);
  draftRef.current = draft;
  /**
   * What the Core says would stop a step working now (S-13-lights: "Needs a look: Home Assistant isn't connected"), on
   * that step, as the rule editor shows its problems. The paths are in the steps as saved, which leave out a chat step
   * still waiting for its words, so each is put back at its place in the list shown.
   */
  const stepProblems = new Map(commandStepProblems(command?.problems ?? [], sendableSteps(steps).at).map((p) => [pathKey(p.path), p.reason]));
  /** A change to the steps, from the step list: starts from the last change, not from what was drawn (lesson 48). */
  const changeSteps = (next: (d: RuleDraft) => RuleDraft): void => {
    const made = next({ ...draftRef.current, actions: { type: "sequence", steps: values.current.steps, stopOnError: false } });
    const list = made.actions.type === "sequence" ? made.actions.steps : [made.actions];
    put({ steps: list });
    draftRef.current = { ...draftRef.current, actions: made.actions };
    changed();
  };
  /** The draft "When it runs" shows: its other triggers and its own checks only. */
  const moreDraft: RuleDraft = { ...draft, triggers: extraTriggers };
  const changeMore = (next: (d: RuleDraft) => RuleDraft): void => {
    const v = values.current;
    const made = next({ ...draftRef.current, triggers: v.extraTriggers, checks: v.extraChecks, checksMode: v.checksMode });
    put({ extraTriggers: made.triggers, extraChecks: made.checks, checksMode: made.checksMode });
    changed(true);
  };
  const host = useStepsHost({
    draft,
    change: changeSteps,
    root,
    animations: cat,
    variables,
    // A new command opens its first step, ready for the words.
    // A command with one step (most are one reply) opens it too.
    open: !openedAs || stepsOf(openedAs).length === 1 ? [pathKey(["steps", 0])] : [],
    noteFor: (key) => (stepNote?.key === key ? stepNote.text : null),
    lookFor: (key) => stepProblems.get(key) ?? null,
  });
  const stepsApi: EditorApi = { ...host.api, refreshAnimations: refresh };
  const moreApi: EditorApi = {
    ...host.api,
    draft: moreDraft,
    change: changeMore,
    setUnreadable: (box, text) => {
      if (text === null) whenBoxes.current.delete(box);
      else whenBoxes.current.add(box);
      setWhenUnreadable(whenBoxes.current.size > 0);
      host.api.setUnreadable(box, text);
    },
  };

  // ---------- Preview: the chat lines, and the animation as the overlay would get it ----------
  const list = (data()?.commands ?? [])
    .filter((c) => c.enabled)
    .map((c) => `!${c.name}`)
    .join(", ");
  const allText = actions.map((a) => str(a.params.text)).join(" ");
  // A reply that uses what the viewer typed after the name gets a sample word, so the preview reads naturally.
  const arg = /\{(args|input|\d)\}/.test(allText) ? SAMPLE_ARG : "";
  const fillAs =
    (viewerName: string) =>
    (text: string): string =>
      fillReply(text, {
        user: viewerName,
        login: viewerName,
        command: typedName || "command",
        commands: list,
        args: arg,
        input: arg,
        "1": arg,
        count: countText((command?.uses ?? 0) + 1),
      });
  const fill = fillAs(SAMPLE_VIEWER);
  const lines = previewLines(steps, fill);
  // S-13-roles' last line: somebody the first role picked lets in, with the level it uses (the group's, when it follows it).
  const letInRole = pickedRoleNames(roles, ownRoles)[0];
  const letIn = letInRole ? roleLetInLine(permission, ROLE_VIEWER, letInRole) : null;
  const roleReplies = letIn ? previewLines(steps, fillAs(ROLE_VIEWER)).flatMap((line) => (line.kind === "chat" ? [line.text] : [])) : [];
  const [now] = useState(() => clockText(Date.now()));
  // By the animation's id alone, so one the picker's list does not know yet still plays; the stage
  // says so plainly when it cannot be loaded. 0: its own length.
  const stagePlay = useMemo<AlertPreview | null>(
    () =>
      firstAnimation
        ? {
            animation: firstAnimation,
            lane: "effects",
            variables: { user: SAMPLE_VIEWER },
            text: {},
            durationMs: option?.durationMs ?? 0,
            sound: null,
            variation: null,
          }
        : null,
    [firstAnimation, option?.durationMs],
  );

  useEffect(() => {
    void (async () => {
      try {
        const [auth, chat] = await Promise.all([bridge.request("twitch.getAuth", {}), bridge.request("chat.getState", {})]);
        const bot = chat.automaticFrom === "bot" && auth.bot.account;
        const who = bot ? auth.bot.account : auth.broadcaster.account;
        if (who) setSpeaker({ name: who.displayName || who.login, bot: Boolean(bot) });
        if (bot && who) setFromNote(`Replies are sent from your bot account, ${who.displayName || who.login}.`);
      } catch {
        // Not connected: the preview says "you".
      }
    })();
  }, [bridge]);

  // ---------- saving ----------

  function changed(now = false): void {
    if (saver.version?.editable !== false) saver.changed(now);
  }

  /** A new command nobody has begun is nothing to lose. */
  const touched = (): boolean => stripBang(values.current.name) !== "" || values.current.aliases.length > 0 || meaningful(values.current.steps);

  /** The command as the Core takes it (without the id and name). */
  const fields = (v: Values, all: number, each: number) => ({
    aliases: v.aliases,
    permission: v.permission,
    roles: v.roles,
    cooldownSeconds: all,
    userCooldownSeconds: Math.round(each * 60),
    modsSkipCooldown: v.modsSkip,
    liveOnly: v.liveOnly,
    enabled: v.enabled,
    steps: sendableSteps(v.steps).steps,
    extraTriggers: v.extraTriggers,
    extraChecks: checksOut(v.extraChecks, v.checksMode),
    // S-12 "Commands in groups": null takes it out of its group, as it does when its group was deleted elsewhere.
    ...(() => {
      const known = data()?.groups;
      const group = v.group && known && !known.some((g) => g.id === v.group) ? null : v.group;
      return group ? { group, groupWho: v.groupWho, groupWait: v.groupWait } : { group: null };
    })(),
    // Decision record 60: missing for a command that never had a price.
    ...(() => {
      const out = priceOut(v.price, saver.version?.price, points?.currencies[0]?.id ?? "coins");
      return out ? { price: out } : {};
    })(),
  });

  /** Saves because the streamer asked (Save, Duplicate, Test, leaving). When it can't, what is wrong is gone to. */
  async function save(): Promise<boolean> {
    // A box that can't be read never reached the form, so it is no change yet.
    if (host.unreadable) saver.touch();
    const ok = await saver.save(true, true);
    if (!ok && saver.problem) problemEl.current?.focus();
    return ok;
  }
  /** Save, on a new command: from here on it is an ordinary one, and stays open. */
  async function saveNew(): Promise<void> {
    setSaveBusy(true);
    const ok = await save();
    setSaveBusy(false);
    // The button has gone.
    if (ok) titleEl.current?.focus({ preventScroll: true });
  }
  /** Saves the form over the newer version. */
  async function keepMine(): Promise<void> {
    if (!(await saver.keepMine()) && saver.problem) problemEl.current?.focus();
  }

  // Leaving saves what is waiting, and asks only when that can't be done (lessons 1 to 5), or when the command is new.
  useLeaveGuard({
    name: () => (saver.version ? `!${saver.version.name}` : "this command"),
    dirty: saver.dirty,
    quiet: saver.version !== null,
    save: async () => (await save()) || saver.why,
  });

  // The list it was opened from may be older than the command.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the editor opens
  useEffect(() => checkNewer(true), []);

  // "Saved a moment ago" becomes "Saved at 20:43".
  useEffect(() => {
    const tick = setInterval(() => {
      if (saver.savedAt !== null && !saver.edited() && !saver.busy()) setTick((n) => n + 1);
    }, 15_000);
    return () => clearInterval(tick);
  }, [saver]);

  useLayoutEffect(() => {
    if (openedAs) titleEl.current?.focus({ preventScroll: true });
    else nameBox.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on arrival
  }, []);

  /** Saves what is waiting, then opens this command's rule in the rule editor (for Running and Test this rule). */
  async function openRules(): Promise<void> {
    const ok = await save();
    const current = saver.version?.id;
    if (ok && current) await openRuleEditor(bridge.windows, ruleRoute(current, null));
  }
  const notYet = id === null ? "Save the command first." : undefined;

  async function remove(): Promise<void> {
    const current = saver.version?.id;
    if (!current) return;
    const label = `!${savedName}`;
    const keeps = animationName ? ` The "${animationName}" animation stays in your library.` : "";
    const users = await whoRuns(bridge, current);
    const yes = await confirm({
      title: `Delete ${label}?`,
      body: `${runByWords(users)} The command and its use count are removed.${keeps} You can switch a command off instead if you might want it back.`.trim(),
      confirmLabel: "Delete",
      cancelLabel: "Keep it",
      icon: "trash",
    });
    if (!yes) return;
    await saver.settle();
    try {
      await bridge.request("commands.remove", { id: current });
      saver.close();
      toaster.show({ kind: "done", title: `Deleted ${label}` });
      navigate("#commands");
      void reload();
    } catch (err) {
      toaster.show({ kind: "problem", title: `Could not delete ${label}`, text: failureText(err, "delete") });
    }
  }

  async function duplicate(): Promise<void> {
    const current = saver.version?.id;
    if (!current || !(await save())) return;
    try {
      // AUD5-3: the Core copies the saved command, so the copy keeps what the form doesn't show (one at a time, stop on error).
      const copy = await bridge.request("commands.duplicate", { id: current });
      toaster.show({ kind: "done", title: `Copied as !${copy.name}` });
      await reload();
      navigate(`#commands/${copy.id}`);
    } catch (err) {
      toaster.show({ kind: "problem", title: `Could not copy !${savedName}`, text: failureText(err, "save") });
    }
  }

  async function test(): Promise<void> {
    if (!saver.version || testBusy) return;
    setTestBusy(true);
    try {
      if (!(await save())) return;
      await runTest({ id: saver.version.id, name: saver.version.name, animation: firstAnimation }, "editor");
    } finally {
      setTestBusy(false);
    }
  }

  async function switchOn(on: boolean): Promise<void> {
    put({ enabled: on });
    if (editable) return changed(true);
    // A command with no chat command any more can still be switched on and off.
    const current = saver.version?.id;
    if (!current) return;
    try {
      await bridge.request("commands.setEnabled", { id: current, enabled: on });
      void reload();
    } catch (err) {
      put({ enabled: !on });
      toaster.show({
        kind: "problem",
        title: on ? `Could not switch !${savedName} on` : `Could not switch !${savedName} off`,
        text: failureText(err, "change"),
      });
    }
  }

  // ---------- pieces ----------

  const titleText = savedName ? `!${savedName}` : "New command";
  const statusText = !editable
    ? "Changed in the rule editor"
    : saveState === "saving"
      ? "Saving…"
      : saveState === "held"
        ? "Not saved: press Save to keep it"
        : saveState === "pending"
          ? typingIn(root.current)
            ? "Saves when you leave the box"
            : "Saving…"
          : saveState === "failed"
            ? "Not saved: see the note in red above"
            : saveState === "saved" && saver.savedAt !== null
              ? savedText(saver.savedAt, Date.now())
              : id
                ? "All changes saved"
                : "Not saved yet";

  // A change made while in a box is committed (saved at once) on leaving it, like the native change event.
  const focusValues = useRef(new WeakMap<Element, string>());
  const commit = {
    onFocus: (event: FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => focusValues.current.set(event.currentTarget, event.currentTarget.value),
    onBlur: (event: FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (focusValues.current.get(event.currentTarget) !== event.currentTarget.value) changed(true);
    },
  };

  function finishAlias(box: HTMLInputElement, keep: boolean): void {
    const word = stripBang(box.value).toLowerCase();
    setAliasOpen(false);
    if (keep && word && !aliases.includes(word)) {
      const next = [...aliases, word];
      put({ aliases: next });
      changed(true);
    }
    focusLater(() => addAlias.current);
  }
  const aliasDone = useRef(false);

  // The heading: the name viewers type, and its other names as chips (one row, as the list shows them).
  const nameRow = (
    <input
      ref={nameBox}
      className="input mono cmd-title-name"
      id={ids.name}
      type="text"
      autoComplete="off"
      spellCheck="false"
      maxLength={60}
      placeholder="!discord"
      aria-label="Viewers type"
      title="What viewers type in chat"
      value={name}
      size={Math.max(8, name.length + 1)}
      onChange={(event) => {
        put({ name: event.currentTarget.value });
        changed();
      }}
      {...commit}
      {...invalidProps(errorId("name"), errors.name)}
    />
  );
  const aliasesRow = (
    <span ref={aliasRow} className="row wrap cmd-aliases" role="group" aria-label="Also works as" {...invalidProps(errorId("aliases"), errors.aliases)}>
      {aliases.map((alias, i) => (
        <span key={alias} className="chip mono">
          {`!${alias}`}
          <button
            className="cmd-chip-x hit"
            type="button"
            aria-label={`Remove !${alias}`}
            onClick={() => {
              const rest = aliases.filter((_, j) => j !== i);
              put({ aliases: rest });
              focusLater(() => (rest.length > i ? aliasRow.current?.querySelectorAll<HTMLButtonElement>(".cmd-chip-x")[i] : addAlias.current));
              changed(true);
            }}
          >
            <Icon name="x" size="sm" />
          </button>
        </span>
      ))}
      {aliasOpen ? (
        <input
          className="input mono cmd-alias-input"
          type="text"
          autoComplete="off"
          spellCheck="false"
          maxLength={60}
          aria-label="Another name viewers can type"
          placeholder="!name"
          ref={(el) => {
            if (el && !aliasDone.current) el.focus();
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              aliasDone.current = true;
              finishAlias(event.currentTarget, true);
            } else if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              aliasDone.current = true;
              finishAlias(event.currentTarget, false);
            }
          }}
          onBlur={(event) => {
            if (aliasDone.current) return;
            aliasDone.current = true;
            finishAlias(event.currentTarget, true);
          }}
        />
      ) : (
        <Button
          ref={addAlias}
          label="Add a name"
          icon="plus"
          variant="ghost"
          size="sm"
          aria-label="Add another name"
          onClick={() => {
            aliasDone.current = false;
            setAliasOpen(true);
          }}
        />
      )}
    </span>
  );

  const head = (
    <div className="cmd-ed-head">
      <PageHeader
        crumbs={studioCrumbs("commands", { label: titleText, asWritten: true })}
        title={nameRow}
        headingId={ids.title}
        headingRef={titleEl}
        className="cmd-ed-page-head"
        actions={
          <>
            <span className="small muted cmd-uses">{command ? usesLine(command.uses ?? 0, command.lastUsed, opened) : "Not saved yet."}</span>
            <Switch label="Command on" words on={enabled} onChange={(on) => void switchOn(on)} />
          </>
        }
      >
        {aliasesRow}
      </PageHeader>
      <ErrorLine id={errorId("name")} text={errors.name} />
      <ErrorLine id={errorId("aliases")} text={errors.aliases} />
      {!editable && (
        <Banner
          tone="warn"
          title="This command has no chat command"
          text="Its chat command was taken away in the rule editor, so it is changed there. You can still switch it on or off, test it or delete it."
          className="alerts-banner"
          actions={<Button label="Open in the rule editor" size="sm" onClick={() => void openRules()} />}
        />
      )}
      {clash && <ChangedElsewhere what="command" onShow={() => saver.take(clash)} onKeep={clash.editable === false ? null : () => void keepMine()} />}
      <div ref={problemEl} className="cmd-problem" role="alert" tabIndex={-1}>
        {problem && <p className="error">{problem}</p>}
      </div>
    </div>
  );

  const shared = data()?.settings ?? null;
  const numberBox = (
    ref: typeof cooldownBox,
    boxId: string,
    unitId: string,
    field: "cooldown" | "userCooldown",
    inputMode: "numeric" | "decimal",
    value: string,
    set: (text: string) => void,
  ): ReactElement => (
    <input
      ref={ref}
      className="input num cmd-num"
      id={boxId}
      type="text"
      inputMode={inputMode}
      autoComplete="off"
      value={value}
      onChange={(event) => {
        set(event.currentTarget.value);
        changed();
      }}
      {...commit}
      {...invalidProps(errorId(field), errors[field], unitId)}
    />
  );

  /** A chip for one of the other triggers or checks, with its remove button. */
  const chip = (words: string, remove: () => void, key: string): ReactElement => (
    <span key={key} className="chip cmd-when-chip">
      <button type="button" className="cmd-when-chip-words" title="Show its settings" onClick={() => setMoreOpen(true)} aria-controls={ids.more}>
        {words}
      </button>
      <button className="cmd-chip-x hit" type="button" aria-label={`Remove "${words}"`} onClick={remove}>
        <Icon name="x" size="sm" />
      </button>
    </span>
  );
  const pointsName = points?.currencies.find((c) => c.id === price.currency)?.name ?? points?.currencies[0]?.name;

  // S-12 "Commands in groups" (mock-up #S-13-groups): the group, and "Use the group's" for who and the cooldowns.
  const groups: readonly CommandGroupMessage[] = data()?.groups ?? [];
  const inGroup = group ? (groups.find((g) => g.id === group) ?? null) : null;
  const groupWords = inGroup ? groupDefaults(inGroup, pickedRoleNames(inGroup.roles, ownRoles)) : null;
  const followWho = inGroup !== null && groupWho;
  const followWait = inGroup !== null && groupWait;
  /** Its own who starts from the group's, so nothing changes until it is changed. */
  const takeGroupWho = (g: CommandGroupMessage): void => {
    put({ permission: g.permission, roles: [...(g.roles ?? [])] });
  };
  const takeGroupWait = (g: CommandGroupMessage): void => {
    put({ cooldown: String(g.cooldownSeconds), userCooldown: minutesText(g.userCooldownSeconds) });
  };
  /**
   * Joining a group uses its who and cooldowns; moving to another keeps each "Use the group's" as it was; leaving
   * keeps what the command used, as its own.
   */
  function chooseGroup(next: string | null): void {
    if (inGroup && groupWho) takeGroupWho(inGroup);
    if (inGroup && groupWait) takeGroupWait(inGroup);
    const who = inGroup ? groupWho : true;
    const wait = inGroup ? groupWait : true;
    put({ group: next, groupWho: who, groupWait: wait });
    changed(true);
  }
  function followGroupWho(on: boolean): void {
    if (!on && inGroup) takeGroupWho(inGroup);
    put({ groupWho: on });
    changed(true);
  }
  function followGroupWait(on: boolean): void {
    if (!on && inGroup) takeGroupWait(inGroup);
    put({ groupWait: on });
    changed(true);
  }
  async function deleteGroup(g: CommandGroupMessage): Promise<void> {
    const count = (data()?.commands ?? []).filter((c) => c.group === g.id).length;
    const yes = await confirm({ ...deleteGroupQuestion(g, count), confirmLabel: "Delete the group", cancelLabel: "Keep it", tone: "danger", icon: "trash" });
    if (!yes) return;
    // What is waiting goes first, so the group's going is the only change left to follow.
    await saver.settle();
    try {
      await bridge.request("commands.removeGroup", { id: g.id });
      toaster.show({ kind: "done", title: `${g.name} deleted` });
    } catch (err) {
      toaster.show({ kind: "problem", title: `Could not delete ${g.name}`, text: failureText(err, "delete") });
    }
    await reload();
    checkNewer(true);
  }
  async function groupOn(g: CommandGroupMessage): Promise<void> {
    try {
      await bridge.request("commands.setGroupEnabled", { id: g.id, enabled: true });
    } catch (err) {
      toaster.show({ kind: "problem", title: `Could not switch ${g.name} on`, text: failureText(err, "change") });
    }
    await reload();
  }
  const NEW_GROUP = "new-group";
  const groupRow = (
    <div className="row wrap cmd-when-group">
      <label className="cmd-when-label" htmlFor={`cmd-group-${uid}`}>
        Group
      </label>
      <select
        id={`cmd-group-${uid}`}
        className="select cmd-group-pick"
        value={inGroup?.id ?? ""}
        onChange={(event) => {
          const value = event.currentTarget.value;
          if (value === NEW_GROUP) setGroupDialog(true);
          else chooseGroup(value === "" ? null : value);
        }}
      >
        <option value="">No group</option>
        {[...groups]
          .sort((a, b) => a.name.localeCompare(b.name, "en-GB", { sensitivity: "base" }))
          .map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        <option value={NEW_GROUP}>New group…</option>
      </select>
      {inGroup && <Button label="Group settings" variant="ghost" size="sm" onClick={() => setGroupSettings(inGroup)} />}
    </div>
  );
  const groupBox = (on: boolean, words: string, set: (on: boolean) => void): ReactElement => (
    <label className="row cmd-use-group">
      <input type="checkbox" className="box" checked={on} onChange={(event) => set(event.currentTarget.checked)} />
      <span>
        Use the group's: <b>{words}</b>
      </span>
    </label>
  );

  // Open whatever was pressed while something in it is wrong: a note in red is never behind the fold.
  const whenWrong = Boolean(errors.permission || errors.cooldown || errors.userCooldown || errors.price) || whenRefused || whenUnreadable;
  const whenShown = whenOpen || whenWrong;
  // It stays open once that is put right, so the box just typed in doesn't go.
  useEffect(() => {
    if (whenWrong) setWhenOpen(true);
  }, [whenWrong]);
  // Its group being off stops it, so that is shown too; it can be folded away again, and its line still says so.
  const groupOff = inGroup?.enabled === false;
  useEffect(() => {
    if (groupOff) setWhenOpen(true);
  }, [groupOff]);
  const whenWords = whenItRunsWords(
    {
      name: stripBang(name),
      permission,
      roleNames: pickedRoleNames(roles, ownRoles),
      cooldown,
      userCooldown,
      modsSkip,
      liveOnly,
      price: { ...price, currency: pointsName ?? "Coins" },
      pointsOff: points?.on === false,
      group: inGroup && {
        name: inGroup.name,
        enabled: inGroup.enabled,
        who: groupWho ? { permission: inGroup.permission, roleNames: pickedRoleNames(inGroup.roles, ownRoles) } : null,
        wait: groupWait ? inGroup : null,
      },
      triggers: extraTriggers,
      checks: extraChecks,
      checksMode,
      shared: shared && shared.sharedCooldownSeconds + shared.sharedUserCooldownSeconds > 0 ? sharedCooldownWords(shared) : null,
      ...(pointsName === undefined ? {} : { pointsName }),
    },
    { ...host.api.labels, roleName },
  );

  // "When it runs" (UX-016): one line until it is opened, then who, cooldowns and the price, and the other triggers and checks.
  const when = (
    <section className="card cmd-when" aria-labelledby={ids.when}>
      <h2 className="cmd-when-head">
        <button
          type="button"
          className="cmd-when-fold"
          aria-expanded={whenShown}
          aria-controls={ids.whenBody}
          title={whenWrong ? "Something in here needs putting right first" : undefined}
          onClick={() => {
            if (!whenWrong) setWhenOpen(!whenOpen);
          }}
        >
          <span id={ids.when}>When it runs</span>
          <span className="cmd-when-words">{whenWords}</span>
          <Icon name={whenShown ? "up" : "down"} size="sm" />
        </button>
      </h2>
      <div id={ids.whenBody} className="cmd-when-body" hidden={!whenShown}>
        {inGroup && !inGroup.enabled && (
          <Banner
            tone="warn"
            title={`Its group ${inGroup.name} is off`}
            asWritten
            text="So this command doesn't run, even while its own switch is on."
            actions={<Button label="Switch the group on" size="sm" onClick={() => void groupOn(inGroup)} />}
          />
        )}
        <fieldset className="cmd-when-grid" disabled={!editable}>
          {groupRow}
          <div className="cmd-when-cell">
            <span className="cmd-when-label" id={ids.who}>
              Who can use it
            </span>
            {inGroup && groupWords && groupBox(groupWho, groupWords.whoWords, followGroupWho)}
            {!followWho && (
              <>
                <Segmented
                  label="Who can use it"
                  className="cmd-who"
                  value={whoIndexOf(permission)}
                  onChange={(index) => {
                    const value = PERMISSION_CHOICES[index]?.value;
                    if (!value) return;
                    put({ permission: value });
                    changed(true);
                  }}
                  options={PERMISSION_CHOICES.map((c) => ({ label: c.label }))}
                />
                <p className="small muted" hidden={permission !== "broadcaster"}>
                  Right now only you can use it. Choose who else can.
                </p>
                {/* S-13-roles: roles widen the button, and are kept, unused, while Everyone is chosen. */}
                {permission === "everyone" ? (
                  <div className="own-roles">
                    <span className="own-roles-label own-roles-note small">Everyone can use it, so roles add nothing.</span>
                  </div>
                ) : (
                  <OwnRolesPicker
                    picked={roles}
                    what="Who can use it"
                    disabled={!editable}
                    onChange={(next) => {
                      put({ roles: next });
                      changed(true);
                    }}
                  />
                )}
              </>
            )}
            <ErrorLine id={errorId("permission")} text={errors.permission} />
          </div>
          <div className="cmd-when-cell">
            <span className="cmd-when-label">Cooldown</span>
            {inGroup && groupWords && groupBox(groupWait, groupWords.cooldownWords, followGroupWait)}
            <div className="row wrap cmd-when-line" hidden={followWait}>
              {numberBox(cooldownBox, ids.cooldown, ids.cooldownUnit, "cooldown", "numeric", cooldown, (text) => put({ cooldown: text }))}
              <label className="muted small" id={ids.cooldownUnit} htmlFor={ids.cooldown}>
                s for everyone
              </label>
              {numberBox(userCooldownBox, ids.userCooldown, ids.userCooldownUnit, "userCooldown", "decimal", userCooldown, (text) =>
                put({ userCooldown: text }),
              )}
              <label className="muted small" id={ids.userCooldownUnit} htmlFor={ids.userCooldown}>
                min each
              </label>
            </div>
            <ErrorLine id={errorId("cooldown")} text={errors.cooldown} />
            <ErrorLine id={errorId("userCooldown")} text={errors.userCooldown} />
          </div>
          <div className="cmd-when-cell">
            <CommandPriceSection
              form={price}
              name={stripBang(name)}
              points={points}
              editable={editable}
              error={errors.price}
              errorId={errorId("price")}
              amountBox={priceBox}
              onChange={(next, now) => {
                put({ price: next });
                changed(now);
              }}
            />
          </div>
          <label
            className="row cmd-when-line cmd-when-toggle"
            title="You and your mods can always use every command; with this on they don't wait for the cooldown either."
          >
            <Switch
              on={modsSkip}
              onChange={(on) => {
                put({ modsSkip: on });
                changed(true);
              }}
            />
            <span>Mods skip the cooldown</span>
          </label>
          <label className="row cmd-when-line cmd-when-toggle" title="Off stream, the command is ignored.">
            <Switch
              on={liveOnly}
              onChange={(on) => {
                put({ liveOnly: on });
                changed(true);
              }}
            />
            <span>Only while I'm live</span>
          </label>
          <div className="row cmd-when-line">
            {shared && shared.sharedCooldownSeconds + shared.sharedUserCooldownSeconds > 0 && (
              <Button
                size="sm"
                variant="ghost"
                icon="clock"
                label={`Cooldown for every command: ${sharedCooldownWords(shared)}`}
                onClick={() => setCooldownDialog(true)}
              />
            )}
          </div>
        </fieldset>
        <div className="cmd-when-more">
          <div className="row wrap cmd-when-row">
            <span className="small muted cmd-when-label">Also starts when</span>
            {extraTriggers.map((t, i) =>
              chip(triggerTitle(t, host.api.labels), () => changeMore((d) => ({ ...d, triggers: d.triggers.filter((_, j) => j !== i) })), `t${i}`),
            )}
            {!moreOpen && (
              <Button
                label="Add a trigger"
                icon="plus"
                variant="ghost"
                size="sm"
                disabled={!editable}
                onClick={() => {
                  setMoreOpen(true);
                  host.api.setOpenMenu("trigger");
                }}
              />
            )}
          </div>
          <div className="row wrap cmd-when-row">
            <span className="small muted cmd-when-label">Only if</span>
            {extraChecks.length > 1 && <span className="small dim">{checksMode === "all" ? "all of these" : "any one of these"}</span>}
            {extraChecks.map((c, i) =>
              chip(conditionTitle(c, pointsName, roleName), () => changeMore((d) => ({ ...d, checks: d.checks.filter((_, j) => j !== i) })), `c${i}`),
            )}
            {!moreOpen && (
              <Button
                label="Add a check"
                icon="plus"
                variant="ghost"
                size="sm"
                disabled={!editable}
                onClick={() => {
                  setMoreOpen(true);
                  host.api.setOpenMenu("check");
                }}
              />
            )}
            {(extraTriggers.length > 0 || extraChecks.length > 0 || moreOpen) && (
              <button
                className="linklike small cmd-more-toggle"
                type="button"
                aria-expanded={moreOpen}
                aria-controls={ids.more}
                onClick={() => setMoreOpen(!moreOpen)}
              >
                {moreOpen ? "Hide their settings" : "Show their settings"}
              </button>
            )}
          </div>
          <div id={ids.more} className="cmd-more-cols" hidden={!moreOpen}>
            {moreOpen && (
              <EditorContext.Provider value={moreApi}>
                <TriggersColumn />
                <ChecksColumn />
              </EditorContext.Provider>
            )}
          </div>
        </div>
      </div>
    </section>
  );

  // "What it does" (UX-001): the rule editor's own step list, at full width.
  const stepsSection = (
    <section className="cmd-steps" aria-labelledby={ids.steps}>
      <div className="row wrap cmd-steps-head">
        <h2 id={ids.steps} className="sec-title">
          What it does
        </h2>
        <span className="small dim grow">{stepsWords(draft.actions)}</span>
        {editable && (
          <EditorContext.Provider value={stepsApi}>
            <StepAdds list={[]} />
          </EditorContext.Provider>
        )}
      </div>
      {/* Decision record 66: a command that only plays a sound can become a sound (S-13). */}
      {editable && (
        <MakeItASound
          id={id}
          name={typedName}
          steps={steps}
          enabled={enabled}
          cooldownSeconds={Number(cooldown) || 0}
          price={command?.price}
          plain={extraTriggers.length === 0 && extraChecks.length === 0}
        />
      )}
      <fieldset className="cmd-steps-list" disabled={!editable}>
        <EditorContext.Provider value={stepsApi}>
          <StepList list={[]} top adds={false} />
        </EditorContext.Provider>
      </fieldset>
    </section>
  );

  const readStep = firstRead ? readAloudStepOf(firstRead.params) : null;
  const aside = (
    <aside className="ed-side cmd-preview" aria-labelledby={ids.preview} data-folded={previewFolded ? "" : undefined}>
      <div className="row cmd-preview-head">
        <h2 id={ids.preview} className="panel-title grow">
          Preview
        </h2>
        <button className="linklike small cmd-preview-fold" type="button" aria-expanded={!previewFolded} onClick={() => setPreviewFolded(!previewFolded)}>
          {previewFolded ? "Show" : "Fold"}
        </button>
      </div>
      <div className="cmd-preview-body">
        <PreviewStage
          preview={stagePlay}
          backdrop="game"
          playCount={playCount}
          note={stagePlay ? null : "This command plays no animation."}
          onStatus={setStageStatus}
        />
      </div>
      <div className="row cmd-preview-acts">
        <PlayButton
          why={playBlocked({ preview: stagePlay !== null, note: stagePlay ? null : "This command plays no animation.", status: stageStatus })}
          onPlay={() => setPlayCount((n) => n + 1)}
        />
        <Button label="Test in OBS" icon="tv" busy={testBusy} disabled={id === null} title={notYet} onClick={() => void test()} />
        <span className="spacer" />
        <Button
          label="Open in the rule editor"
          variant="ghost"
          size="sm"
          disabled={id === null}
          title={notYet ?? "For Running and Test this rule"}
          onClick={() => void openRules()}
        />
      </div>
      <div className="card cmd-chat cmd-preview-body">
        <div className="chat-line">
          <time className="chat-time">{now}</time>
          <div className="chat-body">
            <span className="chat-who cmd-viewer">{SAMPLE_VIEWER}</span>
            {`: !${typedName || "command"}${arg && ` ${arg}`}`}
          </div>
        </div>
        {lines.map((line, i) =>
          line.kind === "wait" ? (
            <p key={i} className="small dim cmd-chat-wait">
              {laterWords(line.ms)}
            </p>
          ) : line.kind === "read" ? (
            <p key={i} className="small cmd-chat-read">
              <Icon name="mic" size="sm" />
              {` Read aloud on stream: "${line.text}"`}
            </p>
          ) : (
            <div key={i} className="chat-line">
              <time className="chat-time">{now}</time>
              <div className="chat-body">
                <Badge kind={speaker.bot ? "plain" : "host"}>{speaker.bot ? "bot" : "you"}</Badge>
                <span className="chat-who cmd-speaker">{speaker.name}</span>
                {`: ${line.text}`}
              </div>
            </div>
          ),
        )}
        {letIn && (
          <>
            <div className="chat-line">
              <time className="chat-time">{now}</time>
              <div className="chat-body">
                <span className="chat-who cmd-viewer">{ROLE_VIEWER}</span>
                {`: !${typedName || "command"}${arg && ` ${arg}`}`}
              </div>
            </div>
            {roleReplies.map((text, i) => (
              <div key={`role-${i}`} className="chat-line">
                <time className="chat-time">{now}</time>
                <div className="chat-body">
                  <Badge kind={speaker.bot ? "plain" : "host"}>{speaker.bot ? "bot" : "you"}</Badge>
                  <span className="chat-who cmd-speaker">{speaker.name}</span>
                  {`: ${text}`}
                </div>
              </div>
            ))}
            <div className="chat-line sys cmd-role-let-in">
              <time className="chat-time">{now}</time>
              <div className="chat-body">{letIn}</div>
            </div>
          </>
        )}
      </div>
      <p className="small dim cmd-preview-body">
        {fromNote}
        {price.on ? ` ${price.amount} ${pointsName ?? "points"} are taken once the checks pass.` : ""}
      </p>
      {readStep && (
        <aside className="cmd-preview-body" aria-label="What will be read">
          <ReadAloudPreview
            step={readStep}
            command={typedName || "tts"}
            sampleUser={COMMAND_SAMPLE.user}
            sampleInput={COMMAND_SAMPLE.input}
            testLabel={`!${typedName || "tts"} read on your overlay in OBS`}
          />
        </aside>
      )}
    </aside>
  );

  return (
    <section ref={root} className="cmd-editor cmd-editor-steps" aria-labelledby={ids.title} onBlur={() => saver.soon()}>
      <div className="cmd-ed-body">
        {head}
        <div className="cmd-ed-grid">
          {stepsSection}
          {when}
          {aside}
        </div>
      </div>
      <EditorFooter
        start={
          <>
            <Button label="Delete" icon="trash" variant="danger" size="sm" disabled={id === null} onClick={() => void remove()} />
            <Button label="Duplicate" icon="copy" variant="ghost" size="sm" disabled={id === null} onClick={() => void duplicate()} />
          </>
        }
        status={statusText}
        tone={saveState === "failed" ? "bad" : saveState === "held" ? "warn" : saveState === "saved" ? "saved" : "quiet"}
        primary={id === null && <Button label="Save" icon="save" variant="primary" busy={saveBusy} onClick={() => void saveNew()} />}
      />
      {host.overlays}
      {confirmDialog}
      {cooldownDialog && shared && <SharedCooldownDialog settings={shared} onSaved={() => void reload()} onClose={() => setCooldownDialog(false)} />}
      {groupDialog && (
        <GroupDialog
          group={null}
          groups={groups}
          commands={data()?.commands ?? []}
          ticked={id ? [id] : []}
          onSaved={(saved) => {
            chooseGroup(saved.id);
            void reload();
          }}
          onClose={() => setGroupDialog(false)}
        />
      )}
      {groupSettings && (
        <GroupDialog
          group={groupSettings}
          groups={groups}
          commands={data()?.commands ?? []}
          onSaved={(saved) => {
            toaster.show({ kind: "done", title: `${saved.name} saved` });
            // Its tick may have been taken off this command.
            void reload().then(() => checkNewer(true));
          }}
          onDelete={(g) => {
            deleteGroupAfter.current = g;
          }}
          onClose={() => {
            setGroupSettings(null);
            const g = deleteGroupAfter.current;
            deleteGroupAfter.current = null;
            if (g) void deleteGroup(g);
          }}
        />
      )}
    </section>
  );
}
