/**
 * The Post to Discord step open (decision record 34, S-17-discord), in the rule editor and in a command's steps: the
 * webhook it posts through (S-47 holds one, so the step names it), the message with Insert chips, who gets pinged as
 * S-47 offers it, and Test, which posts it now. In a rehearsal and in Test this rule it is only listed.
 */
import { useState, type ReactElement } from "react";
import { DISCORD_ACTION, discordRoleIdSchema } from "@showsteward/protocol";
import { useTopic } from "../bridge.js";
import { postsTo } from "../discord/discord-format.js";
import { MessageBox, SelectBox, TextBox } from "./rule-inputs.js";
import { DISCORD_STEP_LISTED, DISCORD_STEP_PINGS, discordStepOf } from "./discord-step-words.js";
import { Line, StepTest } from "./web-program-fields.js";

type Put = (changes: Record<string, unknown>) => void;

export function DiscordStepFields({ p, put, focus }: { p: Record<string, unknown>; put: Put; focus: string }): ReactElement {
  const discord = useTopic("discord.state");
  const step = discordStepOf(p);
  const hook = discord?.hook ?? null;
  /** What was typed in the role's box, kept here until it is a role's id: only an id is saved. */
  const [typedRole, setTypedRole] = useState<string | null>(null);
  const roleWrong = step.ping === "role" && step.role === null && typedRole !== null && typedRole.trim() !== "";
  return (
    <>
      <div className="wp-form">
        <Line label="Posts to" top>
          {hook && discord ? (
            <span className="small dc-step-to">
              {postsTo(discord)}. <a href="#integrations/discord">Change it in Integrations</a>
            </span>
          ) : (
            <span className="small dc-step-to">
              Discord isn't connected. <a href="#integrations/discord">Connect it in Integrations</a>
            </span>
          )}
        </Line>
        <Line label="Message" top>
          <MessageBox label="Message to post" focusKey={focus} value={step.words} onChange={(words) => put({ words })} />
        </Line>
        <Line label="Who gets pinged" top>
          <SelectBox label="Who gets pinged" value={step.ping} choices={DISCORD_STEP_PINGS} onChange={(ping) => put({ ping })} />
          {step.ping === "role" && (
            <TextBox
              label="The role's id"
              mono
              value={typedRole ?? step.role ?? ""}
              placeholder="The role's id"
              onChange={(typed) => {
                setTypedRole(typed);
                const read = discordRoleIdSchema.safeParse(typed.trim());
                const role = read.success ? read.data : null;
                if (role !== step.role) put({ role });
              }}
            />
          )}
          {roleWrong && <span className="error">A role's id is a long number. In Discord, right-click the role and press Copy Role ID.</span>}
          <span className="small dim">@everyone and @here in the message never ping. What viewers type is posted as they typed it, never as a link.</span>
        </Line>
      </div>
      <StepTest action={DISCORD_ACTION} params={p} note="Posts it now, with the sample data from Test this rule" />
      <p className="small dim">{DISCORD_STEP_LISTED}</p>
    </>
  );
}
