/** The Reward requests icon, with how many wait on it, and its panel (D-67): each request with Refund and Done, as the Reward requests panel does them. */
import type { ReactElement } from "react";
import { RailItem, RailPanel, useRailPanel } from "@showsteward/ui";
import { RequestList, useRewardRequests } from "../../rewards/reward-requests-panel.js";
import { rewardsLabel } from "./icons-format.js";
import type { ToolProps } from "./tool.js";

export function RewardsTool({ data: { connection } }: ToolProps): ReactElement {
  const panel = useRailPanel("rewards");
  const requests = useRewardRequests(connection);
  return (
    <>
      <RailItem label={rewardsLabel(requests.waiting)} icon="award" count={requests.waiting} panel={panel} />
      <RailPanel panel={panel} title="Reward requests" icon="award" width={364}>
        <RequestList data={requests} small />
      </RailPanel>
    </>
  );
}
