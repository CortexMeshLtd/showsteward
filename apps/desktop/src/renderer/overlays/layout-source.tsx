/**
 * A layout's own source and address in OBS (decision record 61), on Overlay layouts (S-O02):
 *
 *   InObsLine     S-O02: under a layout's scenes, its source, where it is, the one thing to put
 *                 right, its address with Copy, and Address and source…
 *   SourceDialog  S-O27: its source, its address, each scene the source is in, and what puts each
 *                 right (`overlayLayouts.fix`)
 *   SwapDialog    S-O22: the one-time swap of the old shared source for a source for each layout
 *   SwapLine      S-O22 "After Not now": the line at the top of Overlay layouts until it is done
 *
 * The words are in layout-obs-format.ts. Each press says what OBS did from the answer, never from
 * what was asked: a fix that OBS refused says so.
 */
import { useCallback, useEffect, useId, useRef, useState, type ReactElement } from "react";
import { withoutPageKey, type AppStatus, type OverlayLayoutsState, type OverlaySwapResult } from "@showsteward/protocol";
import { autofocus, Banner, Button, Chip, Dialog, Icon, SettingRow, useToaster } from "@showsteward/ui";
import { copyText } from "../app-pages/app-pages-data.js";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import {
  ADDRESS_HELP,
  byHandWords,
  fixedWords,
  inObsLine,
  mutedWords,
  noSourceWords,
  sourceProblems,
  sourceSceneRows,
  sourceScenesHelp,
  swapAsk,
  swapDoneRows,
  swapIntro,
  swapLine,
  swapRows,
  type FixPress,
} from "./layout-obs-format.js";
import { layoutInfo, ownScenes, possessive, sceneKey, type GroupLayoutsState } from "./layouts-format.js";
import type { LayoutsData } from "./overlay-frame.js";

type Settle = LayoutsData["settle"];

/** Presses one fix in OBS and says what came of it. */
function useFix(settle: Settle): (layout: string, press: FixPress) => Promise<void> {
  const bridge = useBridge();
  const toaster = useToaster();
  return useCallback(
    async (layout, press) => {
      try {
        const { problem } = await settle(bridge.request("overlayLayouts.fix", { layout, scene: press.scene, fix: press.fix }));
        if (problem) toaster.show({ kind: "warning", title: "That wasn't done in OBS", text: problem });
        else toaster.show({ kind: "done", title: fixedWords(press) });
      } catch (err) {
        toaster.show({ kind: "problem", title: "That wasn't done in OBS", text: failureText(err, "change") });
      }
    },
    [bridge, settle, toaster],
  );
}

/** Copies a layout's address; on failure the streamer is told to copy it by hand, and `select` picks it out. */
function useCopyAddress(): (address: string, name: string, select?: () => void) => Promise<void> {
  const toaster = useToaster();
  return useCallback(
    async (address, name, select) => {
      if (await copyText(address)) toaster.show({ kind: "done", title: `${possessive(name)} address copied` });
      else {
        toaster.show({ kind: "problem", title: "Not copied", text: "Select the address and copy it with Ctrl+C." });
        select?.();
      }
    },
    [toaster],
  );
}

// ---------------------------------------------------------------- S-O02's In OBS line

export function InObsLine({
  state,
  layout,
  offline,
  settle,
  onOpen,
}: {
  state: OverlayLayoutsState;
  layout: string;
  offline: boolean;
  settle: Settle;
  /** Address and source… (S-O27). */
  onOpen: () => void;
}): ReactElement | null {
  const fix = useFix(settle);
  const copy = useCopyAddress();
  const [busy, setBusy] = useState(false);
  const info = layoutInfo(state, layout);
  if (!info) return null;
  const line = inObsLine(state, layout);
  const press = line.press;
  return (
    <div className="ol-in-obs" role="group" aria-label={`${info.name} in OBS`} data-testid="ol-in-obs">
      <span className="ol-field-label">In OBS</span>
      {line.source && (
        <span className="ol-srcname" data-testid="ol-in-obs-source">
          {line.source}
        </span>
      )}
      {line.note && (
        <span className="muted" data-testid="ol-in-obs-note">
          {line.note}
        </span>
      )}
      {line.status && (
        <span data-testid="ol-in-obs-status">
          <Chip tone={line.status.tone ?? undefined} icon={line.status.tone === "good" ? "check" : line.status.tone === "warn" ? "alert" : undefined}>
            <>{line.status.text}</>
          </Chip>
        </span>
      )}
      {press && (
        <Button
          size="sm"
          label={press.label}
          asWritten
          busy={busy}
          disabled={offline}
          data-testid="ol-in-obs-fix"
          onClick={() => {
            setBusy(true);
            void fix(layout, press).finally(() => setBusy(false));
          }}
        />
      )}
      <span className="spacer" />
      {info.address ? (
        <span className="ol-addr" title="This layout's own address" data-testid="ol-in-obs-address">
          <span dir="ltr">{withoutPageKey(info.address)}</span>
        </span>
      ) : (
        <span className="muted" data-testid="ol-in-obs-address">
          No address while the overlay server isn't running
        </span>
      )}
      <Button
        size="sm"
        icon="copy"
        label="Copy"
        disabled={!info.address}
        data-testid="ol-in-obs-copy"
        onClick={() => info.address && void copy(info.address, info.name)}
      />
      <Button size="sm" variant="ghost" label="Address and source…" data-testid="ol-in-obs-open" onClick={onOpen} />
    </div>
  );
}

// ---------------------------------------------------------------- S-O27 a layout's address and source

export function SourceDialog({
  state,
  layout,
  settle,
  canvas,
  onClose,
  onScenes,
  onSwap,
  fallbackFocus,
}: {
  state: GroupLayoutsState;
  layout: string;
  settle: Settle;
  /** The overlay's canvas, for adding the source by hand when OBS has not said its size. */
  canvas: { width: number; height: number };
  onClose: () => void;
  /** "Choose scenes…": opens S-O20 for this layout in place of this dialog. */
  onScenes: () => void;
  /** "Give each layout its own source…": opens S-O22 in place of this dialog. */
  onSwap: () => void;
  fallbackFocus: () => HTMLElement | null;
}): ReactElement | null {
  const bridge = useBridge();
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const addressBox = useRef<HTMLInputElement>(null);
  const fix = useFix(settle);
  const copy = useCopyAddress();
  const [busy, setBusy] = useState<string | null>(null);
  const [byHand, setByHand] = useState(false);
  const [server, setServer] = useState<AppStatus["overlay"]>(null);
  useEffect(() => {
    let live = true;
    bridge.request("app.getStatus", {}).then(
      (status) => live && setServer(status.overlay),
      // The address below says enough without it.
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [bridge]);
  const info = layoutInfo(state, layout);
  if (!info) return null;
  const obs = info.obs;
  const name = info.name;
  const rows = sourceSceneRows(state, layout, Date.now());
  const help = sourceScenesHelp(state, layout);
  const notAnswering = sourceProblems(state, layout).find((p) => p.press.fix === "reload");
  const press = (key: string, what: FixPress): void => {
    setBusy(key);
    void fix(layout, what).finally(() => setBusy(null));
  };
  const size = obs?.size && obs.size.width > 0 && obs.size.height > 0 ? obs.size : canvas;

  return (
    <Dialog ref={dialog} className="dialog wide" labelledBy={`${ids}-title`} onClose={onClose} fallbackFocus={fallbackFocus}>
      <h2 id={`${ids}-title`} data-testid="ol-source-title">
        "{name}" in OBS
      </h2>
      {!state.perLayout ? (
        <Banner
          tone="info"
          icon="obs"
          title={`Through the one "ShowSteward Overlay" source, for now`}
          text="Until each layout has its own source, the old one shows this layout in its scenes. This layout's address works already, if you'd rather add it by hand."
          actions={<Button size="sm" label="Give each layout its own source…" onClick={onSwap} />}
        />
      ) : !state.obsOpen ? (
        <Banner tone="warn" icon="obs" title="OBS isn't open" text="These are the scenes ShowSteward last saw. Its source is checked when OBS next connects." />
      ) : !obs ? (
        <p className="small muted" role="status">
          Checking OBS…
        </p>
      ) : (
        obs.source === null &&
        obs.takenOut.length === 0 && (
          <div data-testid="ol-source-none">
            <Banner
              tone="info"
              icon="obs"
              title="Not on any scene yet"
              text={noSourceWords(state, name)}
              asWritten
              actions={<Button size="sm" label="Choose scenes…" onClick={onScenes} />}
            />
          </div>
        )
      )}
      {obs?.source && (
        <div className="field">
          <span className="ol-field-label">Source in OBS</span>
          <div className="row wrap" data-testid="ol-source-source">
            <span className="ol-srcname">{obs.source}</span>
            {obs.size && <Chip>{`Browser source · ${obs.size.width} × ${obs.size.height}`}</Chip>}
            {notAnswering ? (
              <>
                <Chip tone="warn" icon="alert">
                  Not answering
                </Chip>
                <Button size="sm" label="Reload it" busy={busy === "reload"} onClick={() => press("reload", notAnswering.press)} />
              </>
            ) : (
              obs.scenes.length > 0 && (
                <Chip tone="good" icon="check">
                  Answering
                </Chip>
              )
            )}
          </div>
        </div>
      )}
      {server?.moved && (
        <Banner
          tone="warn"
          title={`Port ${server.requestedPort} was taken, so the server moved to ${server.port}`}
          text="ShowSteward points its own sources in OBS at the new address by itself when OBS is connected. Point any browser source you made yourself at it too."
        />
      )}
      <div className="field">
        <label htmlFor={`${ids}-address`}>Overlay address</label>
        {info.address === null ? (
          <Banner tone="bad" title="The overlay server is not running" text="Overlays cannot show until it is. Diagnostics says why." />
        ) : (
          <div className="row">
            <input
              ref={addressBox}
              id={`${ids}-address`}
              className="input mono grow"
              readOnly
              tabIndex={-1}
              value={info.address}
              aria-label={`Overlay address for ${name}`}
              data-testid="ol-source-address"
              onFocus={(e) => e.currentTarget.select()}
            />
            <Button
              ref={autofocus}
              label="Copy"
              icon="copy"
              data-testid="ol-source-copy"
              onClick={() => info.address && void copy(info.address, name, () => addressBox.current?.select())}
            />
          </div>
        )}
        <span className="help">{ADDRESS_HELP}</span>
      </div>
      {state.perLayout && !state.obsOpen && ownScenes(state, layout).length > 0 && (
        <div className="field">
          <span className="ol-field-label">Scenes</span>
          <div className="panel">
            <div className="list">
              {ownScenes(state, layout).map((s) => (
                <div key={sceneKey(s)} className="item">
                  <Icon name="tv" />
                  <div className="grow">
                    <div className="t">{s.name}</div>
                  </div>
                  <Chip>OBS isn't open</Chip>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
      {rows.length > 0 && (
        <div className="field">
          <span className="ol-field-label">Scenes</span>
          <div className="panel">
            <div className="list" data-testid="ol-source-scenes">
              {rows.map((row) => (
                <div key={row.key} className="item" data-testid="ol-source-scene">
                  <Icon name="tv" />
                  <div className="grow">
                    <div className="t">{row.name}</div>
                    <div className="s">{row.words}</div>
                  </div>
                  {row.chip && (
                    <Chip tone={row.chip.tone ?? undefined} icon={row.chip.tone === "good" ? "check" : row.chip.tone === "warn" ? "alert" : undefined}>
                      {row.chip.text}
                    </Chip>
                  )}
                  {row.presses.map((p) => (
                    <Button
                      key={p.fix}
                      size="sm"
                      variant={p.ghost ? "ghost" : undefined}
                      label={p.label}
                      asWritten
                      aria-label={`${p.label}: ${row.name}`}
                      busy={busy === `${row.key}/${p.fix}`}
                      onClick={() => press(`${row.key}/${p.fix}`, p)}
                    />
                  ))}
                </div>
              ))}
            </div>
          </div>
          {help && <span className="help">{help}</span>}
        </div>
      )}
      {state.perLayout && state.obsOpen && obs?.source && obs.muted && (
        <SettingRow
          data-testid="ol-source-muted"
          className="ol-muted"
          title="Muted in the OBS mixer"
          text={<>{mutedWords(state, layout)}</>}
          control={
            <Button size="sm" label="Unmute it" busy={busy === "unmute"} onClick={() => press("unmute", { fix: "unmute", scene: null, label: "Unmute it" })} />
          }
        />
      )}
      {obs?.source && info.address !== null && (
        <>
          <div>
            <Button
              size="sm"
              variant="ghost"
              icon={byHand ? "up" : "down"}
              label="Put it in a scene by hand"
              aria-expanded={byHand}
              aria-controls={`${ids}-hand`}
              onClick={() => setByHand(!byHand)}
            />
          </div>
          {byHand && (
            <div id={`${ids}-hand`}>
              <Banner tone="info" title="In OBS" text={byHandWords(obs.source, size)} asWritten />
            </div>
          )}
        </>
      )}
      <div className="row end">
        <Button label="Close" onClick={() => dialog.current?.close("close")} />
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- S-O22 the one-time swap

export function SwapDialog({
  state,
  settle,
  onClose,
  fallbackFocus,
}: {
  state: OverlayLayoutsState;
  settle: Settle;
  onClose: () => void;
  fallbackFocus: () => HTMLElement | null;
}): ReactElement | null {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<OverlaySwapResult | null>(null);
  /** A swap was asked for here: what it did is said here, so the state losing `swap` doesn't close this. */
  const [asked, setAsked] = useState(false);
  const swap = state.swap;
  // Kept while this swaps: the answer says nothing is left before the dialog has closed.
  const [shown, setShown] = useState(swap);
  if (swap && swap !== shown) setShown(swap);
  // Swapped from another window meanwhile.
  const finished = swap === null && done === null && !asked;
  useEffect(() => {
    if (finished) dialog.current?.close("swapped");
  }, [finished]);
  if (!shown && !done) return null;

  const run = async (): Promise<void> => {
    if (busy) return;
    setAsked(true);
    setBusy(true);
    setProblem(null);
    try {
      const result = await settle(bridge.request("overlayLayouts.swapSources", {}));
      if (result.waiting) {
        toaster.show({ kind: "done", title: "The sources are swapped when OBS opens", text: "Until then the old one keeps working." });
        dialog.current?.close("waiting");
      } else if (result.problem && result.layouts.length === 0) {
        // Nothing was swapped: closing now is a "Not now".
        setAsked(false);
        setProblem(result.problem);
      } else setDone(result);
    } catch (err) {
      setAsked(false);
      setProblem(failureText(err, "change"));
    } finally {
      setBusy(false);
    }
  };

  /** Closed without swapping, with "Not now" or Escape: the old source keeps working, and a line offers the swap again. */
  const closed = (): void => {
    onClose();
    if (asked || swap === null || swap.seen || swap.waiting) return;
    void settle(bridge.request("overlayLayouts.laterSwap", {})).then(
      () => toaster.show({ kind: "info", title: "The old source keeps working", text: "A line at the top of Overlay layouts offers this again." }),
      (err: unknown) => toaster.show({ kind: "problem", title: "That was not saved", text: failureText(err, "save") }),
    );
  };

  if (done) {
    const rows = swapDoneRows(done);
    return (
      <Dialog ref={dialog} className="dialog wide" labelledBy={`${ids}-title`} onClose={closed} fallbackFocus={fallbackFocus}>
        <div className="row">
          <Icon name="check" size="lg" className="ol-good" />
          <h2 className="grow" id={`${ids}-title`} data-testid="ol-swap-done">
            Each layout has its own source
          </h2>
        </div>
        <div className="panel">
          <div className="list">
            {rows.map((row) => (
              <div key={row.key} className="item">
                <Icon name={row.done ? "layers" : "trash"} size="sm" />
                <div className="grow">
                  <div className="t">{row.title}</div>
                  <div className="s">{row.words}</div>
                </div>
                {row.done && (
                  <Chip tone="good" icon="check">
                    In place
                  </Chip>
                )}
              </div>
            ))}
            {done.failed.map((f) => (
              <div key={`failed:${f.name}`} className="item" data-testid="ol-swap-failed">
                <Icon name="alert" size="sm" className="ol-warn" />
                <div className="grow">
                  <div className="t">{f.name}</div>
                  <div className="s">{f.problem}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
        {done.problem && <Banner tone="warn" title="Not all of it was done" text={done.problem} asWritten />}
        <p className="small">Each layout's line in Overlay layouts says where its source is, with its address.</p>
        <div className="row end">
          {done.failed.length > 0 && (
            <Button
              label="Try again"
              busy={busy}
              onClick={() => {
                setDone(null);
                void run();
              }}
            />
          )}
          <Button ref={autofocus} label="Close" variant="primary" onClick={() => dialog.current?.close("done")} />
        </div>
      </Dialog>
    );
  }

  const table = swapRows(state, shown!.rows);
  const waiting = shown!.waiting && !state.obsOpen;
  return (
    <Dialog ref={dialog} className="dialog wide ol-swap" labelledBy={`${ids}-title`} describedBy={`${ids}-body`} onClose={closed} fallbackFocus={fallbackFocus}>
      <h2 id={`${ids}-title`}>Give each layout its own source in OBS</h2>
      <p id={`${ids}-body`}>{swapIntro(shown!)}</p>
      <div className="panel ol-views-panel">
        <table className="table ol-swap-table" data-testid="ol-swap-table">
          <thead>
            <tr>
              <th scope="col">Scene</th>
              <th scope="col">Has now</th>
              <th scope="col">Will show</th>
              <th scope="col">What changes in OBS</th>
            </tr>
          </thead>
          <tbody>
            {table.map((row) => (
              <tr key={row.key}>
                <td>
                  <b>{row.scene}</b>
                </td>
                <td className="small muted">{row.has}</td>
                {row.layout === null ? (
                  <td className="small muted">No overlay</td>
                ) : (
                  <td>
                    <b>{row.layout}</b>
                    {row.isDefault && (
                      <>
                        {" "}
                        <span className="badge">default</span>
                      </>
                    )}
                    {row.note && <span className="small muted">{row.note}</span>}
                  </td>
                )}
                <td className={row.same ? "small muted" : "small"}>{row.change}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {waiting ? (
        <Banner tone="info" icon="obs" title="Waiting for OBS" text="The sources are swapped when OBS opens. Until then the old one keeps working." />
      ) : (
        <Banner tone="info" icon="obs" title="Swap them in OBS?" text={swapAsk(shown!)} asWritten />
      )}
      {problem && <Banner tone="bad" title="Not swapped" text={problem} asWritten />}
      <div className="row end">
        {waiting ? (
          <Button ref={autofocus} label="Close" onClick={() => dialog.current?.close("close")} />
        ) : (
          <>
            <Button label="Not now" variant="ghost" onClick={() => dialog.current?.close("later")} />
            <Button
              ref={autofocus}
              label={state.obsOpen ? "Swap them in OBS" : "Swap when OBS opens"}
              variant="primary"
              busy={busy}
              data-testid="ol-swap-go"
              onClick={() => void run()}
            />
          </>
        )}
      </div>
    </Dialog>
  );
}

/** S-O22 "After Not now": the line at the top of Overlay layouts, while the swap is not done, waits for OBS, or failed somewhere. */
export function SwapLine({
  state,
  offline,
  settle,
  onAsk,
}: {
  state: OverlayLayoutsState;
  offline: boolean;
  settle: Settle;
  /** Opens S-O22. */
  onAsk: () => void;
}): ReactElement | null {
  const bridge = useBridge();
  const toaster = useToaster();
  const [busy, setBusy] = useState(false);
  const line = swapLine(state);
  if (!line) return null;

  const hide = (): void => {
    void settle(bridge.request("overlayLayouts.hideSwapLine", {})).then(
      () => toaster.show({ kind: "info", title: "Hidden. Layout options still has it." }),
      (err: unknown) => toaster.show({ kind: "problem", title: "That was not saved", text: failureText(err, "save") }),
    );
  };
  const retry = async (): Promise<void> => {
    setBusy(true);
    try {
      const result = await settle(bridge.request("overlayLayouts.swapSources", {}));
      if (result.waiting) toaster.show({ kind: "done", title: "The sources are swapped when OBS opens" });
      else if (result.failed.length > 0 || result.problem)
        toaster.show({ kind: "warning", title: "Not every scene was swapped", text: result.failed[0]?.problem ?? result.problem ?? undefined });
      else toaster.show({ kind: "done", title: "Each layout has its own source" });
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not swapped", text: failureText(err, "change") });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ol-swap-line" data-testid="ol-swap-line" data-kind={line.kind}>
      <Icon name={line.kind === "failed" ? "alert" : "info"} size="sm" className={line.kind === "failed" ? "ol-warn" : undefined} />
      <span className="grow">{line.text}</span>
      {line.kind === "later" && (
        <>
          <Button size="sm" variant="primary" label="Give each layout its own source…" data-testid="ol-swap-line-ask" onClick={onAsk} />
          <Button size="sm" variant="ghost" label="Hide this" data-testid="ol-swap-line-hide" disabled={offline} onClick={hide} />
        </>
      )}
      {line.kind === "waiting" && <Button size="sm" label="See what changes" data-testid="ol-swap-line-ask" onClick={onAsk} />}
      {line.kind === "failed" && (
        <Button size="sm" label="Try again" busy={busy} disabled={offline} data-testid="ol-swap-line-retry" onClick={() => void retry()} />
      )}
    </div>
  );
}
