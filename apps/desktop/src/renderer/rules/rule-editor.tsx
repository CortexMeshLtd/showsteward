/**
 * The rule editor, mock-up S-17 (docs/v2/mockups/studio.html, section "S-17 rule editor"): the
 * rule's name, its plain-words line and On switch; Triggers, Checks and Actions side by side; "Test
 * this rule" and "Running" under them; Delete, Duplicate, save state and Done along the bottom.
 * Changes save by themselves ("Saved a moment ago"); the Core checks every rule and its words show
 * next to the part they are about.
 *
 * It opens from Automation (S-16: New rule, a rule's name or Edit) and from the alert and command
 * editors (S-10, S-13: "Open in the rule editor" and their "Add a …" buttons), since alerts and
 * commands are rules too. The alert editor's simple form fills in an alert's rule; one changed here
 * in a way that form cannot show can no longer be changed in it (the Core compares the rule with the
 * one its form would make). So for an alert whose form still works, changes here wait for Save,
 * which says so first. A command's own editor edits its whole list of steps (decision 62, UX-001),
 * so a command's rule saves by itself like any rule; its price shows as one locked row (CMD-11).
 * Their Delete and Duplicate stay on the Alerts and Commands screens.
 *
 * The layout (decision 62, UX-017, audit mock-up commands-rule-editor): from 1,280 px of page, a
 * 440 px column with Triggers, Checks, Test this rule and Running, and the actions in the rest; from
 * 700 px, triggers and checks side by side with the actions under them; below that, one column.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactElement } from "react";
import {
  ALERT_TYPES,
  ruleTemplate,
  type RuleSample,
  type RuleTemplate,
  type RuleTestResult,
  type RuleView,
  type RulesCatalogue,
  type TwitchFeature,
} from "@showsteward/protocol";
import { Banner, Button, EditorFooter, Icon, PageHeader, SettingRow, Switch, useConfirm, useToaster } from "@showsteward/ui";
import { currencyWords } from "../points/points-format.js";
import type { ConnectionState, ShowStewardBridge } from "../../bridge/api.js";
import { AnimationPicker } from "../alerts/alert-picker.js";
import { useBridge, useTopic } from "../bridge.js";
import { failureText, savedText } from "../commands/commands-format.js";
import { useLeaveGuard } from "../shell/leave-guard.js";
import { useFormSaver } from "../shell/form-saver.js";
import { ChangedElsewhere, clashReason } from "../shell/newer-version.js";
import { isActivationLink } from "../status/twitch-format.js";
import { studioCrumbs } from "../studio/studio-routes.js";

import type { CommandsData } from "../commands/commands-view.js";
import { rulesCatalogue, useRuleNames } from "./rule-names.js";
import { ActionsColumn } from "./rule-steps.js";
import { ChecksColumn } from "./rule-checks.js";
import { EditorContext, pathKey, type EditorApi } from "./rule-inputs.js";
import { TriggersColumn } from "./rule-triggers.js";
import {
  copyRuleName,
  draftFromRule,
  draftFromTemplate,
  conditionsOf,
  draftGaps,
  draftPath,
  newDraft,
  problemTarget,
  readSampleAmount,
  reportPath,
  ruleFromDraft,
  runnable,
  sameAsRule,
  shapeOf,
  stopsOnError,
  withStopOnError,
  type DraftGap,
  type NodePath,
  type RuleDraft,
} from "./rule-form.js";
import { AUTOMATION_ROUTE, noteRuleSaved, ruleDoneRoute, ruleRoute, setOpenRule, type RuleRoute } from "./rule-routes.js";
import { deleteRuleWords, eventWords, plainWords, whoRuns, statsLine, testLines, WHILE_RUNNING_CHOICES, type TestLine } from "./rule-words.js";

const AUTOSAVE_MS = 600;

/** An alert's or command's rule: what it is, and whether its own form can still change it. */
interface Origin {
  what: "alert" | "command";
  name: string;
  /** Its own editor. */
  back: string;
  /** An alert's simple form can still show it. A command's own editor always can (UX-001). */
  formEditable: boolean;
}

/** "Cheer alert" (alerts are already named so), "!hype command". */
const originSubject = (origin: Origin): string =>
  origin.what === "alert" ? (/\balert$/i.test(origin.name) ? origin.name : `${origin.name} alert`) : `${origin.name} command`;

async function originOf(bridge: ShowStewardBridge, view: RuleView): Promise<Origin | null> {
  const { rule } = view;
  try {
    if (rule.kind === "alert") {
      const alert = await bridge.request("alerts.get", { id: rule.id });
      return { what: "alert", name: alert.name, back: `#alerts/${encodeURIComponent(rule.id)}`, formEditable: alert.editable };
    }
    if (rule.kind === "command") {
      const list = await bridge.request("commands.list", {});
      const command = list.commands.find((c) => c.id === rule.id);
      if (!command) return null;
      return { what: "command", name: `!${command.name}`, back: `#commands/${encodeURIComponent(rule.id)}`, formEditable: true };
    }
  } catch {
    // Not one the Alerts or Commands screens list: a rule like any other.
  }
  return null;
}

/** "actions.steps[2].branches[0]" from a path: what a run report says. */
const reportText = (path: NodePath): string => `actions${path.map((k) => (typeof k === "number" ? `[${k}]` : `.${k}`)).join("")}`;

/**
 * A test's answer and the draft as testLines reads them: a priced command's report paths moved to
 * where the form shows the steps, the price's own step named by itself, and its check last (CMD-11).
 */
function asTested(answer: RuleTestResult, draft: RuleDraft, saved: RuleView | null): [RuleTestResult, RuleDraft] {
  if (!draft.price || !saved) return [answer, draft];
  const report = answer.report && {
    ...answer.report,
    steps: answer.report.steps.map((step) => {
      const at = draftPath(saved.rule, reportPath(step.path));
      return { ...step, path: at ? reportText(at) : "actions.price" };
    }),
  };
  // "Check passed: has 250 Coins": the checks in the rule's own order, the price's last.
  const checks = draft.checksMode === "all" ? conditionsOf(draft) : draft.checks;
  return [
    { ...answer, report },
    { ...draft, checks },
  ];
}

type Loaded = { kind: "loading" } | { kind: "ready"; view: RuleView | null; origin: Origin | null; catalogue: RulesCatalogue | null };

/** #automation/rule/new and #automation/rule/<id>. */
export function RuleEditorScreen({
  route,
  commands,
  connection,
  onSavedNew,
}: {
  route: RuleRoute;
  commands: CommandsData;
  connection: ConnectionState | null;
  /** A new rule was saved: the route is about to become its id, and this editor stays open on it. */
  onSavedNew?: (id: string) => void;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [loaded, setLoaded] = useState<Loaded>({ kind: "loading" });
  const online = connection === "connected";
  /** The id the new rule open here was saved as: its editor already holds it, so it is not read again. */
  const savedAs = useRef<string | null>(null);
  const savedNew = useCallback(
    (id: string) => {
      savedAs.current = id;
      onSavedNew?.(id);
    },
    [onSavedNew],
  );

  useEffect(() => {
    if (route.id !== null && route.id === savedAs.current) return;
    let live = true;
    void (async () => {
      const catalogue = await rulesCatalogue(bridge).catch(() => null);
      if (route.id === null) {
        if (live) setLoaded({ kind: "ready", view: null, origin: null, catalogue });
        return;
      }
      try {
        const view = await bridge.request("rules.get", { id: route.id });
        const origin = await originOf(bridge, view);
        if (live) setLoaded({ kind: "ready", view, origin, catalogue });
      } catch (err) {
        if (!live) return;
        const code = typeof err === "object" && err !== null && "code" in err ? String(err.code) : "";
        if (code === "bad_request") {
          toaster.show({ kind: "problem", title: "That rule no longer exists" });
          location.hash = AUTOMATION_ROUTE;
        } else setLoaded((l) => (l.kind === "ready" ? l : { kind: "loading" })); // an open editor keeps its draft
      }
    })();
    return () => {
      live = false;
    };
    // Loads again when the connection comes back.
  }, [bridge, route.id, toaster, online]);

  if (loaded.kind === "loading")
    return (
      <div className="empty">
        <span className="spinner" aria-hidden="true" />
        <p>Opening the rule…</p>
      </div>
    );
  const template = route.id === null && route.template ? (ruleTemplate(route.template) ?? null) : null;
  return (
    <RuleEditor
      view={loaded.view}
      origin={loaded.origin}
      catalogue={loaded.catalogue}
      commands={commands}
      add={route.add}
      template={template}
      onSavedNew={savedNew}
    />
  );
}

interface Sample {
  trigger: number;
  user: string;
  amount: string;
  message: string;
  input: string;
  live: "as-is" | "live" | "offline";
}

function RuleEditor({
  view: firstView,
  origin: firstOrigin,
  catalogue,
  commands,
  add,
  template,
  onSavedNew,
}: {
  view: RuleView | null;
  origin: Origin | null;
  catalogue: RulesCatalogue | null;
  commands: CommandsData;
  add: RuleRoute["add"];
  /** A new rule from this template (S-16): unsaved until it changes, or Done. */
  template: RuleTemplate | null;
  onSavedNew: (id: string) => void;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [confirm, confirmDialog] = useConfirm();
  const root = useRef<HTMLElement>(null);
  const titleEl = useRef<HTMLHeadingElement>(null);
  const problemEl = useRef<HTMLDivElement>(null);

  const [draft, setDraft] = useState<RuleDraft>(() => (firstView ? draftFromRule(firstView.rule) : template ? draftFromTemplate(template) : newDraft()));
  const draftRef = useRef(draft);
  const [origin, setOrigin] = useState<Origin | null>(firstOrigin);
  /** An alert's rule its own form still changes: changes wait for Save. A command's save by themselves (UX-001). */
  const held = origin !== null && origin.what === "alert" && origin.formEditable;
  const heldRef = useRef(held);
  heldRef.current = held;
  /** Number boxes that hold something that isn't a number in range, by the box's id, and what each says. */
  const unreadable = useRef(new Map<string, string>());
  const [unreadableText, setUnreadableText] = useState<string | null>(null);
  const setUnreadable = useCallback((box: string, text: string | null): void => {
    if (text === null) unreadable.current.delete(box);
    else unreadable.current.set(box, text);
    setUnreadableText([...unreadable.current.values()][0] ?? null);
  }, []);

  const [gaps, setGaps] = useState<DraftGap[]>([]);
  const [showGaps, setShowGaps] = useState(false);
  const [, setTick] = useState(0);
  const [doneBusy, setDoneBusy] = useState(false);

  const [open, setOpenKeys] = useState<ReadonlySet<string>>(() => {
    // The triggers that have settings start open, as the mock-up shows them.
    const keys = new Set<string>();
    draft.triggers.forEach((t, i) => {
      if (
        t.event === "chat.command" ||
        t.event === "twitch.reward.redeemed" ||
        (t.event === "twitch.reward.updated" && t.reward) ||
        t.event === "timer.fired" ||
        t.before
      )
        keys.add(`t${i}`);
    });
    return keys;
  });
  const [focusTarget, setFocusTarget] = useState<{ target: string } | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [picking, setPicking] = useState<{ current: string; onPick: (id: string) => void } | null>(null);

  // Names for the blocks.
  const [scenes, setScenes] = useState<readonly string[]>([]);
  const [rewards, setRewards] = useState<{ list: readonly { id: string; title: string; madeHere: boolean }[]; note: string | null } | null>(null);
  useEffect(() => {
    void bridge.request("obs.getState", {}).then(
      (s) => setScenes(s.scenes.map((x) => x.name)),
      () => undefined,
    );
  }, [bridge]);
  const wantsRewards = draft.triggers.some((t) => t.event === "twitch.reward.redeemed" || t.event === "twitch.reward.updated");
  // A reward made, renamed or deleted on Channel rewards (S-14, S-15): the picker reads them again.
  // The list in hand stays until the new one comes, so the picker does not flicker.
  const [rewardsAsk, setRewardsAsk] = useState(0);
  useEffect(() => bridge.subscribe("rewards.changed", ({ redemption }) => void (redemption || setRewardsAsk((n) => n + 1))), [bridge]);
  const rewardsAsked = useRef(-1);
  useEffect(() => {
    if (!wantsRewards || rewardsAsked.current === rewardsAsk) return;
    rewardsAsked.current = rewardsAsk;
    void bridge.request("rules.channelRewards", {}).then(
      (r) => setRewards({ list: r.rewards.map((x) => ({ id: x.id, title: x.title, madeHere: x.madeHere })), note: r.unavailable }),
      () => setRewards((old) => old ?? { list: [], note: "Your channel point rewards could not be listed, so this rule plays for any reward." }),
    );
  }, [bridge, wantsRewards, rewardsAsk]);

  const animations = commands.catalogue();
  const { labels, rules, overlay, playlists } = useRuleNames(catalogue, animations, (id) => rewards?.list.find((r) => r.id === id)?.title);

  // What the channel account lets ShowSteward do on Twitch, for the shout-out and reward actions.
  const auth = useTopic("twitch.auth");
  const twitchGranted: ReadonlySet<TwitchFeature> | null = auth?.broadcaster.status === "signed-in" ? new Set(auth.broadcaster.granted) : null;
  async function allowOnTwitch(feature: TwitchFeature): Promise<void> {
    try {
      const signIn = await bridge.request("twitch.signIn", { slot: "broadcaster", features: [feature] });
      // As on the Twitch page (S-03): Twitch's page opens in the browser; the Twitch page keeps the code.
      if (isActivationLink(signIn.verificationUri)) window.open(signIn.verificationUri, "_blank", "noopener");
      toaster.show({ kind: "done", title: "Twitch's page is open in your browser", text: `Enter the code ${signIn.userCode} there if Twitch asks for it.` });
    } catch (err) {
      toaster.show({ kind: "problem", title: "Twitch sign-in did not start", text: failureText(err, "change") });
    }
  }

  // The Studio's title bar names the rule.
  useEffect(() => {
    setOpenRule({ id: draft.id, name: draft.name.trim() || (draft.id ? "" : "New rule") });
  }, [draft.id, draft.name]);
  useEffect(() => () => setOpenRule(null), []);

  // ---------- saving ----------

  const reloadLists = useCallback(() => void commands.load(), [commands]);

  const { saver, checkNewer } = useFormSaver<RuleView>(bridge, {
    delayMs: AUTOSAVE_MS,
    opened: firstView,
    ...(firstView ? { savedAt: Date.now() } : {}),
    clash: clashReason("rule"),
    stamp: (view) => view.rule.meta.updatedAt,
    same: (before, newer) => sameAsRule(draftFromRule(before.rule), { ...newer.rule, enabled: before.rule.enabled }),
    held: () => (heldRef.current ? "Changes to it wait for Save." : null),
    dirty: (): boolean => {
      if (unreadable.current.size > 0) return true;
      if (!saver.edited()) return false;
      const kept = saver.version;
      // A new rule left as it opened (or a template nobody touched) is nothing to lose.
      return draftRef.current.id === null || !kept || !sameAsRule(draftRef.current, kept.rule);
    },
    read: () => (draftRef.current.id === null ? Promise.resolve(null) : bridge.request("rules.get", { id: draftRef.current.id })),
    send: (from, ask) => {
      const d = draftRef.current;
      const missing = draftGaps(d);
      setGaps(missing);
      if (missing.length) {
        if (ask) {
          setShowGaps(true);
          focusGap(missing[0] as DraftGap);
        }
        return {
          state: "incomplete",
          why:
            d.id === null
              ? "This rule isn't finished, so it hasn't been saved."
              : "Your changes aren't finished, so they haven't been saved. The rule stays as it was saved last.",
        };
      }
      const readAt = d.id === null ? undefined : from?.rule.meta.updatedAt;
      return bridge.request("rules.save", { rule: ruleFromDraft(d), ...(readAt === undefined ? {} : { readAt }) });
    },
    saved: (view, { newest, first }) => {
      setShowGaps(false);
      if (newest) {
        // The Core's tidy form ("!Hi" is "hi"); "any check passes" stays chosen with no checks.
        const next = { ...draftFromRule(view.rule), ...(view.rule.conditions.length === 0 ? { checksMode: draftRef.current.checksMode } : {}) };
        draftRef.current = next;
        setDraft(next);
      } else if (first) {
        draftRef.current = { ...draftRef.current, id: view.rule.id };
        setDraft((x) => ({ ...x, id: view.rule.id }));
      }
      if (first) {
        noteRuleSaved(view.rule.id);
        // The route becomes the rule's own: this editor stays open on it (AutomationScreen).
        onSavedNew(view.rule.id);
        if (!saver.left) history.replaceState(null, "", ruleRoute(view.rule.id));
      }
      reloadLists();
    },
    show: (view) => {
      const d = draftFromRule(view.rule);
      draftRef.current = d;
      setDraft(d);
      setGaps([]);
      setShowGaps(false);
      // Its own form may show it again, or not any more.
      if (origin) void originOf(bridge, view).then(setOrigin);
    },
    // Its switch is followed unless it was pressed here as well.
    adopt: (view, before) => {
      if (draftRef.current.enabled !== before?.rule.enabled) return;
      draftRef.current = { ...draftRef.current, enabled: view.rule.enabled };
      setDraft((d) => ({ ...d, enabled: view.rule.enabled }));
    },
  });
  const { version: saved, state: saveState, problem, clash } = saver;

  /** Saves because the person asked. When it can't, what is wrong is gone to. */
  async function save(confirmed = false): Promise<boolean> {
    if (await saver.save(true, confirmed)) return allRead();
    if (saver.state === "failed") problemEl.current?.focus();
    return false;
  }

  /** True when every number box reads; otherwise the rest is saved, and that box still isn't. */
  function allRead(): boolean {
    const [first] = unreadable.current;
    if (first) document.getElementById(first[0])?.focus();
    return !first;
  }

  async function keepMine(): Promise<void> {
    if (!(await saver.keepMine()) && saver.state === "failed") problemEl.current?.focus();
  }

  const change = (next: (d: RuleDraft) => RuleDraft): void => {
    const d = next(draftRef.current);
    draftRef.current = d;
    setDraft(d);
    setGaps(draftGaps(d));
    saver.changed();
  };

  // Leaving saves a rule that saves by itself, and asks when it can't. An alert's or a command's own
  // rule waits for Save, so that one asks first.
  useLeaveGuard({
    name: () => origin?.name ?? (draftRef.current.name.trim() || "this rule"),
    dirty: saver.dirty,
    quiet: !held,
    ...(held ? { about: () => heldWords() } : {}),
    save: async () => (await (heldRef.current ? saveHere() : save())) || (!saver.edited() && [...unreadable.current.values()][0]) || saver.why,
  });

  function focusGap(gap: DraftGap): void {
    const target =
      gap.where === "name"
        ? "name"
        : gap.where === "triggers"
          ? gap.index === null
            ? "add-trigger"
            : `t${gap.index}:field`
          : gap.where === "checks"
            ? gap.index === null
              ? "add-check"
              : `c${gap.index}:field`
            : gap.path
              ? `${pathKey(gap.path)}:field`
              : "add-action-l:";
    if (gap.where === "triggers" && gap.index !== null) setOpen(`t${gap.index}`, true);
    if (gap.where === "checks" && gap.index !== null) setOpen(`c${gap.index}`, true);
    if (gap.path) setOpen(pathKey(gap.path), true);
    setFocusTarget({ target });
  }

  // "Saved a moment ago" becomes "Saved at 20:43".
  useEffect(() => {
    const tick = setInterval(() => setTick((n) => n + 1), 15_000);
    return () => clearInterval(tick);
  }, []);

  // On arrival: the heading, or the Add menu S-10 or S-13 asked for.
  useLayoutEffect(() => {
    if (add) {
      setOpenMenu(add === "action" ? "action-l:" : add);
      return;
    }
    if (firstView) titleEl.current?.focus({ preventScroll: true });
    else root.current?.querySelector<HTMLInputElement>("[data-re-focus=name]")?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on arrival
  }, []);

  useLayoutEffect(() => {
    if (!focusTarget) return;
    const el = root.current?.querySelector<HTMLElement>(`[data-re-focus="${CSS.escape(focusTarget.target)}"]`);
    el?.focus();
    el?.scrollIntoView?.({ block: "nearest" });
  }, [focusTarget]);

  const setOpen = (key: string, isOpen: boolean): void =>
    setOpenKeys((keys) => {
      if (keys.has(key) === isOpen) return keys;
      const next = new Set(keys);
      if (isOpen) next.add(key);
      else next.delete(key);
      return next;
    });

  // ---------- notes by the blocks ----------

  const target = problem ? problemTarget(problem) : null;
  const actionProblems = new Map<string, string>();
  for (const p of saved?.problems ?? []) {
    // A priced command's steps sit inside its price in the saved rule (CMD-11).
    const at = draftPath(saved?.rule ?? { kind: draft.kind, actions: draft.actions }, reportPath(p.path));
    if (at) actionProblems.set(pathKey(at), p.reason);
  }
  const noteFor = (key: string): string | null => {
    if (showGaps) {
      const gap = gaps.find((g) =>
        g.where === "triggers" ? key === `t${g.index}` : g.where === "checks" ? key === `c${g.index}` : g.path ? key === pathKey(g.path) : false,
      );
      if (gap) return gap.text;
    }
    if (target && target.index !== null) {
      if (target.where === "triggers" && key === `t${target.index}`) return problem;
      if (target.where === "checks" && key === `c${target.index}`) return problem;
    }
    return null;
  };
  /** What the Core says would stop a step working now: "Needs a look", in amber (S-13-lights, S-17-lights). */
  const lookFor = (key: string): string | null => actionProblems.get(key) ?? null;
  const columnNote = (where: "triggers" | "checks"): string | null => {
    if (showGaps) {
      const gap = gaps.find((g) => g.where === where && g.index === null);
      if (gap) return gap.text;
    }
    return null;
  };

  // Test this rule's sample, for a step's own Test (decision record 63); set once the sample is known below.
  const testSampleRef = useRef<() => RuleSample | undefined>(() => undefined);
  const api: EditorApi = {
    testSample: () => testSampleRef.current(),
    recheck: () => {
      const id = draftRef.current.id;
      if (id === null) return;
      bridge.request("rules.get", { id }).then(
        (view) => {
          // The same version, with the Core's notes as they are now; a newer one is followed as usual.
          if (view.rule.meta.updatedAt === saver.version?.rule.meta.updatedAt) saver.renew(view);
          else checkNewer(true);
        },
        () => undefined,
      );
    },
    draft,
    labels,
    catalogue: animations,
    installed: new Set((catalogue?.actions ?? []).map((a) => a.name)),
    events: catalogue?.events ?? [],
    limits: { maxTriggers: catalogue?.limits.maxTriggers ?? 8, maxConditions: catalogue?.limits.maxConditions ?? 20 },
    scenes,
    playlists,
    rewards: rewards?.list ?? [],
    rewardsNote: rewards?.note ?? null,
    otherRules: runnable(rules, draft.id),
    overlay,
    change,
    isOpen: (key) => open.has(key),
    setOpen,
    focusLater: (t) => setFocusTarget({ target: t }),
    announce: (text) => setAnnouncement(text),
    noteFor,
    lookFor,
    setUnreadable,
    pickAnimation: (current, onPick) => setPicking({ current, onPick }),
    twitchGranted,
    allowOnTwitch: (feature) => void allowOnTwitch(feature),
    openMenu,
    setOpenMenu,
  };

  // ---------- the foot ----------

  const custom = draft.kind === "custom";
  const name = draft.name.trim() || "this rule";

  const formOf = (o: Origin): string => (o.what === "alert" ? "the alert editor" : "the command editor");
  /** What saving an alert's own rule here means for its form (only an alert's rule is held). */
  function heldWords(): string {
    if (!origin) return "";
    const form = formOf(origin);
    return `If ${form} can't show it, ${origin.name} is changed here from now on, and ${form} only shows it. Reset to built-in in ${form} makes it a plain alert again.`;
  }

  async function confirmHeldSave(): Promise<boolean> {
    if (!origin) return save();
    const yes = await confirm({
      title: `Save this change to ${origin.name}?`,
      body: heldWords(),
      confirmLabel: "Save here",
      cancelLabel: "Keep editing",
      tone: "primary",
      icon: "save",
    });
    return yes && saveHere();
  }

  /** Saves an alert's or a command's own rule, and says what its form can do with it now. */
  async function saveHere(): Promise<boolean> {
    if (!origin) return save(true);
    const form = formOf(origin);
    const ok = await save(true);
    const view = saver.version;
    if (ok && view) {
      const next = await originOf(bridge, view);
      setOrigin(next);
      if (next && !next.formEditable)
        toaster.show({
          kind: "done",
          title: `${origin.name} is now changed here`,
          text: `${form.charAt(0).toUpperCase()}${form.slice(1)} shows it, but changes to it are made in the rule editor.`,
        });
      else toaster.show({ kind: "done", title: `Saved ${origin.name}`, text: `${form.charAt(0).toUpperCase()}${form.slice(1)} can still change it.` });
    }
    return ok;
  }

  function discard(): void {
    saver.discard();
    toaster.show({ kind: "done", title: "Changes discarded" });
  }

  async function finish(): Promise<void> {
    const leave = (): void => {
      location.hash = ruleDoneRoute(draftRef.current.id);
    };
    // A new rule left as it opened is not kept; one from a template is, once Done says so.
    if (draftRef.current.id === null && template) saver.touch();
    // What waits for Save, or isn't finished, is asked about on the way out (leave-guard.tsx).
    if (!saver.dirty() || heldRef.current || draftGaps(draftRef.current).length > 0) return leave();
    setDoneBusy(true);
    try {
      if (await save()) leave();
    } finally {
      setDoneBusy(false);
    }
  }

  async function remove(): Promise<void> {
    const id = draftRef.current.id;
    if (!id) return;
    const users = await whoRuns(bridge, id);
    const yes = await confirm({
      title: `Delete ${name}?`,
      body: deleteRuleWords(users),
      confirmLabel: "Delete",
      cancelLabel: "Keep it",
      icon: "trash",
    });
    if (!yes) return;
    await saver.settle();
    try {
      await bridge.request("rules.remove", { id });
      saver.close();
      toaster.show({ kind: "done", title: `Deleted ${name}` });
      reloadLists();
      location.hash = AUTOMATION_ROUTE;
    } catch (err) {
      toaster.show({ kind: "problem", title: `Could not delete ${name}`, text: failureText(err, "delete") });
    }
  }

  async function duplicate(): Promise<void> {
    if (saver.dirty() && !(await save())) return;
    const d = draftRef.current;
    if (!d.id) return;
    const copyName = copyRuleName(d.name, new Set(rules.map((r) => r.name)));
    try {
      const { id: _id, ...rest } = ruleFromDraft(d);
      const copy = await bridge.request("rules.save", { rule: { ...rest, name: copyName } });
      toaster.show({ kind: "done", title: `Copied as "${copy.rule.name}"` });
      reloadLists();
      location.hash = ruleRoute(copy.rule.id);
    } catch (err) {
      toaster.show({ kind: "problem", title: `Could not copy ${name}`, text: failureText(err, "save") });
    }
  }

  async function switchOn(enabled: boolean): Promise<void> {
    const id = draftRef.current.id;
    draftRef.current = { ...draftRef.current, enabled };
    setDraft((d) => ({ ...d, enabled }));
    if (!id) {
      // A new rule left as it opened is nothing to keep, whichever way its switch is.
      if (saver.edited() || draftGaps(draftRef.current).length === 0) saver.changed();
      return;
    }
    try {
      const view = await bridge.request("rules.setEnabled", { id, enabled });
      if (saver.busy()) checkNewer(true);
      else saver.seen(view);
      reloadLists();
    } catch (err) {
      draftRef.current = { ...draftRef.current, enabled: !enabled };
      setDraft((d) => ({ ...d, enabled: !enabled }));
      toaster.show({ kind: "problem", title: enabled ? `Could not switch ${name} on` : `Could not switch ${name} off`, text: failureText(err, "change") });
    }
  }

  // ---------- test ----------

  const [sample, setSample] = useState<Sample>(() => ({ trigger: 0, user: "DeeDeeBricks", amount: "", message: "", input: "", live: "live" }));
  const [sampleError, setSampleError] = useState<string | null>(null);
  const [testBusy, setTestBusy] = useState(false);
  const [result, setResult] = useState<{ lines: TestLine[]; message: string; ok: boolean } | null>(null);
  const resultEl = useRef<HTMLDivElement>(null);
  const testTrigger = draft.triggers[sample.trigger] ?? draft.triggers[0];
  const shape = shapeOf(testTrigger ? [testTrigger] : []);
  const amountField = shape.amounts[0];
  const amountPlaceholder = amountField === "amount" ? "£15.00" : amountField === "bits" ? "500" : amountField === "viewers" ? "12" : "5";

  testSampleRef.current = (): RuleSample | undefined => {
    const amount = readSampleAmount(sample.amount);
    return {
      trigger: Math.min(sample.trigger, Math.max(0, draft.triggers.length - 1)),
      ...(sample.user.trim() ? { user: sample.user.trim() } : {}),
      ...(amount.ok && amount.amount !== undefined ? { amount: amount.amount } : {}),
      ...(amount.ok && amount.currency ? { currency: amount.currency } : {}),
      ...(sample.message.trim() ? { message: sample.message } : {}),
      ...(sample.input.trim() ? { input: sample.input } : {}),
    };
  };

  async function runTest(): Promise<void> {
    if (testBusy) return;
    setSampleError(null);
    const amount = readSampleAmount(sample.amount);
    if (!amount.ok) return setSampleError(amount.error);
    setTestBusy(true);
    try {
      if (draftRef.current.id === null || saver.dirty()) {
        const ok = heldRef.current ? await confirmHeldSave() : await save(true);
        if (!ok) return;
      }
      const id = draftRef.current.id;
      if (!id) return;
      const s: RuleSample = {
        trigger: Math.min(sample.trigger, Math.max(0, draftRef.current.triggers.length - 1)),
        ...(sample.user.trim() ? { user: sample.user.trim() } : {}),
        ...(amount.amount !== undefined ? { amount: amount.amount } : {}),
        ...(amount.currency ? { currency: amount.currency } : {}),
        ...(sample.message.trim() ? { message: sample.message } : {}),
        ...(sample.input.trim() ? { input: sample.input } : {}),
        ...(sample.live === "as-is" ? {} : { live: sample.live === "live" }),
      };
      const answer: RuleTestResult = await bridge.request("rules.test", { id, sample: s });
      setResult({
        lines: testLines(...asTested(answer, draftRef.current, saver.version), labels, s.trigger ?? 0),
        message: answer.message,
        ok: answer.fired && (answer.report?.failures.length ?? 0) === 0,
      });
      setFocusTarget({ target: "test-result" });
    } catch (err) {
      setResult({ lines: [], message: failureText(err, "change"), ok: false });
    } finally {
      setTestBusy(false);
    }
  }

  // ---------- running ----------

  const alertInfo = draft.kind === "alert" ? undefined : ALERT_TYPES.find((t) => draft.triggers.some((tr) => t.events.includes(tr.event)));
  /** Running's three settings, open or folded to one line (UX-017). */
  const [runningOpen, setRunningOpen] = useState(false);
  const whileWords = WHILE_RUNNING_CHOICES.find((c) => c.value === draft.whileRunning)?.label ?? "";
  const runningLine = [
    `Triggered again while running: ${whileWords.charAt(0).toLowerCase()}${whileWords.slice(1)}`,
    alertInfo && (draft.alsoPlayAlert ? `plays the normal ${alertInfo.label} alert too` : `plays instead of the normal ${alertInfo.label} alert`),
    `if a step fails, ${stopsOnError(draft.actions) ? "stop" : "carry on"}`,
  ]
    .filter(Boolean)
    .join(" · ");

  // ---------- the plain words, cut at two lines (UX-057) ----------

  const plain = plainWords(draft, labels);
  const plainEl = useRef<HTMLParagraphElement>(null);
  const [plainAll, setPlainAll] = useState(false);
  const [plainCut, setPlainCut] = useState(false);
  useLayoutEffect(() => {
    const el = plainEl.current;
    if (!el || plainAll) return;
    const measure = (): void => setPlainCut(el.scrollHeight > el.clientHeight + 1);
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(el);
    return () => seen.disconnect();
  }, [plain, plainAll]);

  // ---------- pieces ----------

  const gapText = gaps[0]?.text;
  const statusText =
    unreadableText && saveState !== "saving"
      ? `Not saved yet: ${unreadableText.charAt(0).toLowerCase()}${unreadableText.slice(1).replace(/\.$/, "")}`
      : saveState === "held"
        ? "Not saved: press Save to keep your changes"
        : saveState === "saving"
          ? "Saving…"
          : saveState === "pending"
            ? draft.id
              ? "Saving…"
              : "Not saved yet"
            : saveState === "failed"
              ? "Not saved"
              : saveState === "incomplete"
                ? `Not saved yet: ${(gapText ?? "").replace(/\.$/, "").toLowerCase()}`
                : saveState === "saved" && saver.savedAt !== null
                  ? savedText(saver.savedAt, Date.now())
                  : "Not saved yet";

  const crumbs = origin
    ? studioCrumbs(origin.what === "alert" ? "alerts" : "commands", { label: origin.name, href: origin.back, asWritten: true }, { label: "Rule" })
    : studioCrumbs("automation", { label: draft.name.trim() || "New rule", asWritten: true });

  // In the test's head, beside its button (UX-017): which trigger to pretend happened.
  const testPick = draft.triggers.length > 1 && (
    <select
      className="select re-test-pick"
      id="re-test-trigger"
      aria-label="Pretend this happened"
      value={sample.trigger}
      onChange={(e) => {
        const trigger = Number(e.currentTarget.value);
        setSample((s) => ({ ...s, trigger }));
      }}
    >
      {draft.triggers.map((t, i) => (
        <option key={i} value={i}>
          {eventWords(t.event, labels)}
        </option>
      ))}
    </select>
  );
  const testFields = (
    <>
      <div className="grid g3 re-test-grid">
        <div className="field">
          <label htmlFor="re-test-user">{"{user}"}</label>
          <input
            className="input"
            id="re-test-user"
            autoComplete="off"
            value={sample.user}
            onChange={(e) => setSample({ ...sample, user: e.currentTarget.value })}
          />
        </div>
        {amountField && (
          <div className="field">
            <label htmlFor="re-test-amount">{"{amount}"}</label>
            <input
              className="input num"
              id="re-test-amount"
              autoComplete="off"
              placeholder={amountPlaceholder}
              aria-invalid={sampleError ? "true" : undefined}
              aria-describedby={sampleError ? "re-test-amount-e" : undefined}
              value={sample.amount}
              onChange={(e) => setSample({ ...sample, amount: e.currentTarget.value })}
            />
            {sampleError && (
              <span className="error" id="re-test-amount-e">
                {sampleError}
              </span>
            )}
          </div>
        )}
        <div className="field">
          <label htmlFor="re-test-live">Stream is</label>
          <select
            className="select"
            id="re-test-live"
            value={sample.live}
            onChange={(e) => setSample({ ...sample, live: e.currentTarget.value as Sample["live"] })}
          >
            <option value="live">Live (pretend)</option>
            <option value="offline">Offline (pretend)</option>
            <option value="as-is">As it really is</option>
          </select>
        </div>
      </div>
      {shape.texts.includes("message") && (
        <div className="field">
          <label htmlFor="re-test-message">{"{message}"}</label>
          <input
            className="input"
            id="re-test-message"
            autoComplete="off"
            placeholder="for the nether fund"
            value={sample.message}
            onChange={(e) => setSample({ ...sample, message: e.currentTarget.value })}
          />
        </div>
      )}
      {(shape.texts.includes("args") || shape.texts.includes("input")) && (
        <div className="field">
          <label htmlFor="re-test-input">{shape.texts.includes("args") ? "Words after the command" : "What the viewer typed"}</label>
          <input
            className="input"
            id="re-test-input"
            autoComplete="off"
            value={sample.input}
            onChange={(e) => setSample({ ...sample, input: e.currentTarget.value })}
          />
        </div>
      )}
    </>
  );

  // An alert's rule says what changing it here does to the alert editor. A command's needs no words:
  // its own editor shows and changes the same steps (UX-001), and the crumbs lead back to it.
  const banner =
    origin?.what === "alert" ? (
      origin.formEditable ? (
        <Banner
          tone="info"
          title={`This is the ${originSubject(origin)}'s rule`}
          asWritten
          text="The alert editor fills it in. If you change something here that its form can't show, the alert can only be changed here from then on, so changes here wait until you press Save."
          actions={
            <a className="btn sm" href={origin.back}>
              Back to the alert editor
            </a>
          }
          className="alerts-banner"
        />
      ) : (
        <Banner
          tone="neutral"
          title={`This is the ${originSubject(origin)}'s rule`}
          asWritten
          text="It was changed here, so the alert editor only shows it. Reset to built-in in the alert editor makes it a plain alert again."
          className="alerts-banner"
        />
      )
    ) : null;

  // ---------- a command's price (CMD-11) and what needs a look (UX-057) ----------

  const points = useTopic("points.state");
  const price = draft.kind === "command" && draft.price?.on ? draft.price : null;
  const priceRow = price ? (
    <div className="blk re-price" role="group" aria-labelledby="re-price-t">
      <Icon name="lock" size="sm" />
      <p className="grow re-price-text" id="re-price-t">
        <b>
          Costs {price.amount.toLocaleString("en-GB")} {points?.currencies.find((c) => c.id === price.currency)?.name ?? currencyWords(price.currency)}
        </b>{" "}
        <span className="small muted">(taken once the checks pass)</span>
      </p>
      <a className="btn ghost sm" href={origin?.back ?? `#commands/${encodeURIComponent(draft.id ?? "")}`}>
        Change it in the command editor
      </a>
    </div>
  ) : null;

  /** The steps the Core says need a look, where the form shows them. */
  const lookPaths: NodePath[] = [];
  for (const p of saved?.problems ?? []) {
    const at = saved ? draftPath(saved.rule, reportPath(p.path)) : null;
    if (at && !lookPaths.some((x) => pathKey(x) === pathKey(at))) lookPaths.push(at);
  }
  function jumpToLook(): void {
    const first = lookPaths[0];
    if (!first) return;
    const key = pathKey(first);
    const el =
      root.current?.querySelector<HTMLElement>(`[data-re-focus="${CSS.escape(`${key}:head`)}"]`) ??
      root.current?.querySelector<HTMLElement>(`[data-re-key="${CSS.escape(key)}"]`);
    el?.scrollIntoView?.({ block: "center" });
    el?.focus({ preventScroll: true });
  }
  const lookChip =
    lookPaths.length > 0 ? (
      <button type="button" className="chip bad re-look" onClick={jumpToLook}>
        <Icon name="alert" size="sm" />
        {lookPaths.length === 1 ? "1 step needs a look" : `${lookPaths.length} steps need a look`}
      </button>
    ) : null;

  return (
    <EditorContext.Provider value={api}>
      <section ref={root} className="cmd-editor re-editor" aria-labelledby="re-title">
        <div className="cmd-ed-body">
          <div className="cmd-ed-head">
            {/* The page's one h1 is for screen readers: the name box is the title the drawing shows. */}
            <PageHeader
              className="re-page-head"
              crumbs={crumbs}
              title={<span className="sr-only">{draft.name.trim() ? `Rule: ${draft.name.trim()}` : "New rule"}</span>}
              headingId="re-title"
              headingRef={titleEl}
              actions={<Switch label="Rule on" words on={draft.enabled} onChange={(on) => void switchOn(on)} />}
            >
              <div className="col re-head">
                <input
                  className={showGaps && !draft.name.trim() ? "input re-name bad" : "input re-name"}
                  type="text"
                  autoComplete="off"
                  aria-label="Rule name"
                  placeholder="Name this rule"
                  maxLength={100}
                  data-re-focus="name"
                  aria-invalid={showGaps && !draft.name.trim() ? "true" : undefined}
                  value={draft.name}
                  onChange={(e) => {
                    const value = e.currentTarget.value;
                    change((d) => ({ ...d, name: value }));
                  }}
                />
                {/* UX-057: two lines at most, the rest behind Show all. */}
                <p ref={plainEl} id="re-plain" className={plainAll ? "re-plain" : "re-plain cut"}>
                  {plain}
                </p>
                {(plainCut || plainAll || lookChip) && (
                  <div className="row re-head-more">
                    {(plainCut || plainAll) && (
                      <button type="button" className="re-plain-more" aria-expanded={plainAll} aria-controls="re-plain" onClick={() => setPlainAll((a) => !a)}>
                        {plainAll ? "Show less" : "Show all"}
                      </button>
                    )}
                    {lookChip}
                  </div>
                )}
              </div>
            </PageHeader>
            {banner}
            {clash && <ChangedElsewhere what="rule" onShow={() => saver.take(clash)} onKeep={() => void keepMine()} />}
            <div ref={problemEl} className="cmd-problem" role="alert" tabIndex={-1}>
              {problem && (!target || target.index === null) && <p className="error">{problem}</p>}
            </div>
          </div>

          {/* UX-017: from 1,280 px of page a 440 px column (triggers, checks, test, running) and the actions beside it. */}
          <div className="re-rule">
            <div className="col re-col-wrap re-at-triggers">
              <TriggersColumn />
              {columnNote("triggers") && <span className="error">{columnNote("triggers")}</span>}
            </div>
            <div className="col re-col-wrap re-at-checks">
              <ChecksColumn />
              {columnNote("checks") && <span className="error">{columnNote("checks")}</span>}
            </div>
            <div className="col re-col-wrap re-at-actions">
              {priceRow}
              <ActionsColumn />
            </div>
            <section className="card col re-test re-at-test" aria-labelledby="re-test-title">
              <div className="row re-card-head">
                <h2 className={testPick ? "re-card-title" : "grow re-card-title"} id="re-test-title">
                  Test this rule
                </h2>
                {testPick}
                <Button
                  label="Test"
                  aria-label="Test this rule"
                  icon="play"
                  variant="primary"
                  size="sm"
                  data-re-focus="test"
                  busy={testBusy}
                  disabled={draft.triggers.length === 0}
                  onClick={() => void runTest()}
                />
              </div>
              {draft.triggers.length ? testFields : <p className="small muted">Add a trigger first: a test pretends it happened.</p>}
              <p className="small dim re-test-note">
                <span className="re-test-sample">Sample data · nothing is sent to Twitch</span> It plays on your overlay, so viewers see it while you are live.
                Chat lines and Discord posts go to Activity only, and OBS is left alone. Lights, web requests and programs are used for real.
              </p>
              {result && (
                <div ref={resultEl} className="col re-result" tabIndex={-1} data-re-focus="test-result" aria-label="Test result">
                  {result.lines.map((line, i) => (
                    <div key={i} className="row small re-result-line">
                      <Icon name={line.look === "wait" ? "clock" : line.look === "failed" ? "alert" : line.look === "skipped" ? "x" : "check"} size="sm" />
                      <span className={line.look === "wait" || line.look === "skipped" ? "grow muted" : line.look === "failed" ? "grow re-bad" : "grow"}>
                        {line.text}
                      </span>
                      <span className="dim num">{line.time}</span>
                    </div>
                  ))}
                  <div className="row re-result-foot" role="status">
                    <span className={result.ok ? "chip good" : "chip warn"}>
                      <Icon name={result.ok ? "check" : "alert"} size="sm" />
                      {result.message}
                    </span>
                    <span className="spacer" />
                    <Button
                      label="Hide"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setResult(null);
                        setFocusTarget({ target: "test" });
                      }}
                    />
                  </div>
                </div>
              )}
            </section>
            <section className="card col re-running re-at-running" aria-labelledby="re-running-title">
              <div className="row re-card-head">
                <h2 className="grow re-card-title" id="re-running-title">
                  Running
                </h2>
                <Button
                  label="Settings"
                  icon={runningOpen ? "up" : "down"}
                  variant="ghost"
                  size="sm"
                  aria-expanded={runningOpen}
                  aria-controls="re-running-settings"
                  onClick={() => setRunningOpen((o) => !o)}
                />
              </div>
              {/* Its three settings fold to one line until opened (UX-017). */}
              {!runningOpen && <p className="small muted re-running-line">{runningLine}</p>}
              <div className="col re-running-settings" id="re-running-settings" hidden={!runningOpen}>
                {runningOpen && (
                  <>
                    <SettingRow
                      id="re-while"
                      title="If it's triggered again while it is still running"
                      text="For example, two big donations close together."
                      control={(names) => (
                        <select
                          {...names}
                          className="select re-setting-select"
                          value={draft.whileRunning}
                          onChange={(e) => {
                            const value = e.currentTarget.value as RuleDraft["whileRunning"];
                            change((d) => ({ ...d, whileRunning: value }));
                          }}
                        >
                          {WHILE_RUNNING_CHOICES.map((c) => (
                            <option key={c.value} value={c.value}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                      )}
                    />
                    {alertInfo && (
                      <SettingRow
                        toggles
                        id="re-also"
                        title={`Also play the normal ${alertInfo.label} alert`}
                        text={draft.alsoPlayAlert ? "On: the alert plays as well." : "Off: when this rule runs, it plays instead of the alert."}
                        control={(names) => <Switch {...names} on={draft.alsoPlayAlert} onChange={(on) => change((d) => ({ ...d, alsoPlayAlert: on }))} />}
                      />
                    )}
                    <SettingRow
                      id="re-fails"
                      title="If an action fails"
                      text="For example, OBS is closed."
                      control={(names) => (
                        <select
                          {...names}
                          className="select re-setting-select"
                          value={stopsOnError(draft.actions) ? "stop" : "carry"}
                          onChange={(e) => {
                            const stop = e.currentTarget.value === "stop";
                            change((d) => ({ ...d, actions: withStopOnError(d.actions, stop) }));
                          }}
                        >
                          <option value="carry">Carry on with the rest</option>
                          <option value="stop">Stop the rule</option>
                        </select>
                      )}
                    />
                  </>
                )}
              </div>
              <p className="small dim re-stats">{saved ? statsLine(saved.stats, Date.now()) : "It has not run yet."}</p>
            </section>
          </div>
        </div>
        <EditorFooter
          start={
            custom && (
              <>
                <Button label="Delete" icon="trash" variant="danger" size="sm" disabled={draft.id === null} onClick={() => void remove()} />
                <Button label="Duplicate" icon="copy" variant="ghost" size="sm" disabled={draft.id === null} onClick={() => void duplicate()} />
              </>
            )
          }
          status={<>{statusText}</>}
          tone={saveState === "failed" ? "bad" : saveState === "held" ? "warn" : saveState === "saved" && !unreadableText ? "saved" : "quiet"}
          secondary={
            held &&
            saveState === "held" && (
              <>
                <Button label="Discard changes" variant="ghost" size="sm" onClick={discard} />
                <Button label="Save" icon="save" onClick={() => void confirmHeldSave()} />
              </>
            )
          }
          primary={<Button label="Done" variant="primary" busy={doneBusy} onClick={() => void finish()} />}
        />
        <p className="sr-only" role="status" aria-live="polite">
          {announcement}
        </p>
        {picking && animations && (
          <AnimationPicker
            catalogue={animations}
            type={null}
            current={picking.current}
            onClose={() => setPicking(null)}
            onPick={(id) => {
              picking.onPick(id);
              setPicking(null);
            }}
          />
        )}
        {confirmDialog}
      </section>
    </EditorContext.Provider>
  );
}
