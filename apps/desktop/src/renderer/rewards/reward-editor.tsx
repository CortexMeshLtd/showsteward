/**
 * The reward editor, mock-up S-15 (docs/v2/mockups/studio.html, "S-15 reward editor"): for rewards
 * ShowSteward made. Crumbs, name, how often it was redeemed, "Shown to viewers" and "Paused" (the two
 * ways viewers see it, together: UX-063); What viewers see, Limits (each number left of its switch, so
 * every switch shares one edge), What happens and When someone redeems it on the left; On Twitch, On
 * stream and Test on the right; Delete along the bottom. A new reward is made on Twitch when Save to
 * Twitch is pressed. From then on changes reach Twitch as they are made (decision 94): a switch or a
 * choice a moment later, typed ones as their box is left, and only while the whole form is right.
 *
 * Twitch's limits (Create Custom Rewards, https://dev.twitch.tv/docs/api/reference/channel-points):
 * a name of up to 45 characters, unique on the channel; a cost from 1 to 1,000,000,000; a cooldown
 * shown on Twitch only from a minute; limits from 1. Apps cannot upload a reward's icon. The cost
 * shows 25,000 as the list does, except while it is typed in.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import { REWARD_LIMITS, type AlertsCatalogue, type Reward } from "@showsteward/protocol";
import {
  Banner,
  Button,
  EditorFooter,
  EmptyState,
  Icon,
  PageHeader,
  SettingRow,
  Switch,
  useConfirm,
  useToaster,
  spell,
  spelt,
  type InsertValue,
} from "@showsteward/ui";
import { useBridge, useTopic } from "../bridge.js";
import { AlertArt } from "../alerts/alert-art.js";
import { secondsWords, type AnimationOption } from "../alerts/alerts-format.js";
import { useEditAnimation } from "../alerts/edit-in-studio.js";
import { AnimationPicker } from "../animations/animation-picker.js";
import { clockText, failureText } from "../commands/commands-format.js";
import { VarText } from "../shell/var-text.js";
import { ErrorLine } from "../commands/commands-ui.js";
import { openRuleEditor, ruleRoute } from "../rules/rule-routes.js";
import { useLeaveGuard } from "../shell/leave-guard.js";
import { typingIn } from "../shell/typing.js";
import { studioCrumbs } from "../studio/studio-routes.js";
import { soundRoute } from "../sounds/sounds-format.js";
import {
  charactersText,
  costShown,
  draftOf,
  followReward,
  newDraft,
  readDraft,
  REWARD_COLOURS,
  redeemedLine,
  sameDraft,
  twitchRewardsPage,
  type RewardDraft,
  type RewardField,
} from "./rewards-format.js";
import { useAllowOnTwitch, useOpenRewardTitle, useRewardTest, type RewardsData } from "./rewards-view.js";

/** After a switch or a choice, in case another follows. */
const SAVE_AFTER_MS = 800;

export interface RewardEditorProps {
  /** The reward's id, or null for a new one. */
  id: string | null;
  data: RewardsData;
  catalogue: AlertsCatalogue | null;
  refreshCatalogue: () => Promise<void>;
}

function Sect({ heading, children }: { heading: string; children: ReactNode }): ReactElement {
  return (
    <div className="sect">
      <h2 className="sec-title">{heading}</h2>
      {children}
    </div>
  );
}

/** What the chat message can say (S-15): the same "Click to insert" chips as every editor (UX-033). */
const CHAT_VALUES: readonly InsertValue[] = [
  { token: "{user}", help: "The viewer who redeemed it" },
  { token: "{reward}", help: "The reward's name" },
  { token: "{input}", help: "What they typed, if the reward asks" },
];

const optionOf = (catalogue: AlertsCatalogue | null, id: string | null): AnimationOption | undefined =>
  id ? catalogue?.groups.flatMap((g) => g.animations).find((a) => a.id === id) : undefined;

export function RewardEditor({ id, data, catalogue, refreshCatalogue }: RewardEditorProps): ReactElement {
  const page = data.state.kind === "ready" ? data.state.page : null;
  const reward = id === null ? null : (page?.rewards.find((r) => r.id === id) ?? null);
  if (id !== null && !reward) {
    const loading = data.state.kind === "loading";
    const title = loading ? "A reward" : "Reward not found";
    return (
      <section className="rewards-page" aria-labelledby="rewards-title">
        <PageHeader crumbs={studioCrumbs("rewards", { label: title })} title={title} headingId="rewards-title" />
        <div className="panel">
          {loading ? (
            <div className="empty">
              <span className="spinner" aria-hidden="true" />
              <p>Asking Twitch for the reward…</p>
            </div>
          ) : (
            <EmptyState
              icon="award"
              title={page?.status === "ready" ? "This reward isn't on your channel" : "The reward could not be loaded"}
              text={page ? (page.message ?? "It may have been deleted on Twitch.") : "ShowSteward's background service did not answer."}
              asWritten
            />
          )}
        </div>
      </section>
    );
  }
  if (reward && !reward.madeHere) return <ElsewhereNotice reward={reward} />;
  return (
    <Form
      key={reward?.id ?? "new"}
      reward={reward}
      used={page?.rewards.length ?? 0}
      taken={page?.rewards ?? []}
      data={data}
      catalogue={catalogue}
      refreshCatalogue={refreshCatalogue}
    />
  );
}

/** A reward made on Twitch or by another app: ShowSteward cannot change it (S-14's note). */
function ElsewhereNotice({ reward }: { reward: Reward }): ReactElement {
  useOpenRewardTitle(reward.id, reward.title);
  return (
    <section className="rewards-page" aria-labelledby="rewards-title">
      <PageHeader crumbs={studioCrumbs("rewards", { label: reward.title, asWritten: true })} title={<>{reward.title}</>} headingId="rewards-title" />
      <Banner
        tone="info"
        icon="lock"
        title="This reward can be seen here, but not changed"
        text="Twitch only lets an app edit, pause or mark as done the rewards it made itself. Use Recreate in ShowSteward on Channel rewards to make a copy that can be managed here."
      />
    </section>
  );
}

interface FormProps {
  reward: Reward | null;
  used: number;
  taken: readonly Reward[];
  data: RewardsData;
  catalogue: AlertsCatalogue | null;
  refreshCatalogue: () => Promise<void>;
}

function Form({ reward, used, taken, data, catalogue, refreshCatalogue }: FormProps): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const uid = useId();
  const [confirm, confirmDialog] = useConfirm();
  const editTheAnimation = useEditAnimation();
  const test = useRewardTest();
  const allow = useAllowOnTwitch();
  const auth = useTopic("twitch.auth");
  const canManage = auth?.broadcaster.status === "signed-in" && auth.broadcaster.granted.includes("rewards");
  const login = auth?.broadcaster.account?.login ?? null;
  const [draft, setDraftState] = useState<RewardDraft>(() => (reward ? draftOf(reward) : newDraft()));
  const draftRef = useRef(draft);
  const setDraft = (next: RewardDraft): void => {
    draftRef.current = next;
    setDraftState(next);
  };
  /** The reward as it was opened or saved last: what differs from it is not saved yet. */
  const [base, setBaseState] = useState(draft);
  const baseRef = useRef(base);
  const setBase = (next: RewardDraft): void => {
    baseRef.current = next;
    setBaseState(next);
  };
  /** Set once the reward is deleted: nothing of it is left to save. */
  const gone = useRef(false);
  const [error, setError] = useState<{ field: RewardField | "twitch"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  /** When Twitch last took this form's changes, here. */
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [picker, setPicker] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const root = useRef<HTMLElement>(null);
  const [costFocused, setCostFocused] = useState(false);
  // Decision record 66: a sound's reward plays its sound, set in Sounds (S-57), not here.
  const soundOf = reward?.happens.sound ?? null;
  const editable = reward ? reward.happens.editable && !soundOf : true;
  const name = draft.title.trim() || (reward ? reward.title : "New reward");
  useOpenRewardTitle(reward?.id ?? null, reward?.title ?? "");
  useEffect(() => title.current?.focus(), []);
  const unsaved = !sameDraft(draft, base);
  useLeaveGuard({
    name: () => (draftRef.current.title.trim() ? `"${draftRef.current.title.trim()}"` : "this reward"),
    dirty,
    // One on Twitch is saved on the way out without a question; a new one is asked about.
    quiet: reward !== null,
    save: () => send(true),
  });
  // The reward changed elsewhere: the form follows it, except for what was typed here.
  const seen = useRef(base);
  useLayoutEffect(() => {
    if (!reward || saving) return;
    const fresh = draftOf(reward);
    if (sameDraft(fresh, seen.current)) return;
    seen.current = fresh;
    setDraft(followReward(draftRef.current, baseRef.current, fresh));
    setBase(fresh);
  }, [reward, saving]);

  function dirty(): boolean {
    return !gone.current && !sameDraft(draftRef.current, baseRef.current);
  }
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => clearTimeout(timer.current ?? undefined), []);
  /** Sends what differs in a moment; `finished`: the box was left, so there is nothing half typed to wait for. */
  const soon = (finished: boolean): void => {
    clearTimeout(timer.current ?? undefined);
    if (!reward || !dirty()) return;
    timer.current = setTimeout(
      () => {
        if (finished || !typingIn(root.current)) void latestSend.current();
      },
      finished ? 0 : SAVE_AFTER_MS,
    );
  };
  const change = (next: Partial<RewardDraft>): void => {
    setDraft({ ...draftRef.current, ...next });
    setError(null);
    soon(false);
  };
  // Allowed on Twitch meanwhile: what waited for that goes.
  useEffect(() => {
    if (canManage) soon(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only as it is allowed
  }, [canManage]);
  const option = optionOf(catalogue, draft.animation);
  const animationName = option?.name ?? reward?.happens.animation?.name ?? draft.animation ?? "";
  const ids = {
    title: `${uid}-title`,
    name: `${uid}-name`,
    cost: `${uid}-cost`,
    prompt: `${uid}-prompt`,
    colour: `${uid}-colour`,
    cooldown: `${uid}-cooldown`,
    perStream: `${uid}-per-stream`,
    perUser: `${uid}-per-user`,
    chat: `${uid}-chat`,
    error: `${uid}-error`,
  };
  const fieldError = (field: RewardField): string | null => (error?.field === field ? error.text : null);
  const invalid = (field: RewardField) => (error?.field === field ? { "aria-invalid": true, "aria-describedby": ids.error } : {});

  /** One save at a time: leaving while one is on its way waits for that one. */
  const sending = useRef<Promise<true | string> | null>(null);
  /**
   * Saves the form to Twitch. True once Twitch has it; otherwise why not, shown on the form as well. `asked`: somebody
   * pressed Save, or is leaving, so a box that is wrong is gone to.
   */
  async function send(asked: boolean): Promise<true | string> {
    let answer: true | string = true;
    while (sending.current) answer = await sending.current;
    // Changed again while that one was on its way.
    if (reward && answer === true && !dirty()) return true;
    sending.current = sendNow(asked).finally(() => {
      sending.current = null;
    });
    return sending.current;
  }
  const latestSend = useRef((): Promise<void> => Promise.resolve());
  latestSend.current = async () => {
    if (canManage && dirty()) await send(false);
  };
  async function sendNow(asked: boolean): Promise<true | string> {
    const sent = draftRef.current;
    const read = readDraft(sent);
    if (!read.ok) {
      setError({ field: read.field, text: read.error });
      if (asked) document.getElementById(ids[read.field])?.focus();
      return read.error;
    }
    setSaving(true);
    try {
      const happens = editable ? { animation: sent.animation, chat: sent.chatOn ? sent.chat.trim() : null } : undefined;
      const saved = await bridge.request("rewards.save", { ...(reward ? { id: reward.id } : {}), reward: read.fields, ...(happens ? { happens } : {}) });
      setBase(sent);
      setSavedAt(Date.now());
      setError(null);
      if (!reward) toaster.show({ kind: "done", title: `Made "${saved.title}" on Twitch` });
      await data.load();
      made.current = saved.id;
      return true;
    } catch (err) {
      const text = failureText(err, "save");
      setError({ field: "twitch", text });
      return text;
    } finally {
      setSaving(false);
    }
  }
  /** A new reward's id, once Twitch has it. */
  const made = useRef<string | null>(null);
  /** Save to Twitch, on a new reward: its own page opens in this one's place. */
  async function saveNew(): Promise<void> {
    if (sending.current) return;
    if ((await send(true)) === true && made.current) location.replace(`#rewards/${encodeURIComponent(made.current)}`);
  }

  async function remove(): Promise<void> {
    if (!reward) return;
    const ok = await confirm({
      title: `Delete "${reward.title}"?`,
      body: "It is removed from Twitch as well. Twitch marks any redemptions still waiting as done, so those points are not returned. To refund them, reject them on the dashboard first.",
      confirmLabel: "Delete",
      cancelLabel: "Keep it",
      tone: "danger",
    });
    if (!ok) return;
    try {
      await bridge.request("rewards.remove", { id: reward.id });
      gone.current = true;
      toaster.show({ kind: "done", title: `Deleted ${reward.title} from Twitch` });
      await data.load();
      location.hash = "#rewards";
    } catch (err) {
      toaster.show({ kind: "problem", title: `Could not delete "${reward.title}"`, text: failureText(err, "delete") });
    }
  }

  async function editAnimation(): Promise<void> {
    const rule = reward?.rule;
    if (!option || (option.builtIn && !rule)) return;
    await editTheAnimation({
      option,
      what: "reward",
      ownSoundVolume: 1,
      refresh: refreshCatalogue,
      // The copy plays from now on: the reward's rule changes at once, as the editor is about to close.
      use: async (copy) => {
        if (rule) await bridge.request("rules.useAnimation", { id: rule, animation: copy });
        change({ animation: copy });
        setBase({ ...baseRef.current, animation: copy });
      },
    });
  }

  const colourOk = /^#[0-9A-Fa-f]{6}$/.test(draft.colour.trim());
  const swatch = colourOk ? draft.colour.trim() : "#9147FF";
  const unchangedOnTwitch = !canManage;

  const head = (
    <div className="cmd-ed-head">
      <PageHeader
        crumbs={studioCrumbs("rewards", { label: reward ? reward.title : "New reward", asWritten: reward !== null })}
        title={<>{name}</>}
        headingId={ids.title}
        headingRef={title}
        lead={reward ? <>{redeemedLine(reward.stats, clockText)}</> : "Made on Twitch when you press Save to Twitch."}
        actions={
          // The two ways viewers see it, together (UX-063): shown at all, and paused (seen, but can't be redeemed).
          <div className="col rewards-shown-col">
            <label className="rewards-shown">
              <span className="small muted">Shown to viewers</span>
              <Switch label="Shown to viewers" on={draft.enabled} onChange={(on) => change({ enabled: on })} />
            </label>
            <label className="rewards-shown" title="Viewers can see it but can't redeem it until you unpause it.">
              <span className="small muted">Paused</span>
              <Switch label="Paused" aria-describedby={`${uid}-paused-help`} on={draft.paused} onChange={(on) => change({ paused: on })} />
              <span className="sr-only" id={`${uid}-paused-help`}>
                Viewers can see it but can't redeem it until you unpause it.
              </span>
            </label>
          </div>
        }
      />
      {unchangedOnTwitch && auth?.broadcaster.status === "signed-in" && (
        <Banner
          tone="warn"
          title="ShowSteward needs Twitch's permission to make and change rewards"
          text={reward ? "Allow it on Twitch, and your changes here are saved there." : "Allow it on Twitch, then press Save to Twitch."}
          actions={<Button label="Allow on Twitch" size="sm" onClick={() => void allow("rewards")} />}
          className="rewards-banner"
        />
      )}
      {error?.field === "twitch" && (
        <p className="error" role="alert" id={ids.error}>
          {error.text}
        </p>
      )}
    </div>
  );

  const limit = (
    label: string,
    help: string | null,
    on: boolean,
    setOn: (on: boolean) => void,
    value: string,
    setValue: (v: string) => void,
    field: RewardField,
    unit: string,
  ): ReactElement => (
    <SettingRow
      className="rewards-limit"
      title={label}
      text={
        help || fieldError(field) ? (
          <>
            {help}
            <ErrorLine id={ids.error} text={fieldError(field)} />
          </>
        ) : undefined
      }
      control={(names) => (
        // The number and its unit left of the switch, so every switch in the column has one edge (UX-063).
        <span className="row rewards-limit-control">
          <input
            className="input num rewards-num"
            id={ids[field as keyof typeof ids]}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            aria-label={`${label}: ${unit}`}
            disabled={!on}
            value={value}
            onChange={(e) => setValue(e.currentTarget.value)}
            {...invalid(field)}
          />
          <span className="small muted rewards-unit">{unit}</span>
          <Switch {...names} on={on} onChange={setOn} />
        </span>
      )}
    />
  );

  const happensSect = editable ? (
    <Sect heading="What happens">
      {draft.animation ? (
        <div className="card row cmd-anim-card">
          <AlertArt animation={option} alert="reward" icon="sparkle" width={112} iconSize="lg" />
          <div className="grow">
            <b>{animationName}</b>
            <div className="small muted">
              {option ? [option.builtIn ? "Built in" : "Yours", secondsWords(option.durationMs), "shows {user}"].join(" · ") : ""}
            </div>
          </div>
          <div className="col cmd-anim-actions">
            <Button label="Change" size="sm" disabled={!catalogue} onClick={() => setPicker(true)} />
            <Button
              label="Edit the animation"
              variant="ghost"
              size="sm"
              disabled={!catalogue || (option?.builtIn !== false && !reward?.rule)}
              title={option?.builtIn !== false && !reward?.rule ? "Save the reward first: a copy is made for it." : undefined}
              onClick={() => void editAnimation()}
            />
            <Button label="No animation" variant="ghost" size="sm" onClick={() => change({ animation: null })} />
          </div>
        </div>
      ) : (
        <div className="card row">
          <Icon name="award" size="lg" className="dim" />
          <div className="grow">
            <b>No animation of its own</b>
            <div className="small muted">
              {draft.skipQueue ? "The Channel reward alert plays, as for every reward." : "Nothing plays on screen when it is accepted."}
            </div>
          </div>
          <Button label="Choose an animation" size="sm" disabled={!catalogue} onClick={() => setPicker(true)} />
        </div>
      )}
      <SettingRow
        toggles
        title="Also send a chat message"
        control={(names) => <Switch {...names} on={draft.chatOn} onChange={(on) => change({ chatOn: on })} />}
        more={
          draft.chatOn ? (
            <div className="field">
              <label htmlFor={ids.chat}>Chat message</label>
              <VarText
                id={ids.chat}
                maxLength={REWARD_LIMITS.maxChat}
                value={draft.chat}
                placeholder="Drink up, {user}!"
                onChange={(text) => change({ chat: text.slice(0, REWARD_LIMITS.maxChat) })}
                values={CHAT_VALUES}
                between={<ErrorLine id={ids.error} text={fieldError("chat")} />}
                {...invalid("chat")}
              />
            </div>
          ) : undefined
        }
      />
      <div className="row">
        {reward?.rule ? (
          <Button
            label="Advanced: open as a rule"
            icon="sliders"
            variant="ghost"
            size="sm"
            onClick={() => void openRuleEditor(bridge.windows, ruleRoute(reward.rule))}
          />
        ) : (
          <span className="small dim">Save the reward to open what it does as a rule.</span>
        )}
      </div>
    </Sect>
  ) : soundOf ? (
    <Sect heading="What happens">
      <Banner
        tone="info"
        icon="volume"
        title={`Plays the sound #${soundOf.name}`}
        asWritten
        text="It was made with the sound, so the sound, its name and its cost are changed in Sounds."
        actions={
          <a className="btn sm" href={soundRoute(soundOf.id)}>
            {`Open #${soundOf.name}`}
          </a>
        }
      />
    </Sect>
  ) : (
    <Sect heading="What happens">
      <Banner
        tone="warn"
        title="Changed in the rule editor"
        text={`${reward?.happens.summary ?? ""}. This form cannot show it, so it is changed in the rule editor.`}
        asWritten
        actions={
          reward?.rule ? <Button label="Open as a rule" size="sm" onClick={() => void openRuleEditor(bridge.windows, ruleRoute(reward.rule))} /> : undefined
        }
      />
    </Sect>
  );

  const main = (
    <fieldset className="cmd-ed-main alerts-form" disabled={saving && !reward}>
      <legend className="sr-only">Reward</legend>
      <Sect heading="What viewers see">
        <div className="grid cmd-g2">
          <div className="field">
            <label htmlFor={ids.name}>Name</label>
            <input
              className="input"
              id={ids.name}
              maxLength={REWARD_LIMITS.maxTitle}
              autoComplete="off"
              value={draft.title}
              onChange={(e) => change({ title: e.currentTarget.value })}
              {...invalid("title")}
            />
            <ErrorLine id={ids.error} text={fieldError("title")} />
            <span className="help">{charactersText(draft.title, REWARD_LIMITS.maxTitle)}</span>
          </div>
          <div className="field">
            <label htmlFor={ids.cost}>Cost</label>
            <div className="row">
              <input
                className="input num rewards-cost"
                id={ids.cost}
                type="text"
                inputMode="numeric"
                autoComplete="off"
                // 25,000 as the list shows it, except while it is typed in (UX-063); either reads the same.
                value={costFocused ? draft.cost : costShown(draft.cost)}
                onFocus={() => setCostFocused(true)}
                onBlur={() => setCostFocused(false)}
                onChange={(e) => change({ cost: e.currentTarget.value })}
                {...invalid("cost")}
              />
              <span className="muted small">channel points</span>
            </div>
            <ErrorLine id={ids.error} text={fieldError("cost")} />
          </div>
        </div>
        <div className="field">
          <label htmlFor={ids.prompt}>Description</label>
          <textarea
            className="input"
            id={ids.prompt}
            rows={2}
            maxLength={REWARD_LIMITS.maxPrompt}
            value={draft.prompt}
            onChange={(e) => change({ prompt: e.currentTarget.value })}
            {...invalid("prompt")}
          />
          <ErrorLine id={ids.error} text={fieldError("prompt")} />
          <span className="help">{`Shown under the name on Twitch. ${charactersText(draft.prompt, REWARD_LIMITS.maxPrompt)}.${reward ? " Twitch keeps the old description if this is left empty." : ""}`}</span>
        </div>
        <SettingRow
          toggles
          className="rewards-flat"
          title="Ask the viewer to type something"
          text={<>Their text arrives with the redemption, as {"{input}"}.</>}
          control={(names) => <Switch {...names} on={draft.userInput} onChange={(on) => change({ userInput: on })} />}
        />
        <div className="field">
          <span className="label" id={`${uid}-colour-label`}>
            {spell("Colour")}
          </span>
          <div className="row rewards-colours" role="group" aria-labelledby={`${uid}-colour-label`}>
            {REWARD_COLOURS.map((c) => (
              <button
                key={c}
                type="button"
                className={draft.colour.toUpperCase() === c ? "sw on" : "sw"}
                style={{ background: c }}
                aria-label={spelt`Colour ${c}`}
                aria-pressed={draft.colour.toUpperCase() === c}
                onClick={() => change({ colour: c })}
              />
            ))}
            <input
              className="input mono rewards-hex"
              id={ids.colour}
              aria-label={spell("Colour as a hex code")}
              maxLength={7}
              value={draft.colour}
              onChange={(e) => change({ colour: e.currentTarget.value })}
              {...invalid("colour")}
            />
          </div>
          <ErrorLine id={ids.error} text={fieldError("colour")} />
        </div>
        <Banner
          tone="neutral"
          icon="image"
          title="The icon is set on Twitch"
          text="Twitch doesn't let apps upload a reward's icon. Until you add one there, viewers see Twitch's standard icon on your colour."
          actions={
            <a className="btn ghost sm" href={twitchRewardsPage(login)} target="_blank" rel="noopener noreferrer">
              Set icon on Twitch <Icon name="external" size="sm" />
            </a>
          }
        />
      </Sect>
      <Sect heading="Limits">
        {limit(
          "Cooldown",
          "Time before anyone can redeem it again.",
          draft.cooldownOn,
          (on) => change({ cooldownOn: on }),
          draft.cooldownMinutes,
          (v) => change({ cooldownMinutes: v }),
          "cooldown",
          "minutes",
        )}
        {limit(
          "Most times a stream",
          "For everyone added together.",
          draft.perStreamOn,
          (on) => change({ perStreamOn: on }),
          draft.perStream,
          (v) => change({ perStream: v }),
          "perStream",
          "times",
        )}
        {limit(
          "Most times a stream, for each viewer",
          null,
          draft.perUserOn,
          (on) => change({ perUserOn: on }),
          draft.perUser,
          (v) => change({ perUser: v }),
          "perUser",
          "times",
        )}
      </Sect>
      {happensSect}
      <Sect heading="When someone redeems it">
        <div className="col" role="radiogroup" aria-label="When someone redeems it">
          <label className="card check rewards-choice">
            <input className="radio" type="radio" name={`${uid}-mode`} checked={draft.skipQueue} onChange={() => change({ skipQueue: true })} />
            <span>
              <b>Mark as done automatically</b>
              <br />
              <span className="muted small">The animation plays and the redemption is finished. Best for instant effects like this one.</span>
            </span>
          </label>
          <label className="card check rewards-choice">
            <input className="radio" type="radio" name={`${uid}-mode`} checked={!draft.skipQueue} onChange={() => change({ skipQueue: false })} />
            <span>
              <b>I'll approve each one</b>
              <br />
              <span className="muted small">
                It waits in the dashboard's Reward requests panel. Accept to play it, or reject and the viewer gets their points back.
              </span>
            </span>
          </label>
        </div>
      </Sect>
    </fieldset>
  );

  const aside = (
    <aside className="ed-side" aria-label="How it looks">
      <h2 className="panel-title">On Twitch</h2>
      <div className="card row top">
        <div className="rewards-tile" style={{ background: swatch }} aria-hidden="true">
          {reward?.image ? <img src={reward.image} alt="" width={56} height={56} /> : <Icon name="award" size="xl" />}
        </div>
        <div className="grow">
          <b>{name}</b>
          <div className="small muted">{draft.prompt}</div>
          <span className="chip rewards-cost-chip">
            <span className="dot" style={{ background: swatch }} /> {costShown(draft.cost)}
          </span>
          {draft.paused && <span className="chip warn rewards-cost-chip">Paused</span>}
        </div>
      </div>
      <h2 className="panel-title">On stream</h2>
      <div className="rewards-stage">
        {draft.animation ? (
          <AlertArt animation={option} alert="reward" icon="sparkle" width={260} iconSize="xl" />
        ) : (
          <p className="small muted">{draft.skipQueue ? "The Channel reward alert plays." : "Nothing plays on screen."}</p>
        )}
        {draft.animation && <span className="small muted">{animationName}</span>}
      </div>
      <div className="row">
        <Button label="Test" icon="play" disabled={!reward} title={reward ? undefined : "Save the reward first."} onClick={() => reward && void test(reward)} />
      </div>
      {reward && unsaved && <p className="small muted">Test plays the reward as it was saved last.</p>}
      <p className="small dim">
        {reward
          ? `ShowSteward can edit this reward because it made it. ${used} of your ${REWARD_LIMITS.maxRewards} rewards are in use.`
          : `${used} of your ${REWARD_LIMITS.maxRewards} rewards are in use.`}
      </p>
    </aside>
  );

  return (
    <section ref={root} className="cmd-editor rewards-editor" aria-labelledby={ids.title} onBlur={() => soon(true)}>
      <div className="cmd-ed-body">
        {head}
        <div className="ed">
          {main}
          {aside}
        </div>
      </div>
      {/* The footer says whether Twitch has it (UX-035). */}
      <EditorFooter
        start={reward && <Button label="Delete" icon="trash" variant="danger" size="sm" disabled={!canManage} onClick={() => void remove()} />}
        status={
          error
            ? "Not saved to Twitch: see the note in red above"
            : !reward
              ? "Not saved to Twitch yet"
              : saving
                ? "Saving to Twitch…"
                : unsaved
                  ? !canManage
                    ? "Not saved to Twitch yet"
                    : typingIn(root.current)
                      ? "Saves to Twitch when you leave the box"
                      : "Saving to Twitch…"
                  : savedAt !== null
                    ? `Saved to Twitch at ${clockText(savedAt)}`
                    : "Saved to Twitch"
        }
        tone={error ? "bad" : !reward || (unsaved && !canManage) ? "warn" : unsaved || saving ? "quiet" : "saved"}
        secondary={
          reward && error?.field === "twitch" && <Button label="Try again" size="sm" disabled={!canManage} busy={saving} onClick={() => void send(true)} />
        }
        primary={
          !reward && (
            <Button
              label="Save to Twitch"
              variant="primary"
              busy={saving}
              disabled={
                !canManage ||
                used >= REWARD_LIMITS.maxRewards ||
                taken.some((r) => r.title.toLowerCase() === draft.title.trim().toLowerCase() && draft.title.trim() !== "")
              }
              title={taken.some((r) => r.title.toLowerCase() === draft.title.trim().toLowerCase()) ? "You already have a reward with this name." : undefined}
              onClick={() => void saveNew()}
            />
          )
        }
      />
      {picker && catalogue && (
        <AnimationPicker
          title={draft.title.trim() ? `Animation for "${draft.title.trim()}"` : "Animation for this reward"}
          current={draft.animation}
          onPick={(next) => change({ animation: next })}
          onClose={() => setPicker(false)}
        />
      )}
      {confirmDialog}
    </section>
  );
}
