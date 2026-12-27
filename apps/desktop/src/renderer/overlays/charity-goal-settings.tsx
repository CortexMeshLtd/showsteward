/**
 * S-O16 "A charity campaign" (decision record 51): the settings and preview of a goal bar that follows
 * the total of Tiltify, DonorDrive or Twitch charity. The Core fills the bar in
 * (packages/core/src/donations/charity-goals.ts); these save the bar's choices with the rest of its
 * settings (`follows`, `service`, `nameFrom`, `whenNone`).
 */
import type { ReactElement } from "react";
import { Banner, buttonClass, Chip, SettingRow } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { comingSoonWords, INTEGRATIONS_ROUTE, isComingSoon, SERVICE_LOOK, serviceRoute } from "../donations/donations-format.js";
import { OutsideLink } from "../donations/service-parts.js";
import { useDonations } from "../donations/use-donations.js";
import { charityGoal, charityGoalLine, connectableCharities, GOAL_SERVICE_CHOICES, goalService, noCharityWords } from "./charity-goal-format.js";
import { GoalNameRows, TWITCH_DASHBOARD } from "./twitch-goal-settings.js";
import { ChoiceRow } from "./widget-rows.js";

type Props = Readonly<Record<string, unknown>>;
type Save = (patch: Record<string, unknown>) => Promise<boolean>;

export function CharityGoalSettings({
  props,
  connection,
  disabled,
  save,
}: {
  props: Props;
  connection: ConnectionState | null;
  disabled: boolean;
  save: Save;
}): ReactElement {
  const { value: state } = useDonations(connection);
  const goal = charityGoal(state, props);
  const whenNone = props.whenNone === "keep" ? "keep" : "hide";

  if (goal.kind === "nothing")
    return (
      <Banner
        tone="neutral"
        icon="info"
        title="No charity service is connected"
        text={`Connect ${connectableCharities(state)} and the bar follows its total. Until then the bar is hidden.`}
        actions={
          <a className={buttonClass({ variant: "primary", size: "sm" })} href={INTEGRATIONS_ROUTE}>
            Open Integrations
          </a>
        }
      />
    );

  return (
    <div className="col ovs-twitch-goal">
      {goal.kind === "campaign" && (
        <div className="card ovs-goal-now" role="status">
          <div className="row">
            <Chip tone="good" dot>
              {SERVICE_LOOK[goal.service.provider].name}
            </Chip>
            <span className="spacer" />
            <a className={buttonClass({ variant: "ghost", size: "sm" })} href={serviceRoute(goal.service.provider)}>
              Open its page
            </a>
          </div>
          <b className="don-words">{goal.campaign.name}</b>
          <div className="small muted">{charityGoalLine(goal)}</div>
        </div>
      )}
      {goal.kind === "none" && (
        <Banner
          tone="neutral"
          icon="info"
          title="No charity campaign is running on Twitch"
          text={`Start one in your Creator Dashboard and the bar picks it up by itself. Until then the bar is ${whenNone === "keep" ? "showing the last one" : "hidden"}.`}
          actions={<OutsideLink href={TWITCH_DASHBOARD} label="Charity on Twitch" />}
        />
      )}
      {goal.kind === "not-connected" && (
        <Banner
          tone="neutral"
          icon="info"
          title={`${SERVICE_LOOK[goal.service.provider].name} isn't connected`}
          text={
            state && isComingSoon(state, goal.service.provider)
              ? `${comingSoonWords(SERVICE_LOOK[goal.service.provider].name)} Until then the bar is hidden.`
              : "Connect it and the bar follows its total. Until then the bar is hidden."
          }
          actions={
            // Decision 65: nothing offers to connect a service that is "Coming soon".
            state && isComingSoon(state, goal.service.provider) ? undefined : (
              <a className={buttonClass({ variant: "primary", size: "sm" })} href={serviceRoute(goal.service.provider)}>
                Open its page
              </a>
            )
          }
        />
      )}
      {goal.kind === "loading" && <p className="muted small">Asking about your campaign…</p>}
      <div className="card ovs-settings">
        <SettingRow
          title="Which campaign"
          text="From the services you have connected"
          control={(names) => (
            <select
              className="select ovs-pick"
              {...names}
              value={goalService(props) ?? ""}
              disabled={disabled}
              onChange={(event) => void save({ service: event.currentTarget.value || undefined })}
            >
              {GOAL_SERVICE_CHOICES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          )}
        />
        <GoalNameRows props={props} theirs="The campaign's name" theirValue={undefined} disabled={disabled} save={save} />
        <ChoiceRow
          title="No campaign running"
          help="When it ends on Twitch"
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

/** Over the live preview while a bar that follows a campaign shows nothing on stream: why. */
export function CharityGoalHidden({ props, connection }: { props: Props; connection: ConnectionState | null }): ReactElement | null {
  const goal = charityGoal(useDonations(connection).value, props);
  return goal.kind === "campaign" ? null : <span className="ovs-state-note">{noCharityWords(goal, props)}</span>;
}
