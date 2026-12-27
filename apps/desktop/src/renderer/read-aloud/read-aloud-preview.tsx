/**
 * S-13's "What will be read" (mock-up "S-13-read"): a sample chat line, the words as they would be
 * read after the clean-up (`readAloud.cleanUp`), Listen (here only) and Test in OBS.
 */
import { useEffect, useId, useState, type ReactElement } from "react";
import type { ReadAloudStep } from "@showsteward/protocol";
import { Button } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { fillWords } from "./read-aloud-format.js";
import { useSayHere, useSayInObs } from "./read-aloud-step.js";

/** The words a step reads for a sample, before the clean-up. */
export function sampleText(step: ReadAloudStep, values: Readonly<Record<string, string>>, messageKey: "input" | "message"): string {
  return step.read === "words" ? fillWords(step.text, values) : (values[messageKey] ?? "");
}

/** "Read as:" for some words: the Core's clean-up, a moment after they stop changing; null while it is asked. */
export function useCleanedUp(text: string, cheer = false): string | null {
  const bridge = useBridge();
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setSaid(null);
    const timer = setTimeout(() => {
      bridge.request("readAloud.cleanUp", { text, ...(cheer ? { cheer } : {}) }).then(
        (r) => live && setSaid(r.said),
        () => live && setSaid(""),
      );
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [bridge, text, cheer]);
  return said;
}

/** "Read as:" / "Then read:" and the words, in quotes; plain words when nothing is left to read. */
export function Readout({ lead, said }: { lead: string; said: string | null }): ReactElement {
  return (
    <div className="readout" aria-live="polite">
      <span className="small muted">{lead}</span> {said === null ? "…" : said ? `"${said}"` : "Nothing: it would be skipped."}
    </div>
  );
}

export function ReadAloudPreview({
  step,
  command,
  sampleUser,
  sampleInput,
  testLabel,
}: {
  step: ReadAloudStep;
  /** The command's name, without "!". */
  command: string;
  sampleUser: string;
  sampleInput: string;
  testLabel: string;
}): ReactElement {
  const uid = useId();
  const sayHere = useSayHere();
  const obsTest = useSayInObs();
  const [input, setInput] = useState(sampleInput);
  const text = sampleText(step, { user: sampleUser, login: sampleUser, input, args: input, command }, "input");
  const said = useCleanedUp(text);
  const listenKey = `ra-listen-${uid}`;
  const params = { text, voice: step.voice, speed: step.speed, volume: step.volume };
  return (
    <>
      <h3>What will be read</h3>
      <div className="card cmd-chat">
        <div className="chat-line">
          <time className="chat-time">20:58</time>
          <div className="chat-body">
            <span className="chat-who cmd-viewer">{sampleUser}</span>
            {`: !${command} ${input}`}
          </div>
        </div>
      </div>
      <input
        className="input"
        id={`ra-sample-${uid}`}
        aria-label="Sample of what the viewer typed"
        value={input}
        maxLength={500}
        onChange={(event) => setInput(event.currentTarget.value)}
      />
      <Readout lead="Read as:" said={said} />
      <div className="row">
        <Button
          label={sayHere.playing === listenKey ? "Stop" : "Listen"}
          icon={sayHere.playing === listenKey ? "stop" : "play"}
          busy={sayHere.busy === listenKey}
          disabled={!text.trim()}
          onClick={() => void sayHere.say(listenKey, params)}
        />
        <Button label="Test in OBS" icon="tv" busy={obsTest.busy} disabled={!text.trim()} onClick={() => void obsTest.say(params, testLabel)} />
      </div>
      <p className="small dim">Type your own sample above to hear how it is cleaned up.</p>
    </>
  );
}
