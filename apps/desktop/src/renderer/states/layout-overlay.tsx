/**
 * X-20 "A layout's overlay in OBS: what can go wrong" (states.html), shared by every screen that shows
 * it: Connections › OBS (S-05), Diagnostics (S-23), Read aloud's X-19 cards (S-31), and the dashboard's
 * warnings (D-18). Four variants, each about one layout and one scene:
 *
 *   taken-out      a dialog: "Leave BRB without one", then "Put it back" (main, last)
 *   not-answering  a card: "Reload it in OBS", and Details
 *   no-overlay     a banner: "Give it a layout" (a menu of layouts), "Leave it without"
 *   two-layouts    a banner: "Take Just Chatting's out", "Keep both"
 *
 * Use:
 *   <LayoutProblemView problem={p} state={layouts} />        the variant in place (a banner or a card)
 *   <LayoutProblemDialog problem={p} state={layouts} onClose />  the same in a dialog (X-19's and S-23's way in)
 *   <GiveLayoutMenu scene={…} state={layouts} />              the layout menu on its own (X-19's "Give it a layout")
 * The problems come from layoutProblems() (layout-overlay-format.ts). Each button changes only that one
 * thing in OBS (`overlayLayouts.fix`, `overlayLayouts.setSceneLayout`) and says what happened from the
 * Core's answer.
 */
import { useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import type { OverlayLayoutsState } from "@showsteward/protocol";
import { Button, Chip, Dialog, Icon, useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { MenuButton } from "../commands/commands-ui.js";
import { errorWords, useChatWorks } from "../connections/twitch-shared.js";
import type { LayoutsData } from "../overlays/overlay-frame.js";
import {
  fixDoneWords,
  goneWords,
  layoutProblems,
  leaveWithoutLabel,
  problemWords,
  takeOutLabel,
  type LayoutProblem,
  type SceneRef,
} from "./layout-overlay-format.js";

type Settle = LayoutsData["settle"];
type Answer = { state: OverlayLayoutsState; problem: string | null };

/** Runs one X-20 change at a time, and says what happened from the Core's answer. */
export function useLayoutFix(settle?: Settle): {
  busy: string | null;
  run: (key: string, ask: () => Promise<Answer>, done: (state: OverlayLayoutsState) => string) => Promise<boolean>;
} {
  const toaster = useToaster();
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (key: string, ask: () => Promise<Answer>, done: (state: OverlayLayoutsState) => string): Promise<boolean> => {
    setBusy(key);
    try {
      const answer = settle ? await settle(ask()) : await ask();
      if (answer.problem) {
        toaster.show({ kind: "problem", title: "OBS did not make the change", text: answer.problem });
        return false;
      }
      toaster.show({ kind: "done", title: done(answer.state) });
      return true;
    } catch (err) {
      toaster.show({ kind: "problem", title: "OBS did not make the change", text: errorWords(err) });
      return false;
    } finally {
      setBusy(null);
    }
  };
  return { busy, run };
}

interface ViewProps {
  problem: LayoutProblem;
  state: OverlayLayoutsState;
  settle?: Settle;
  disabled?: boolean;
  /** Called once a button's change was made: a dialog closes. */
  onDone?: () => void;
}

/** One X-20 variant, drawn where it is shown. */
export function LayoutProblemView(props: ViewProps): ReactElement {
  switch (props.problem.kind) {
    case "taken-out":
      return (
        <div className="card x20-card" data-testid="x20-taken-out">
          <TakenOut {...props} problem={props.problem} headingId={undefined} />
        </div>
      );
    case "not-answering":
      return <NotAnswering {...props} problem={props.problem} />;
    case "no-overlay":
      return <NoOverlay {...props} problem={props.problem} />;
    case "two-layouts":
      return <TwoLayouts {...props} problem={props.problem} />;
  }
}

/**
 * One X-20 variant in a dialog: X-19's "Put it back" and S-23's Fix open it. Esc or Close shuts it.
 * Hold the problem itself while it is open, not a key into the list: once a button has worked the
 * problem leaves the list, and the dialog closes itself. If it leaves the list some other way (put
 * right in OBS, or OBS closed), the dialog says so instead of offering buttons for what is no longer
 * there (lesson 116).
 */
export function LayoutProblemDialog({ onClose, ...props }: Omit<ViewProps, "onDone"> & { onClose: () => void }): ReactElement {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const done = (): void => dialog.current?.close("done");
  const { problem, state, settle } = props;
  // A button has been pressed here: the problem leaving the list is its doing, and the dialog closes itself.
  const [working, setWorking] = useState(false);
  const settleHere: Settle = async (asked) => {
    setWorking(true);
    try {
      const answer = await (settle ? settle(asked) : asked);
      // Refused: the problem is still there, so it is judged from the list again.
      if ("problem" in answer && typeof answer.problem === "string" && answer.problem !== "") setWorking(false);
      return answer;
    } catch (err) {
      setWorking(false);
      throw err;
    }
  };
  const there = working || layoutProblems(state).some((p) => p.key === problem.key);
  const inner = { ...props, settle: settleHere };
  return (
    <Dialog ref={dialog} question labelledBy={`x20-${id}`} onClose={onClose} className="dialog x20-dialog">
      {!there ? (
        <div className="col x20-in-dialog" data-testid="x20-gone">
          <h2 id={`x20-${id}`}>{problemWords(state, problem).title}</h2>
          <p>{goneWords(state)}</p>
          <div className="row end">
            <button type="button" className="btn primary" onClick={() => dialog.current?.close("")}>
              Close
            </button>
          </div>
        </div>
      ) : problem.kind === "taken-out" ? (
        <div data-testid="x20-taken-out">
          <TakenOut {...inner} problem={problem} headingId={`x20-${id}`} onDone={done} />
        </div>
      ) : (
        <div className="col x20-in-dialog">
          <h2 id={`x20-${id}`} className="sr-only">
            {problemWords(props.state, problem).title}
          </h2>
          <LayoutProblemView {...inner} onDone={done} />
          <div className="row end">
            <button type="button" className="btn ghost" onClick={() => dialog.current?.close("")}>
              Close
            </button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

function Works({ names }: { names: readonly string[] }): ReactElement | null {
  if (names.length === 0) return null;
  return (
    <div className="works">
      <b>Still working:</b>
      {names.map((n) => (
        <Chip key={n} tone="good" icon="check">
          <>{n}</>
        </Chip>
      ))}
    </div>
  );
}

function TakenOut({
  problem,
  state,
  settle,
  disabled,
  onDone,
  headingId,
}: ViewProps & { problem: Extract<LayoutProblem, { kind: "taken-out" }>; headingId: string | undefined }): ReactElement {
  const bridge = useBridge();
  const { busy, run } = useLayoutFix(settle);
  const words = problemWords(state, problem);
  const scene = problem.scene;
  const fix = (fix: "put-back" | "leave-out", done: string): void =>
    void run(
      fix,
      () => bridge.request("overlayLayouts.fix", { layout: problem.layout.id, scene, fix }),
      () => done,
    ).then((ok) => ok && onDone?.());
  return (
    <div className="col x20-body">
      <div className="row top">
        <Icon name="obs" size="lg" className="conn-warn" />
        <h2 className="grow" id={headingId}>
          {words.title}
        </h2>
      </div>
      <p>{words.text}</p>
      <Works names={words.works} />
      {words.note && <span className="small dim">{words.note}</span>}
      <div className="row end">
        <Button
          label={leaveWithoutLabel(scene.name)}
          asWritten
          variant="ghost"
          busy={busy === "leave-out"}
          disabled={disabled || busy !== null}
          data-testid="x20-leave-out"
          onClick={() => fix("leave-out", fixDoneWords.leaveOut(scene.name))}
        />
        <Button
          label="Put it back"
          icon="wand"
          variant="primary"
          busy={busy === "put-back"}
          disabled={disabled || busy !== null}
          data-testid="x20-put-back"
          onClick={() => fix("put-back", fixDoneWords.putBack(problem.layout.name, scene.name))}
        />
      </div>
    </div>
  );
}

function NotAnswering({ problem, state, settle, disabled, onDone }: ViewProps & { problem: Extract<LayoutProblem, { kind: "not-answering" }> }): ReactElement {
  const bridge = useBridge();
  const { busy, run } = useLayoutFix(settle);
  const [open, setOpen] = useState(false);
  const id = useId();
  const words = problemWords(state, problem, useChatWorks());
  const layout = problem.layout;
  return (
    <section className="card x20-err" aria-labelledby={`na-${id}`} data-testid="x20-not-answering">
      <Icon name="layers" size="lg" className="conn-warn" />
      <div className="x20-err-body">
        <h2 id={`na-${id}`}>{words.title}</h2>
        <p>{words.text}</p>
        <Works names={words.works} />
        <div className="row wrap">
          <Button
            label="Reload it in OBS"
            icon="refresh"
            variant="primary"
            busy={busy === "reload"}
            disabled={disabled || busy !== null}
            data-testid="x20-reload"
            onClick={() =>
              void run(
                "reload",
                () => bridge.request("overlayLayouts.fix", { layout: layout.id, scene: null, fix: "reload" }),
                (now) => fixDoneWords.reloaded(layout.name, now.layouts.find((l) => l.id === layout.id)?.obs?.answering === true),
              ).then((ok) => ok && onDone?.())
            }
          />
          <span className="spacer" />
          <Button label="Details" size="sm" variant="ghost" aria-expanded={open} aria-controls={`nad-${id}`} onClick={() => setOpen((o) => !o)} />
        </div>
        <div className="details mono x20-details" id={`nad-${id}`} hidden={!open}>
          {words.details}
        </div>
      </div>
    </section>
  );
}

/** X-20 "Give it a layout": the layouts, the default first marked, for one scene. Escape closes it. */
export function GiveLayoutMenu({
  scene,
  state,
  settle,
  disabled,
  variant = "default",
  size = "sm",
  onDone,
}: {
  scene: SceneRef;
  state: OverlayLayoutsState;
  settle?: Settle;
  disabled?: boolean;
  variant?: "default" | "primary";
  size?: "sm" | "md";
  onDone?: () => void;
}): ReactElement {
  const bridge = useBridge();
  const { busy, run } = useLayoutFix(settle);
  const give = (layout: { id: string; name: string }): void =>
    void run(
      `give|${layout.id}`,
      () => bridge.request("overlayLayouts.setSceneLayout", { scene, layout: layout.id }),
      () => fixDoneWords.given(scene.name, layout.name),
    ).then((ok) => ok && onDone?.());
  return (
    <MenuButton
      label="Give it a layout"
      heading={`Show on ${scene.name}`}
      trigger={
        <button
          type="button"
          className={["btn", variant === "primary" ? "primary" : "", size === "sm" ? "sm" : ""].filter(Boolean).join(" ")}
          disabled={disabled || busy !== null}
          data-testid="x20-give-layout"
        >
          {busy !== null && <span className="spin" aria-hidden="true" />}
          <span>Give it a layout</span>
          <Icon name="down" size="sm" />
        </button>
      }
      items={() =>
        state.layouts.map((l) => ({
          label: l.name,
          hint: l.id === state.defaultLayout ? "default" : undefined,
          onSelect: () => give(l),
        }))
      }
    />
  );
}

function WarnBanner({ title, text, children, testId }: { title: string; text: string; children: ReactNode; testId: string }): ReactElement {
  return (
    <div className="banner warn x20-banner" role="status" data-testid={testId}>
      <Icon name="layers" />
      <div className="grow">
        <b>{title}</b>
        <span>{text}</span>
      </div>
      <div className="actions">{children}</div>
    </div>
  );
}

function NoOverlay({ problem, state, settle, disabled, onDone }: ViewProps & { problem: Extract<LayoutProblem, { kind: "no-overlay" }> }): ReactElement {
  const bridge = useBridge();
  const { busy, run } = useLayoutFix(settle);
  const words = problemWords(state, problem);
  const scene = problem.scene;
  return (
    <WarnBanner title={words.title} text={words.text} testId="x20-no-overlay">
      <GiveLayoutMenu scene={scene} state={state} settle={settle} disabled={disabled || busy !== null} onDone={onDone} />
      <Button
        label="Leave it without"
        size="sm"
        variant="ghost"
        busy={busy === "without"}
        disabled={disabled || busy !== null}
        data-testid="x20-leave-without"
        onClick={() =>
          void run(
            "without",
            () => bridge.request("overlayLayouts.setSceneLayout", { scene, layout: null }),
            () => fixDoneWords.leftWithout(scene.name),
          ).then((ok) => ok && onDone?.())
        }
      />
    </WarnBanner>
  );
}

function TwoLayouts({ problem, state, settle, disabled, onDone }: ViewProps & { problem: Extract<LayoutProblem, { kind: "two-layouts" }> }): ReactElement {
  const bridge = useBridge();
  const { busy, run } = useLayoutFix(settle);
  const words = problemWords(state, problem);
  const scene = problem.scene;
  const fix = (fix: "take-out" | "keep-both", done: string): void =>
    void run(
      fix,
      () => bridge.request("overlayLayouts.fix", { layout: problem.extra.id, scene, fix }),
      () => done,
    ).then((ok) => ok && onDone?.());
  return (
    <WarnBanner title={words.title} text={words.text} testId="x20-two-layouts">
      <Button
        label={takeOutLabel(problem.extra)}
        asWritten
        size="sm"
        busy={busy === "take-out"}
        disabled={disabled || busy !== null}
        data-testid="x20-take-out"
        onClick={() => fix("take-out", fixDoneWords.takenOut(problem.extra.name, scene.name))}
      />
      <Button
        label="Keep both"
        size="sm"
        variant="ghost"
        busy={busy === "keep-both"}
        disabled={disabled || busy !== null}
        data-testid="x20-keep-both"
        onClick={() => fix("keep-both", fixDoneWords.keptBoth(scene.name))}
      />
    </WarnBanner>
  );
}
