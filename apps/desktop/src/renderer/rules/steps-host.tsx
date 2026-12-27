/**
 * The rule editor's blocks (rule-steps, rule-triggers and rule-checks) hosted outside
 * the rule editor (UX-001): the command editor shows and changes a command's own steps with the same
 * list the rule editor uses. This hook gives such a screen the blocks' EditorApi from a draft it
 * keeps itself: the names the blocks show (scenes, rewards, other rules, the overlay, playlists),
 * which blocks are open, focus after a change, spoken notes, and the animation picker.
 *
 *   const host = useStepsHost({ draft, change, root, animations, variables });
 *   <EditorContext.Provider value={host.api}><StepList list={[]} top /></EditorContext.Provider>
 *   {host.overlays}   // the animation picker and the spoken notes, once, anywhere on the screen
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactElement, type RefObject } from "react";
import type { AlertsCatalogue, RulesCatalogue, TwitchFeature } from "@showsteward/protocol";
import { useToaster } from "@showsteward/ui";
import { AnimationPicker } from "../alerts/alert-picker.js";
import { useBridge, useTopic } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { isActivationLink } from "../status/twitch-format.js";
import type { EditorApi } from "./rule-inputs.js";
import { runnable, type RuleDraft } from "./rule-form.js";
import { rulesCatalogue, useRuleNames } from "./rule-names.js";

export interface StepsHostOptions {
  draft: RuleDraft;
  change: (next: (draft: RuleDraft) => RuleDraft) => void;
  /** The screen's root: focus targets (`data-re-focus`) are looked for inside it. */
  root: RefObject<HTMLElement | null>;
  /** The animations a step can play (the Alerts screens' catalogue). */
  animations: AlertsCatalogue | null;
  /** What a message can put in, when the draft's triggers do not say. */
  variables?: readonly string[];
  /** What is wrong with a block, by its key (a saved rule's problems), or null. */
  noteFor?: (key: string) => string | null;
  /** What would stop a block working now, by its key (the Core's problems), or null: "Needs a look". */
  lookFor?: (key: string) => string | null;
  /** Blocks open at the start. */
  open?: readonly string[];
}

export interface StepsHost {
  api: EditorApi;
  /** The animation picker and the live region the blocks speak through. */
  overlays: ReactElement;
  /** Something a box holds that can't be read yet, or null. */
  unreadable: string | null;
}

export function useStepsHost({ draft, change, root, animations, variables, noteFor, lookFor, open: firstOpen = [] }: StepsHostOptions): StepsHost {
  const bridge = useBridge();
  const toaster = useToaster();
  const [catalogue, setCatalogue] = useState<RulesCatalogue | null>(null);
  useEffect(() => {
    void rulesCatalogue(bridge).then(setCatalogue, () => undefined);
  }, [bridge]);

  const [scenes, setScenes] = useState<readonly string[]>([]);
  useEffect(() => {
    void bridge.request("obs.getState", {}).then(
      (s) => setScenes(s.scenes.map((x) => x.name)),
      () => undefined,
    );
  }, [bridge]);

  // A reward step or trigger needs the channel's rewards; read again when they change (S-14, S-15).
  const wantsRewards = draft.triggers.some((t) => t.event === "twitch.reward.redeemed" || t.event === "twitch.reward.updated");
  const [rewards, setRewards] = useState<{ list: readonly { id: string; title: string; madeHere: boolean }[]; note: string | null } | null>(null);
  const [rewardsAsk, setRewardsAsk] = useState(0);
  useEffect(() => bridge.subscribe("rewards.changed", ({ redemption }) => void (redemption || setRewardsAsk((n) => n + 1))), [bridge]);
  const rewardsAsked = useRef(-1);
  useEffect(() => {
    if (!wantsRewards || rewardsAsked.current === rewardsAsk) return;
    rewardsAsked.current = rewardsAsk;
    void bridge.request("rules.channelRewards", {}).then(
      (r) => setRewards({ list: r.rewards.map((x) => ({ id: x.id, title: x.title, madeHere: x.madeHere })), note: r.unavailable }),
      () => setRewards((old) => old ?? { list: [], note: "Your channel point rewards could not be listed, so this plays for any reward." }),
    );
  }, [bridge, wantsRewards, rewardsAsk]);

  const { labels, rules, overlay, playlists } = useRuleNames(catalogue, animations, (id) => rewards?.list.find((r) => r.id === id)?.title);

  const auth = useTopic("twitch.auth");
  const twitchGranted: ReadonlySet<TwitchFeature> | null = auth?.broadcaster.status === "signed-in" ? new Set(auth.broadcaster.granted) : null;
  async function allowOnTwitch(feature: TwitchFeature): Promise<void> {
    try {
      const signIn = await bridge.request("twitch.signIn", { slot: "broadcaster", features: [feature] });
      if (isActivationLink(signIn.verificationUri)) window.open(signIn.verificationUri, "_blank", "noopener");
      toaster.show({ kind: "done", title: "Twitch's page is open in your browser", text: `Enter the code ${signIn.userCode} there if Twitch asks for it.` });
    } catch (err) {
      toaster.show({ kind: "problem", title: "Twitch sign-in did not start", text: failureText(err, "change") });
    }
  }

  const [openKeys, setOpenKeys] = useState<ReadonlySet<string>>(() => new Set(firstOpen));
  const setOpen = (key: string, isOpen: boolean): void =>
    setOpenKeys((keys) => {
      if (keys.has(key) === isOpen) return keys;
      const next = new Set(keys);
      if (isOpen) next.add(key);
      else next.delete(key);
      return next;
    });

  const [focusTarget, setFocusTarget] = useState<{ target: string } | null>(null);
  useLayoutEffect(() => {
    if (!focusTarget) return;
    const el = root.current?.querySelector<HTMLElement>(`[data-re-focus="${CSS.escape(focusTarget.target)}"]`);
    el?.focus();
    el?.scrollIntoView?.({ block: "nearest" });
  }, [focusTarget, root]);

  const [announcement, setAnnouncement] = useState("");
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [picking, setPicking] = useState<{ current: string; onPick: (id: string) => void } | null>(null);

  const unreadableMap = useRef(new Map<string, string>());
  const [unreadable, setUnreadableText] = useState<string | null>(null);
  const setUnreadable = (box: string, text: string | null): void => {
    if (text === null) unreadableMap.current.delete(box);
    else unreadableMap.current.set(box, text);
    setUnreadableText([...unreadableMap.current.values()][0] ?? null);
  };

  const api: EditorApi = {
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
    ...(variables ? { variables } : {}),
    change,
    isOpen: (key) => openKeys.has(key),
    setOpen,
    focusLater: (t) => setFocusTarget({ target: t }),
    announce: setAnnouncement,
    noteFor: noteFor ?? (() => null),
    ...(lookFor ? { lookFor } : {}),
    setUnreadable,
    pickAnimation: (current, onPick) => setPicking({ current, onPick }),
    twitchGranted,
    allowOnTwitch: (feature) => void allowOnTwitch(feature),
    openMenu,
    setOpenMenu,
  };

  const overlays = (
    <>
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
    </>
  );
  return { api, overlays, unreadable };
}
