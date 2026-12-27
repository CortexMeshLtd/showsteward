/**
 * The Giveaway card's page in Widgets (S-O30; O-32, decision 68), with the real player as the preview. How each
 * giveaway runs (the prize, how to enter, who can enter, the timer and the lines in chat) is Giveaways' (S-62,
 * S-63): the page links there.
 *
 * The preview shows the drawing's open giveaway, with made-up names. "Play a pretend
 * giveaway" plays one here only: entries open, the last call, the draw's shuffle, the winner, then the winner
 * accepted for the card's own "Keep the winner up for". Nothing is said in chat and no Coins move, because
 * nothing leaves this page. Changes apply at once.
 */
import { useEffect, useState, type ReactElement, type ReactNode } from "react";
import {
  GIVEAWAY_CARD_LIMITS,
  GIVEAWAY_CARD_NAMES,
  GIVEAWAY_CARD_PROP,
  GIVEAWAY_WINNER_SECONDS,
  type PlayerTheme,
  type PlayerWidget,
} from "@showsteward/protocol";
import { Button, Chip, SettingRow, Switch } from "@showsteward/ui";
import { NowPlayingStage } from "../music/now-playing-stage.js";
import { giveawayCardSettingsOf, GIVEAWAYS_HREF, namesWhenOn, pretendGiveaway, pretendLengthMs, secondsWords, stillOpen } from "./giveaway-widget-format.js";
import { LinkCard, NumberChoiceRow } from "./points-widgets.js";
import { widgetPreviewState } from "./stream-widgets-format.js";
import type { LookParts } from "./look-parts.js";
import { TextRow, useHelp } from "./widget-rows.js";

type Save = (patch: Record<string, unknown>) => Promise<boolean>;

/** The time the pretend giveaway is at, ticking every quarter second while one plays; null when none is playing. */
function usePretendClock(run: number, lengthMs: number): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (run === 0) return;
    const start = Date.now();
    setNow(start);
    const timer = setInterval(() => {
      const at = Date.now();
      if (at - start > lengthMs) {
        clearInterval(timer);
        setNow(null);
      } else setNow(at);
    }, 250);
    return () => clearInterval(timer);
  }, [run, lengthMs]);
  return now;
}

/** The still preview's time, made again before its 3:12 has run out, so the card never sits at Last call. */
function useStillTime(): number {
  const [base, setBase] = useState(() => Date.now());
  useEffect(() => {
    const timer = setTimeout(() => setBase(Date.now()), 180_000);
    return () => clearTimeout(timer);
  }, [base]);
  return base;
}

export function GiveawayCardWidgetPage({
  widget,
  theme,
  themeName,
  note,
  look,
  disabled,
  save,
}: {
  widget: PlayerWidget;
  theme: PlayerTheme;
  themeName: string;
  /** Under the preview: which layout these settings are for. */
  note?: ReactNode;
  look: LookParts | null;
  disabled: boolean;
  save: Save;
}): ReactElement {
  const settings = giveawayCardSettingsOf(widget);
  const [run, setRun] = useState(0);
  const [startedAt, setStartedAt] = useState(0);
  // The card goes once its winner has shown; a moment later the still preview comes back.
  const pretendNow = usePretendClock(run, pretendLengthMs(settings.winnerSeconds) + 1_500);
  const still = useStillTime();
  const giveaway = pretendNow !== null ? pretendGiveaway(run, startedAt, pretendNow - startedAt, settings.winnerSeconds) : stillOpen(still);

  return (
    <div className="ovs-split">
      <div className="col ovs-points-settings">
        <div className="card ovs-settings">
          <TextRow
            title="Title"
            uses="label"
            help="Leave it empty to hide it"
            value={settings.title}
            max={GIVEAWAY_CARD_LIMITS.title}
            disabled={disabled}
            onCommit={(to) => void save({ title: to.trim() })}
          />
          <SettingRow
            toggles
            title="Show who just entered"
            text={useHelp("When off, just how many", "names")}
            control={(names) => (
              <Switch {...names} on={settings.names > 0} disabled={disabled} onChange={(on) => void save({ names: on ? namesWhenOn(settings.names) : 0 })} />
            )}
          />
          <NumberChoiceRow
            title="Names at most"
            help={useHelp("", "names")}
            value={settings.names}
            choices={GIVEAWAY_CARD_NAMES}
            words={(n) => String(n)}
            disabled={disabled}
            onChange={(names) => void save({ names })}
          />
          <SettingRow
            toggles
            title="Show who can enter"
            text={useHelp('"Followers only" at the bottom', "who")}
            control={(names) => <Switch {...names} on={settings.showWho} disabled={disabled} onChange={(on) => void save({ showWho: on })} />}
          />
          <SettingRow
            toggles
            title="Show the claim countdown"
            text={useHelp("When the giveaway has a claim timer", "claim")}
            control={(names) => <Switch {...names} on={settings.showClaim} disabled={disabled} onChange={(on) => void save({ showClaim: on })} />}
          />
          <NumberChoiceRow
            title="Keep the winner up for"
            help="After you accept"
            value={settings.winnerSeconds}
            choices={GIVEAWAY_WINNER_SECONDS}
            words={secondsWords}
            disabled={disabled}
            onChange={(winnerSeconds) => void save({ winnerSeconds })}
          />
        </div>
        <LinkCard
          icon="gift"
          title="The giveaways themselves"
          text="The prize, how to enter, who can enter, the timer and the lines in chat."
          label="Giveaways"
          href={GIVEAWAYS_HREF}
        />
        {look?.card}
      </div>
      {look?.preview ?? (
        <div className="col ovs-live">
          <div className="row">
            <h2 className="ovs-cap">Live preview</h2>
            <Chip tone="accent">
              <>{themeName}</>
            </Chip>
            <span className="grow" />
            <Button
              label="Play a pretend giveaway"
              icon="play"
              variant="ghost"
              size="sm"
              onClick={() => {
                setStartedAt(Date.now());
                setRun((n) => n + 1);
              }}
            />
          </div>
          <NowPlayingStage state={widgetPreviewState(widget, theme, { [GIVEAWAY_CARD_PROP]: giveaway })} label={`${themeName} preview of the giveaway card`} />
          <div className="card small muted ovs-points-note">
            Uses made-up names. A pretend giveaway plays here only: nothing is said in chat and no Coins move.
          </div>
          {note}
        </div>
      )}
    </div>
  );
}
