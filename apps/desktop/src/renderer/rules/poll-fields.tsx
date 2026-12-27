/**
 * The settings of the poll and prediction steps in the rule editor (S-17 "the new actions",
 * decision record 40): the question, the choices or outcomes, how long it is open and channel point
 * voting, ending a poll, locking a prediction, and paying out or cancelling one. The same steps are
 * what deck buttons and hotkeys run (S-22).
 */
import type { ReactElement } from "react";
import { POLL_LIMITS, PREDICTION_LIMITS, secondsWords, type ActionNode } from "@showsteward/protocol";
import { Button, Segmented } from "@showsteward/ui";
import { Labelled, NumberBox, PermissionNote, SelectBox, TextBox } from "./rule-inputs.js";
import { POLL_ACTIONS, POLL_TIMES, PREDICTION_TIMES } from "./poll-words.js";

type ActionStep = Extract<ActionNode, { type: "action" }>;

export const hasPollFields = (action: string): boolean => POLL_ACTIONS.includes(action);

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(str) : []);
const count = (text: string): number => Array.from(text).length;

/** How long it is open: the usual times, and any other the step already has. */
function TimeBox({
  label,
  value,
  times,
  onChange,
}: {
  label: string;
  value: unknown;
  times: readonly number[];
  onChange: (seconds: number) => void;
}): ReactElement {
  const seconds = typeof value === "number" ? value : times[0]!;
  const all = times.includes(seconds) ? times : [...times, seconds].sort((a, b) => a - b);
  return (
    <SelectBox
      label={label}
      value={String(seconds)}
      choices={all.map((s) => ({ value: String(s), label: secondsWords(s) }))}
      onChange={(v) => onChange(Number(v))}
    />
  );
}

/** The question, with how many characters it has (Twitch's limit). */
function QuestionRow({
  value,
  max,
  label,
  placeholder,
  focus,
  put,
}: {
  value: string;
  max: number;
  label: string;
  placeholder: string;
  focus: string;
  put: (v: string) => void;
}): ReactElement {
  return (
    <Labelled label="Question">
      <TextBox label={label} focusKey={focus} value={value} placeholder={placeholder} onChange={put} />
      <span className="small dim re-count num">{`${count(value)} of ${max}`}</span>
    </Labelled>
  );
}

/** The choices or outcomes: a box each, with Remove, and Add. */
function OptionRows({
  noun,
  values,
  min,
  max,
  put,
}: {
  noun: "Choice" | "Outcome";
  values: string[];
  min: number;
  max: number;
  put: (values: string[]) => void;
}): ReactElement {
  const shown = values.length > 0 ? values : ["", ""];
  return (
    <Labelled label={`${noun}s`}>
      <div className="row wrap re-options">
        {shown.map((v, i) => (
          <span className="row re-option" key={i}>
            <TextBox
              label={`${noun} ${i + 1}`}
              value={v}
              placeholder={noun === "Choice" ? "The wither" : "Yes"}
              onChange={(next) => put(shown.map((x, j) => (j === i ? next : x)))}
            />
            {shown.length > min && (
              <Button
                label={`Remove ${noun.toLowerCase()} ${i + 1}`}
                icon="x"
                iconOnly
                variant="ghost"
                size="sm"
                onClick={() => put(shown.filter((_, j) => j !== i))}
              />
            )}
          </span>
        ))}
        {shown.length < max && (
          <Button label={`Add ${noun === "Choice" ? "a choice" : "an outcome"}`} icon="plus" variant="ghost" size="sm" onClick={() => put([...shown, ""])} />
        )}
      </div>
    </Labelled>
  );
}

const Permission = (): ReactElement => <PermissionNote feature="polls" what="run polls and predictions" />;

export function PollActionFields({ node, put, focus }: { node: ActionStep; put: (changes: Record<string, unknown>) => void; focus: string }): ReactElement {
  const p = node.params;
  switch (node.action) {
    case "twitch.poll.start": {
      const points = typeof p.pointsPerVote === "number" ? p.pointsPerVote : null;
      return (
        <>
          <QuestionRow
            label="Poll question"
            value={str(p.question)}
            max={POLL_LIMITS.question}
            placeholder="Which boss next?"
            focus={focus}
            put={(question) => put({ question })}
          />
          <OptionRows noun="Choice" values={list(p.choices)} min={POLL_LIMITS.minChoices} max={POLL_LIMITS.maxChoices} put={(choices) => put({ choices })} />
          <Labelled label="Open for">
            <TimeBox label="How long voting is open" value={p.seconds} times={POLL_TIMES} onChange={(seconds) => put({ seconds })} />
          </Labelled>
          <Labelled label="Points">
            <label className="check small">
              <input className="box" type="checkbox" checked={points !== null} onChange={(e) => put({ pointsPerVote: e.currentTarget.checked ? 100 : null })} />
              <span>Extra votes with channel points</span>
            </label>
            {points !== null && (
              <NumberBox
                label="Points for each extra vote"
                unit="points a vote"
                min={POLL_LIMITS.minPointsPerVote}
                max={POLL_LIMITS.maxPointsPerVote}
                value={points}
                onCommit={(v) => put({ pointsPerVote: v ?? 100 })}
              />
            )}
          </Labelled>
          <p className="small dim">
            Words like {"{user}"} or {"{args}"} are filled in when the step runs. If a poll is already running, the step fails and says so.
          </p>
          <Permission />
        </>
      );
    }
    case "twitch.poll.end":
      return (
        <>
          <Labelled label="Result">
            <Segmented
              label="The result in chat"
              className="re-seg re-seg-fit"
              value={p.removeFromChat === true ? 1 : 0}
              options={[{ label: "Keep the result in chat" }, { label: "Take it out" }]}
              onChange={(i) => put({ removeFromChat: i === 1 })}
            />
          </Labelled>
          <p className="small dim">Whichever poll is running.</p>
          <Permission />
        </>
      );
    case "twitch.prediction.start":
      return (
        <>
          <QuestionRow
            label="Prediction question"
            value={str(p.question)}
            max={PREDICTION_LIMITS.question}
            placeholder="Do we survive the night?"
            focus={focus}
            put={(question) => put({ question })}
          />
          <OptionRows
            noun="Outcome"
            values={list(p.outcomes)}
            min={PREDICTION_LIMITS.minOutcomes}
            max={PREDICTION_LIMITS.maxOutcomes}
            put={(outcomes) => put({ outcomes })}
          />
          <Labelled label="Open for">
            <TimeBox label="How long viewers can predict" value={p.seconds} times={PREDICTION_TIMES} onChange={(seconds) => put({ seconds })} />
          </Labelled>
          <p className="small dim">
            Words like {"{user}"} or {"{args}"} are filled in when the step runs. If a prediction is already running, the step fails and says so.
          </p>
          <Permission />
        </>
      );
    case "twitch.prediction.lock":
      return (
        <>
          <p className="small dim">Whichever prediction is open. Nobody can predict after this.</p>
          <Permission />
        </>
      );
    case "twitch.prediction.resolve": {
      const cancel = p.do === "cancel";
      const winner = typeof p.winner === "number" ? String(p.winner) : "args";
      return (
        <>
          <Labelled label="Do">
            <Segmented
              label="Pay out or cancel"
              className="re-seg re-seg-fit"
              value={cancel ? 1 : 0}
              options={[{ label: "Pay out" }, { label: "Cancel and give points back" }]}
              onChange={(i) => put(i === 1 ? { do: "cancel", winner: undefined } : { do: "pay-out", winner: "args" })}
            />
          </Labelled>
          {!cancel && (
            <Labelled label="Winner">
              <SelectBox
                label="Winner"
                value={winner}
                choices={[
                  { value: "args", label: "The outcome named in {args}" },
                  ...Array.from({ length: PREDICTION_LIMITS.maxOutcomes }, (_, i) => ({ value: String(i + 1), label: `Outcome ${i + 1}` })),
                ]}
                onChange={(v) => put({ winner: v === "args" ? "args" : Number(v) })}
              />
            </Labelled>
          )}
          <p className="small dim">
            {cancel
              ? "Everyone gets back the points they put in, before or after it locks."
              : "A mod can type \"!winner 2\" or the outcome's name. If no outcome matches, nothing is paid and the step fails. Paying out can't be undone."}
          </p>
          <Permission />
        </>
      );
    }
    default:
      return <></>;
  }
}
