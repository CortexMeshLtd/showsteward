/**
 * S-O16 (decision record 38): what a goal bar follows, its own target, the goal set on Twitch or a
 * charity campaign (charity-goal-settings.tsx), and the settings and preview for following Twitch. The Core fills the bar in from Twitch's goal
 * (packages/core/src/stream-info/goals.ts); these pieces save the bar's choices with the rest of
 * its settings (`follows`, `pick`, `nameFrom`, `whenNone`). Switching back to its own target keeps
 * what was set there.
 *
 * The goals come from `twitchGoals.get` and the `twitchGoals.state` topic. Without the permission
 * to read goals, "Allow it on Twitch" asks for it (X-03).
 */
import { useEffect, useId, useState, type ReactElement } from "react";
import type { TwitchGoalsState } from "@showsteward/protocol";
import { Banner, Button, Chip, Icon, SettingRow } from "@showsteward/ui";
import { useBridge, useTopic } from "../bridge.js";
import { usePermissionAsk } from "../connections/twitch-shared.js";
import { TWITCH_DASHBOARD } from "../donations/donations-format.js";
import { ChoiceRow, TextRow } from "./widget-rows.js";
import { GOAL_PICK_CHOICES, goalCardLines, goalFollows, goalPick, noGoalWords, pickedGoal, twitchGoalCard } from "./twitch-goal-format.js";

type Props = Readonly<Record<string, unknown>>;
type Save = (patch: Record<string, unknown>) => Promise<boolean>;

/** Twitch's creator dashboard, where goals are made and ended (Twitch does not let other apps make them). */
export { TWITCH_DASHBOARD };

/** The goals on Twitch, kept current while `active`. */
export function useTwitchGoals(active: boolean): TwitchGoalsState | null {
  const bridge = useBridge();
  const [state, setState] = useState<TwitchGoalsState | null>(null);
  useEffect(() => {
    if (!active) return;
    let live = true;
    let heard = false;
    const stop = bridge.subscribe("twitchGoals.state", (next) => {
      heard = true;
      setState(next);
    });
    bridge.request("twitchGoals.get", {}).then(
      (now) => {
        if (live && !heard) setState(now);
      },
      () => undefined,
    );
    return () => {
      live = false;
      stop();
    };
  }, [bridge, active]);
  return state;
}

/** "What it follows": a radio group of three cards. */
export function GoalFollowsCard({ props, disabled, save }: { props: Props; disabled: boolean; save: Save }): ReactElement {
  const id = useId();
  const follows = goalFollows(props);
  const choices = [
    { value: "own", title: "Its own target", text: "Donations, bits, subs, follows or a counter, towards a number you set here" },
    { value: "twitch", title: "From Twitch's goal", text: "The follower or sub goal you set in your Twitch Creator Dashboard" },
    { value: "charity", title: "A charity campaign", text: "The total from Tiltify, DonorDrive or Twitch charity" },
  ] as const;
  return (
    <div className="card ovs-follows">
      <h2 className="ovs-cap" id={`${id}-h`}>
        What it follows
      </h2>
      <div className="ovs-src-pick" role="radiogroup" aria-labelledby={`${id}-h`}>
        {choices.map((c) => (
          <label key={c.value} className={follows === c.value ? "card on" : "card"}>
            <input
              type="radio"
              className="radio"
              name={`${id}-follows`}
              checked={follows === c.value}
              disabled={disabled}
              onChange={() => void save({ follows: c.value === "own" ? undefined : c.value })}
            />
            <span className="col">
              <b>{c.title}</b>
              <span>{c.text}</span>
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}

/** "Name on stream": theirs or the streamer's own, and the box for it once that is chosen. */
export function GoalNameRows({
  props,
  theirs,
  theirValue,
  disabled,
  save,
}: {
  props: Props;
  /** The other choice: "Twitch's description", "The campaign's name". */
  theirs: string;
  theirValue: string | undefined;
  disabled: boolean;
  save: Save;
}): ReactElement {
  const own = props.nameFrom === "own";
  return (
    <>
      <ChoiceRow
        title="Name on stream"
        value={own ? "own" : "theirs"}
        choices={[
          { value: "theirs", label: theirs },
          { value: "own", label: "My own" },
        ]}
        disabled={disabled}
        onChange={(value) => void save({ nameFrom: value === "own" ? "own" : theirValue })}
      />
      {own && (
        <TextRow
          title="Name"
          naming
          help="Shown above the bar, such as Nether fund"
          value={typeof props.label === "string" ? props.label : ""}
          max={60}
          disabled={disabled}
          onCommit={(label) => void save({ label })}
        />
      )}
    </>
  );
}

const DashboardLink = ({ small }: { small?: boolean }): ReactElement => (
  <a className={small ? "btn ghost sm" : "btn sm"} href={TWITCH_DASHBOARD} target="_blank" rel="noopener noreferrer">
    <Icon name="external" size="sm" />
    <span>Goals on Twitch</span>
  </a>
);

/** The settings for a bar following Twitch: the goal on Twitch now (or why there is none), then its choices. */
export function TwitchGoalSettings({
  props,
  goals,
  disabled,
  save,
}: {
  props: Props;
  goals: TwitchGoalsState | null;
  disabled: boolean;
  save: Save;
}): ReactElement {
  const auth = useTopic("twitch.auth");
  const [needs, askDialog] = usePermissionAsk(auth);
  const pick = goalPick(props);
  const goal = pickedGoal(goals, pick);
  const card = twitchGoalCard(goals, goal);
  const lines = goal ? goalCardLines(goal) : null;
  const whenNone = props.whenNone === "keep" ? "keep" : "hide";

  if (card === "permission")
    return (
      <>
        <Banner
          tone="warn"
          icon="shield"
          title="ShowSteward can't see your goals yet"
          text="Twitch needs you to allow one more thing: reading your creator goals. Nothing else changes."
          actions={<Button label="Allow it on Twitch" size="sm" variant="primary" onClick={() => void needs("goals")} />}
        />
        {askDialog}
      </>
    );

  return (
    <div className="col ovs-twitch-goal">
      {card === "goal" && lines && (
        <div className="card ovs-goal-now" role="status">
          <div className="row">
            <Chip tone="good" dot>
              On Twitch now
            </Chip>
            <span className="spacer" />
            <DashboardLink small />
          </div>
          <b>{lines.title}</b>
          <div className="small muted">{lines.detail}</div>
        </div>
      )}
      {card === "none" && (
        <Banner
          tone="neutral"
          icon="info"
          title="No goal is running on Twitch"
          text={`Start a follower or sub goal in your Creator Dashboard and the bar picks it up straight away. Until then the bar is ${whenNone === "keep" ? "showing the last one" : "hidden"}.`}
          actions={<DashboardLink />}
        />
      )}
      {card === "loading" && <p className="muted small">Asking Twitch about your goals…</p>}
      <div className="card ovs-settings">
        <SettingRow
          title="Which goal"
          text="If you have more than one running"
          control={(names) => (
            <select className="select ovs-pick" {...names} value={pick} disabled={disabled} onChange={(e) => void save({ pick: e.currentTarget.value })}>
              {GOAL_PICK_CHOICES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          )}
        />
        {card !== "none" && <GoalNameRows props={props} theirs="Twitch's description" theirValue="twitch" disabled={disabled} save={save} />}
        <ChoiceRow
          title="No goal running"
          help="When you end it on Twitch"
          value={whenNone}
          choices={[
            { value: "hide", label: "Hide the bar" },
            { value: "keep", label: "Keep the last one" },
          ]}
          disabled={disabled}
          onChange={(value) => void save({ whenNone: value })}
        />
      </div>
    </div>
  );
}

/** Over the live preview while a bar following Twitch shows nothing on stream: why. */
export function TwitchGoalHidden({ props, goals }: { props: Props; goals: TwitchGoalsState | null }): ReactElement | null {
  const goal = pickedGoal(goals, goalPick(props));
  return goal ? null : <span className="ovs-state-note">{noGoalWords(twitchGoalCard(goals, goal), props)}</span>;
}

export { goalFollows };
