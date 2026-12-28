/**
 * Choose your alerts (mock-up W-09): the built-in alert sets, those for one kind of
 * game at a time. The one the alerts play now is ticked,
 * which after W-08 is the theme's own. Continue gives every alert the set picked, as S-09's alert set menu
 * does (`alerts.useSet`), and asks first when that would replace an animation the streamer chose, as
 * S-A01's "Use whole set" does. Skip changes nothing: the alerts stay on, as they are. Play sends one of a
 * set's animations to OBS as a test. A set of the streamer's own (the one in use, or the one an import from
 * V1 made) is listed first, ticked while the alerts use it (UX-053).
 */
import { useCallback, useEffect, useId, useState, type ReactElement } from "react";
import { ALERT_SETS, setAnimationFor, type AlertSetId, type AlertsList, type AnyAlertKey } from "@showsteward/protocol";
import { ArtThumb, Banner, Button, Chip, Icon, useConfirm, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { wholeSetQuestion } from "../animations/editor/triggers/use-whole-set.js";
import { CANNOT_LOAD_NOTE, fetchDocument } from "../animations/library-stage.js";
import { useBridge } from "../bridge.js";
import { AlertArt } from "../alerts/alert-art.js";
import { failureText } from "../commands/commands-format.js";
import { useThemeData } from "../overlays/own-themes-data.js";
import { themeNameOf } from "../overlays/own-themes-format.js";
import { builtInSet, changesFor, keptNote, moreKinds, NAMED_KINDS, playedWords, setLine } from "./alerts-format.js";
import { ThemeGames, themesShown, useGameShown } from "../overlays/theme-games.js";
import { AwayNote, StepFailed, stepProblem, useImportMade, useStepSave } from "./look-shared.js";
import { SetupFrame } from "./setup-frame.js";
import type { SetupStepProps } from "./setup-step.js";

const titleOf = (id: AlertSetId): string => ALERT_SETS.find((s) => s.id === id)!.title;

interface AlertsNow {
  list: AlertsList;
  /** The name of the set of their own the alerts play, if they do. */
  ownSet: string | null;
  /** Every set of the streamer's own, by id and name. */
  ownSets: readonly { id: string; name: string }[];
}

/** The alerts as the Core has them, read again after every change to them. */
function useAlertsNow(connection: ConnectionState | null): { now: AlertsNow | null; unread: string | null; load: () => Promise<void> } {
  const bridge = useBridge();
  const [now, setNow] = useState<AlertsNow | null>(null);
  const [unread, setUnread] = useState<string | null>(null);
  const load = useCallback(async (): Promise<void> => {
    try {
      const list = await bridge.request("alerts.list", {});
      const own = (await bridge.request("animationSets.list", {})).sets;
      setNow({ list, ownSet: own.find((s) => s.id === list.set)?.name ?? null, ownSets: own.map((s) => ({ id: s.id, name: s.name })) });
      setUnread(null);
    } catch (err) {
      setUnread(failureText(err, "change"));
    }
  }, [bridge]);
  useEffect(() => {
    if (connection === "connected") void load();
  }, [connection, load]);
  useEffect(
    () =>
      bridge.subscribe("settings.changed", ({ area }) => {
        if (area === "rules") void load();
      }),
    [bridge, load],
  );
  return { now, unread, load };
}

export function AlertsStep({ connection, back, done, skip }: SetupStepProps): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const { now, unread, load } = useAlertsNow(connection);
  const { settings, own } = useThemeData(connection);
  const made = useImportMade(connection);
  const [picked, setPicked] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [confirm, question] = useConfirm();
  const save = useStepSave();
  // A set of the streamer's own: the one the alerts use, or else the one V1's import made, if it is still there.
  const ownCard: { id: string; name: string; fromV1: boolean } | null = !now
    ? null
    : now.ownSet && now.list.set
      ? { id: now.list.set, name: now.ownSet, fromV1: made?.set?.id === now.list.set }
      : made?.set && now.ownSets.some((o) => o.id === made.set?.id)
        ? { id: made.set.id, name: now.ownSets.find((o) => o.id === made.set?.id)?.name ?? made.set.name, fromV1: true }
        : null;
  const current = now && (builtInSet(now.list.set) ?? (ownCard && now.list.set === ownCard.id ? ownCard.id : null));
  const set = picked ?? current;
  const [games, setGames] = useGameShown(set);
  const shown = themesShown(games);
  const builtIn = builtInSet(set);
  /** The one picked, when it is among another kind's. */
  const unseen = builtIn && !shown.includes(builtIn) ? titleOf(builtIn) : null;
  // The card says it: no banner as well.
  const kept = now && !(ownCard && now.list.set === ownCard.id) ? keptNote(now.list, now.ownSet) : null;
  // The theme's own set, which a theme of the streamer's own names too.
  const ownTheme = own?.find((t) => t.id === settings?.theme);
  const themeName = settings && themeNameOf(settings.theme, own ?? []);
  const themeSet = settings && builtInSet(ownTheme ? ownTheme.alertSet : settings.theme);

  const go = (): void =>
    void save.run(async () => {
      if (set !== null && set !== current && ownCard && set === ownCard.id) {
        try {
          await bridge.request("alerts.useSet", { set });
        } catch (err) {
          return stepProblem("Your alerts were not changed", `use the ${ownCard.name} set`, err);
        }
      } else if (set !== null && set !== current) {
        const title = titleOf(set as AlertSetId);
        try {
          const { changes, chosen } = changesFor(await bridge.request("alerts.list", {}), set as AlertSetId);
          if (chosen && !(await confirm(wholeSetQuestion(title, changes)))) return null;
          const { skipped } = await bridge.request("alerts.useSet", { set });
          if (skipped.length > 0)
            toaster.show({
              kind: "warning",
              title: skipped.length === 1 ? "1 alert was left as it was" : `${skipped.length} alerts were left as they were`,
              text: skipped[0]?.reason ?? "",
            });
        } catch (err) {
          return stepProblem("Your alerts were not changed", `use the ${title} set`, err);
        }
      }
      await done();
      return null;
    });

  const play = async (id: AlertSetId, alert: { key: AnyAlertKey; label: string }): Promise<void> => {
    if (playing) return;
    setPlaying(true);
    try {
      const animation = setAnimationFor(id, alert.key);
      const document = animation && (await fetchDocument(bridge, { id: animation.id, builtIn: true, updatedAt: null }));
      if (!document) toaster.show({ kind: "problem", title: "Nothing played", text: CANNOT_LOAD_NOTE });
      else {
        const { pages } = await bridge.request("animations.test", { document });
        // Sent: another can be played while OBS is read.
        setPlaying(false);
        // Asked afresh: OBS may have opened, or the source been added, a moment ago.
        const [obs, check] = await Promise.all([
          bridge.request("obs.getState", {}).catch(() => null),
          bridge.request("obs.checkSources", {}).catch(() => null),
        ]);
        toaster.show(playedWords(titleOf(id), alert.label, pages, obs, check));
      }
    } catch (err) {
      toaster.show({ kind: "problem", title: "Nothing played", text: failureText(err, "change") });
    } finally {
      setPlaying(false);
    }
  };

  if (save.problem)
    return (
      <>
        <StepFailed step="alerts" problem={save.problem} onRetry={go} onSkip={skip} onBack={() => save.setProblem(null)} />
        {question}
      </>
    );
  const themes = current !== null && current === themeSet;
  const ownOn = ownCard !== null && set === ownCard.id;
  return (
    <SetupFrame
      step="alerts"
      heading="Choose your alerts"
      lead={
        ownOn && ownCard.fromV1
          ? `Each set is finished animations with sound. ${ownCard.name}, made from your V1 alerts, is ticked; pick another if you like it better. Press play to see one of the others in OBS.`
          : themes
            ? "Each set is finished animations with sound. The one made for your theme is ticked; pick another if you like it better. Press play to see one in OBS."
            : "Each set is finished animations with sound. Press play to see one in OBS."
      }
      onBack={back}
      onSkip={() => void skip()}
      primary={<Button label="Continue" variant="primary" busy={save.busy} disabled={connection !== "connected" || now === null} onClick={go} />}
    >
      {unread && connection === "connected" && (
        <Banner
          tone="warn"
          title="Your alerts could not be loaded"
          text={unread}
          asWritten
          actions={<Button label="Try again" size="sm" onClick={() => void load()} />}
        />
      )}
      {kept && <Banner title={kept.title} text={kept.text} asWritten />}
      <ThemeGames value={games} onChange={setGames} />
      <div className="grid setup-sets" role="group" aria-label="Alert sets">
        {ownCard && (
          <OwnSetCard
            name={ownCard.name}
            line={ownCard.fromV1 ? "Yours, from V1: each alert with the closest of ShowSteward's animations and sounds." : "Yours: a set you made."}
            chip={ownCard.fromV1 ? (made?.chip ?? "From V1") : "Yours"}
            on={set === ownCard.id}
            onPick={() => setPicked(ownCard.id)}
          />
        )}
        {ALERT_SETS.filter((s) => shown.includes(s.id)).map((s) => (
          <SetCard
            key={s.id}
            id={s.id}
            chip={themeSet === s.id ? `Matches ${themeName ?? s.name}` : `For ${s.name}`}
            matches={themeSet === s.id}
            on={set === s.id}
            onPick={() => setPicked(s.id)}
            onPlay={(alert) => void play(s.id, alert)}
          />
        ))}
      </div>
      <p className="small dim">
        {unseen && `${unseen} is the one picked. `}Any single alert can be swapped or edited later in Studio → Stream → Alerts.{" "}
        {kept || (ownCard && current === ownCard.id)
          ? "Skip this and your alerts stay as they are."
          : current === null || themes
            ? "Skip this and your alerts are on, in the set that matches your theme."
            : `Skip this and your alerts stay in the ${titleOf(current as AlertSetId)} set.`}
      </p>
      <AwayNote connection={connection} />
      {question}
    </SetupFrame>
  );
}

/** A set of the streamer's own: picked like the others, without play buttons (its animations are theirs to try in Studio). */
function OwnSetCard({ name, line, chip, on, onPick }: { name: string; line: string; chip: string; on: boolean; onPick: () => void }): ReactElement {
  const ids = useId();
  return (
    <div className={on ? "card pick on setup-set" : "card pick setup-set"}>
      <div className="row">
        <ArtThumb icon="sparkle" tone="d" width={44} className="setup-set-art" />
        <div className="grow">
          <button type="button" className="setup-set-pick" aria-pressed={on} aria-describedby={`${ids}-line ${ids}-chip`} onClick={onPick}>
            {name}
          </button>
          <div className="muted small" id={`${ids}-line`}>
            {line}
          </div>
        </div>
        <span id={`${ids}-chip`}>
          <Chip tone="info">{chip}</Chip>
        </span>
      </div>
    </div>
  );
}

function SetCard({
  id,
  chip,
  matches,
  on,
  onPick,
  onPlay,
}: {
  id: AlertSetId;
  chip: string;
  matches: boolean;
  on: boolean;
  onPick: () => void;
  onPlay: (alert: { key: AnyAlertKey; label: string }) => void;
}): ReactElement {
  const ids = useId();
  const title = titleOf(id);
  const follow = setAnimationFor(id, "follow");
  return (
    <div className={on ? "card pick on setup-set" : "card pick setup-set"}>
      {follow && <AlertArt animation={{ id: follow.id, set: id, forAlert: "follow" }} alert="follow" icon="heart" width="wide" className="setup-set-alert" />}
      <div className="row">
        <div className="grow">
          {/* The button covers the whole card (setup-look.css); the play buttons sit over it. */}
          <button type="button" className="setup-set-pick" aria-pressed={on} aria-describedby={`${ids}-line ${ids}-chip`} onClick={onPick}>
            {title}
          </button>
          <div className="muted small" id={`${ids}-line`}>
            {setLine(id)}
          </div>
        </div>
        <span id={`${ids}-chip`}>
          <Chip tone={matches ? "accent" : undefined}>
            <>{chip}</>
          </Chip>
        </span>
        <button type="button" className="btn icon sm" aria-label={`Play a preview of ${title}`} title="Play a preview" onClick={() => onPlay(NAMED_KINDS[0]!)}>
          <Icon name="play" size="sm" />
        </button>
      </div>
      <div className="row wrap setup-kinds">
        {NAMED_KINDS.map((kind) => (
          <button key={kind.key} type="button" className="chip setup-kind" aria-label={`Play ${title}: ${kind.label}`} onClick={() => onPlay(kind)}>
            <Icon name="play" size="sm" />
            {kind.label}
          </button>
        ))}
        <span className="chip">and {moreKinds(id)} more</span>
      </div>
    </div>
  );
}
