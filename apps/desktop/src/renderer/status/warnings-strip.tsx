/**
 * Stream warnings (mock-up D-18): one strip under the top bar, one banner for each warning the
 * Core has about OBS, each saying what is wrong and what to do, with one button: Unmute, Details,
 * Dismiss, or Put it back for the music source. While warnings show, the top bar's pill counts them instead of showing the health.
 *
 * The banners update with the figures, so they are not a live region themselves: a separate
 * hidden line says when a new warning appears, once.
 *
 * Decision record 61 adds `No overlay in "BRB", the scene on air`, with Put it back, or Give it a layout
 * when the scene has none: X-20's dialog and menu (dashboard/overlay-scene-ui.tsx). The banner goes when
 * the layouts' state says the overlay is back.
 *
 * D-45 (decision record 58) adds the Core's own two, with their buttons (warnings/warning-actions.tsx), and
 * "We can hear you again" for 5 seconds once the microphone is heard again.
 *
 * S-48's ads lines include one after the ads when OBS is still on their scene (WARN4-3), with "Go back now".
 *
 * Last comes D-18's "An ad starts in 1 minute", before a scheduled ad (as long before as S-48 says),
 * with "Snooze 5 min" while a snooze is left (Dismiss otherwise); and S-48's lines while ads play. They
 * are news, not problems, so the top bar's pill does not count them.
 *
 * UX-040 (decision 62, mock-up audit/mockups/dashboard-warnings.html): each line is one dense 36 px row, the
 * most serious (red) first; after two rows the rest fold into "Show 2 more: <their titles>", which opens them in
 * place, each with its own buttons. The Windows message, the voice and the deck's button are not affected.
 */
import { useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import type { StreamStats, WarningsState } from "@showsteward/protocol";
import { Button, Icon, useToaster, type IconName } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { errorWords } from "../connections/twitch-shared.js";
import { useNow } from "../connections/use-now.js";
import { AD_SNOOZE_MINUTES, adWarning } from "../dashboard/stream-stats-format.js";
import { OnAirFix, useOnAirDialog } from "../dashboard/overlay-scene-ui.js";
import type { LayoutsData } from "../overlays/overlay-frame.js";
import { adsPlayingLook } from "../warnings/warnings-format.js";
import { OwnWarningActions, useWarningPresses } from "../warnings/warning-actions.js";
import { foldRows, moreWords, newWarningsSpoken, type StripTone, type WarningCode, type WarningLook } from "./stream-warnings.js";

export interface WarningsStripProps {
  warnings: readonly WarningLook[];
  onUnmute: (warning: WarningLook) => Promise<void>;
  onDetails: () => void;
  /** "Put it back": X-05's dialog for the music source, for the whole source or the scenes the warning names. */
  onPutBack: (warning: WarningLook) => void;
  /** Decision record 3's question for a new scene: add the music to it, or "Not in this scene". */
  onMusicScene: (scene: string, add: boolean) => Promise<void>;
  onDismiss: (code: WarningCode) => void;
  /** For the ad warning: Twitch's ad schedule, and whether the stream is live. */
  stats?: StreamStats | null;
  live?: boolean;
  /** D-45 and S-48: "We can hear you again", the ad lines, and how long before an ad to say so. */
  warningsState?: WarningsState | null;
  /** The overlay layouts (decision record 61), for the no-overlay warning's buttons. */
  overlayLayouts?: LayoutsData | null;
}

export function WarningsStrip({
  warnings,
  onUnmute,
  onDetails,
  onPutBack,
  onMusicScene,
  onDismiss,
  stats = null,
  live = false,
  warningsState = null,
  overlayLayouts = null,
}: WarningsStripProps): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const presses = useWarningPresses();
  const onAirDialog = useOnAirDialog(overlayLayouts);
  const [spoken, setSpoken] = useState("");
  const [busy, setBusy] = useState<WarningCode | "ad" | null>(null);
  // UX-040: whether "Show 2 more" has opened the folded rows in place.
  const [open, setOpen] = useState(false);
  const foldId = useId();
  const seen = useRef<WarningCode[]>([]);
  const strip = useRef<HTMLElement>(null);
  const codes = warnings.map((w) => w.code).join(" ");
  // The ad warning: ticks while an ad is scheduled; a dismissed one comes back for the next ad.
  const adsPlaying = warningsState?.ads.playing ?? null;
  const now = useNow((live && stats?.ads?.nextAdAt != null) || adsPlaying ? 1_000 : null);
  const [adDismissed, setAdDismissed] = useState<number | null>(null);
  const adFound = adWarning(stats, live, now, warningsState?.settings.ads.tellBefore);
  const playing = adsPlayingLook(adsPlaying, now);
  const adProblem = warningsState?.ads.problem ?? null;
  const adStuck = warningsState?.ads.stuck ?? null;
  const cleared = warningsState?.cleared ?? null;
  const ad = adFound && adFound.key !== adDismissed ? adFound : null;
  const adKey = ad?.key ?? null;

  useEffect(() => {
    const words = newWarningsSpoken(seen.current, warnings);
    seen.current = warnings.map((w) => w.code);
    if (words) setSpoken(words);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the set of warnings changes, not when their figures do
  }, [codes]);
  useEffect(() => {
    if (adKey !== null && ad) setSpoken(`Stream warning: ${ad.title.charAt(0).toLowerCase()}${ad.title.slice(1)}.`);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each ad, not as its seconds count down
  }, [adKey]);
  useEffect(() => {
    if (cleared) setSpoken(cleared.title);
  }, [cleared]);

  const snoozeAd = async (): Promise<void> => {
    setBusy("ad");
    try {
      await bridge.request("ads.snooze", {});
      toaster.show({ kind: "done", title: `Next ad snoozed by ${AD_SNOOZE_MINUTES} minutes` });
    } catch (err) {
      toaster.show({ kind: "problem", title: "The next ad was not snoozed", text: errorWords(err) });
    } finally {
      setBusy(null);
    }
  };

  /** Decision 81: the mixer stopped, and the streamer's own sources in OBS are used meanwhile. */
  const startMixer = async (code: WarningCode): Promise<void> => {
    setBusy(code);
    try {
      const { ok, message } = await bridge.request("mixer.restart", {});
      if (!ok) toaster.show({ kind: "problem", title: "The mixer didn't start", ...(message ? { text: message } : {}) });
    } catch (err) {
      toaster.show({ kind: "problem", title: "The mixer didn't start", text: errorWords(err) });
    } finally {
      setBusy(null);
    }
  };

  /** After Dismiss the banner goes: the keyboard moves to the next warning's button, or to the page. */
  function dismiss(code: WarningCode): void {
    // Only the rows on screen: a folded row's buttons can't take the focus.
    const buttons = [...(strip.current?.querySelectorAll<HTMLButtonElement>(".banner .btn") ?? [])].filter((b) => b.getClientRects().length > 0);
    const at = warnings.findIndex((w) => w.code === code);
    onDismiss(code);
    requestAnimationFrame(() => {
      const next = buttons[at + 1] ?? buttons[at - 1];
      if (next?.isConnected) next.focus();
      else document.getElementById("content")?.focus();
    });
  }

  /** Each warning's one button; a new action breaks the build here rather than falling through to Dismiss. */
  function actionsOf(w: WarningLook): ReactNode {
    switch (w.action) {
      case "quiet":
      case "waiting":
        return <OwnWarningActions look={w} presses={presses} onCheck={onDetails} />;
      case "mixer":
        return (
          <Button
            label="Start it again"
            size="sm"
            variant="primary"
            aria-label="Start the mixer again"
            busy={busy === w.code}
            onClick={() => void startMixer(w.code)}
          />
        );
      case "unmute":
        return (
          <Button
            label="Unmute"
            size="sm"
            aria-label={w.mics.length === 1 ? `Unmute "${w.mics[0]!.name}" in OBS` : "Unmute the microphones in OBS"}
            busy={busy === w.code}
            onClick={() => {
              setBusy(w.code);
              void onUnmute(w).finally(() => setBusy(null));
            }}
          />
        );
      case "put-back":
        return <Button label="Put it back" size="sm" variant="primary" aria-label={`Put it back: ${w.title}`} onClick={() => onPutBack(w)} />;
      case "music-new-scene": {
        const scene = w.scenes?.[0];
        if (scene === undefined) return null;
        const press = (add: boolean): void => {
          setBusy(w.code);
          void onMusicScene(scene, add).finally(() => setBusy(null));
        };
        return (
          <>
            <Button label="Add" size="sm" variant="primary" aria-label={`Add your music to "${scene}"`} busy={busy === w.code} onClick={() => press(true)} />
            <Button label="Not in this scene" size="sm" variant="ghost" disabled={busy === w.code} onClick={() => press(false)} />
          </>
        );
      }
      case "overlay-put-back":
      case "overlay-give-layout":
        return w.overlay && overlayLayouts ? (
          <OnAirFix problem={w.overlay} layouts={overlayLayouts} testId="d18-overlay-put-back" onPutBack={onAirDialog.open} />
        ) : null;
      case "details":
        return <Button label="Details" size="sm" variant="ghost" aria-label={`Details: ${w.title}`} onClick={onDetails} />;
      case "dismiss":
        return <Button label="Dismiss" size="sm" variant="ghost" aria-label={`Dismiss: ${w.title}`} onClick={() => dismiss(w.code)} />;
    }
  }

  // Every line of the strip, in the order they were always drawn; foldRows puts red first (UX-040).
  const rows: StripRow[] = warnings.map((w) => ({
    key: w.code,
    tone: w.tone,
    icon: w.icon,
    title: w.title,
    text: w.text,
    className: `warning-${w.code}`,
    // Decision record 61's warning keeps its name for the plan suite.
    testId: w.overlay ? "d18-overlay-warning" : undefined,
    actions: actionsOf(w),
  }));
  if (cleared) rows.push({ key: "cleared", tone: "good", icon: "check", title: cleared.title, text: "", className: "warning-cleared" });
  if (playing)
    rows.push({
      key: "ads-playing",
      tone: "info",
      icon: "megaphone",
      title: playing.title,
      text: playing.text,
      className: "warning-ads-playing",
      actions: <Button label="Go back now" size="sm" busy={presses.busy === "ad-back"} onClick={() => void presses.adBack()} />,
    });
  if (adProblem)
    rows.push({
      key: "ads-problem",
      tone: "warn",
      icon: "alert",
      title: adProblem.title,
      text: adProblem.text,
      className: "warning-ads-problem",
      actions: <Button label="Choose a scene" size="sm" onClick={() => void bridge.windows.open("studio", "#warnings/ad-breaks")} />,
    });
  if (adStuck)
    rows.push({
      key: "ads-stuck",
      tone: "warn",
      icon: "alert",
      title: adStuck.title,
      text: adStuck.text,
      className: "warning-ads-stuck",
      actions: <Button label="Go back now" size="sm" busy={presses.busy === "ad-back"} onClick={() => void presses.adBack()} />,
    });
  if (ad)
    rows.push({
      key: "ad",
      tone: "info",
      icon: "megaphone",
      title: ad.title,
      text: ad.text,
      className: "warning-ad",
      actions: ad.canSnooze ? (
        <Button
          label={`Snooze ${AD_SNOOZE_MINUTES} min`}
          size="sm"
          aria-label="Snooze the next ad by 5 minutes"
          busy={busy === "ad"}
          onClick={() => void snoozeAd()}
        />
      ) : (
        <Button label="Dismiss" size="sm" variant="ghost" aria-label={`Dismiss: ${ad.title}`} onClick={() => setAdDismissed(ad.key)} />
      ),
    });
  const { shown, folded } = foldRows(rows);
  // Once nothing is folded, the next fold starts closed.
  const anyFolded = folded.length > 0;
  useEffect(() => {
    if (!anyFolded) setOpen(false);
  }, [anyFolded]);

  return (
    <>
      <div className="sr-only" role="status" aria-live="polite">
        {spoken}
      </div>
      {onAirDialog.dialog}
      {rows.length > 0 && (
        <section className={folded.length > 0 ? "warnings-strip folds" : "warnings-strip"} aria-label="Stream warnings" ref={strip}>
          <div className="warn-rows">
            {shown.map((row) => (
              <WarnRow key={row.key} row={row} />
            ))}
            {folded.length > 0 && (
              <div className="warn-more-rows" id={foldId} hidden={!open}>
                {folded.map((row) => (
                  <WarnRow key={row.key} row={row} />
                ))}
              </div>
            )}
          </div>
          {folded.length > 0 && (
            <button type="button" className="btn ghost sm warn-more" aria-expanded={open} aria-controls={foldId} onClick={() => setOpen((o) => !o)}>
              <Icon name={open ? "up" : "down"} size="sm" />
              {open ? <span>Show fewer</span> : <span className="truncate">{moreWords(folded.map((r) => r.title))}</span>}
            </button>
          )}
        </section>
      )}
    </>
  );
}

/** One line of the strip (UX-040). */
interface StripRow {
  key: string;
  tone: StripTone;
  icon: IconName;
  title: string;
  /** The short explanation, in grey after the title; cut short with the whole sentence on hover. */
  text: string;
  className: string;
  testId?: string;
  actions?: ReactNode;
}

/**
 * A dense row: icon, title, the explanation after it in grey, actions at the right. Its look is shared with a
 * connection card once it has folded (connections/connection-banners.tsx), so it keeps the Banner's tone classes.
 */
function WarnRow({ row }: { row: StripRow }): ReactElement {
  return (
    <div className={`banner ${row.tone} warn-row ${row.className}`} data-testid={row.testId}>
      <Icon name={row.icon} />
      <div className="grow truncate warn-row-words" title={row.text ? `${row.title}. ${row.text}` : row.title}>
        <b>{row.title}</b>
        {row.text && <span>{row.text}</span>}
      </div>
      {row.actions && <div className="actions">{row.actions}</div>}
    </div>
  );
}
