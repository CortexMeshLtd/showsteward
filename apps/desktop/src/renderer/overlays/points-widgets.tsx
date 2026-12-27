/**
 * The Heist card's and the Leaderboard's pages in Widgets (S-O25, S-O26; O-28, O-29; decision record 60),
 * with the real player as the preview. How the heist plays (bets, the minute to gather, who gets away)
 * is Games' (S-51), and the balances are Viewer points' (S-50): each page links there.
 *
 * The previews use made-up people (POINTS_SAMPLE_PEOPLE). "Play a pretend heist" plays here only: the
 * crew gathers, then who got away shows for the card's own "Show the result for". No points move and
 * nothing is said in chat, because nothing leaves this page.
 *
 * The words name the streamer's own currency: the heist's (S-51) on the Heist card's page, and the
 * board's own on the Leaderboard's, whose list is every currency in Viewer points (S-50).
 */
import { useEffect, useState, type ReactElement, type ReactNode } from "react";
import {
  HEIST_CARD_LIMITS,
  HEIST_CARD_PROP,
  HEIST_NAMES_AT_MOST,
  HEIST_RESULT_SECONDS,
  LEADERBOARD_HOW_MANY,
  LEADERBOARD_LIMITS,
  LEADERBOARD_PROP,
  heistCardSettings,
  leaderboardSettings,
  leaderboardTitle,
  sampleHeistGathering,
  sampleLeaderboard,
  type LeaderboardOnStream,
  type PlayerTheme,
  type PlayerWidget,
} from "@showsteward/protocol";
import { Button, Chip, Icon, buttonClass, SettingRow, Switch, type IconName } from "@showsteward/ui";
import { useTopic } from "../bridge.js";
import { NowPlayingStage } from "../music/now-playing-stage.js";
import { gameCurrencyName, UNKNOWN_CURRENCY } from "../points/points-format.js";
import {
  currencyChange,
  GAMES_HREF,
  leaderboardCurrency,
  PRETEND_GATHER_MS,
  VIEWER_POINTS_HREF,
  pretendHeist,
  type LeaderboardCurrency,
} from "./points-widgets-format.js";
import { widgetPreviewState } from "./stream-widgets-format.js";
import type { LookParts } from "./look-parts.js";
import { ChoiceRow, TextRow, useHelp } from "./widget-rows.js";

type Save = (patch: Record<string, unknown>) => Promise<boolean>;

/** The time the pretend heist is at, ticking twice a second while one plays; null when none is playing. */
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
    }, 500);
    return () => clearInterval(timer);
  }, [run, lengthMs]);
  return now;
}

/** The still preview's crew, made again when its 0:42 has run out, so the card never sits at 0:00. */
function useStillHeist(): number {
  const [base, setBase] = useState(() => Date.now());
  useEffect(() => {
    const timer = setTimeout(() => setBase(Date.now()), 42_000);
    return () => clearTimeout(timer);
  }, [base]);
  return base;
}

// ---------------------------------------------------------------- S-O25

export function HeistCardWidgetPage({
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
  const settings = heistCardSettings(widget.props) ?? heistCardSettings({})!;
  // The heist's own currency (S-51), as the streamer called it.
  const points = useTopic("points.state");
  const games = useTopic("games.state");
  const currency = gameCurrencyName(points, games, "heist");
  const [run, setRun] = useState(0);
  const [startedAt, setStartedAt] = useState(0);
  // The card goes when its result has shown; a moment later the still preview comes back.
  const pretendNow = usePretendClock(run, PRETEND_GATHER_MS + settings.resultSeconds * 1000 + 2_000);
  const still = useStillHeist();
  const heist =
    pretendNow === null ? sampleHeistGathering(still, currency) : pretendHeist(run, startedAt, pretendNow - startedAt, settings.resultSeconds, currency);

  return (
    <div className="ovs-split">
      <div className="col ovs-points-settings">
        <div className="card ovs-settings">
          <TextRow
            title="Title"
            uses="label"
            help="Leave it empty to hide it"
            value={settings.title}
            max={HEIST_CARD_LIMITS.title}
            disabled={disabled}
            onCommit={(to) => void save({ title: to.trim() })}
          />
          <SettingRow
            toggles
            title="Show who joins"
            text={useHelp(<>{`When off, just how many, and the ${currency} in`}</>, "names")}
            control={(names) => <Switch {...names} on={settings.showNames} disabled={disabled} onChange={(on) => void save({ showNames: on })} />}
          />
          <NumberChoiceRow
            title="Names at most"
            help={useHelp('Then "and 14 more"', "names")}
            value={settings.namesAtMost}
            choices={HEIST_NAMES_AT_MOST}
            words={(n) => String(n)}
            disabled={disabled}
            onChange={(namesAtMost) => void save({ namesAtMost })}
          />
          <SettingRow
            toggles
            title="Show amounts"
            text={useHelp("What each put in, and took home", "amounts")}
            control={(names) => <Switch {...names} on={settings.showAmounts} disabled={disabled} onChange={(on) => void save({ showAmounts: on })} />}
          />
          <TextRow
            title="How to join"
            uses="join"
            help="The line at the bottom while the crew gathers"
            value={settings.joinText}
            max={HEIST_CARD_LIMITS.joinText}
            disabled={disabled}
            onCommit={(to) => void save({ joinText: to.trim() })}
          />
          <NumberChoiceRow
            title="Show the result for"
            help=""
            value={settings.resultSeconds}
            choices={HEIST_RESULT_SECONDS}
            words={(n) => `${n} seconds`}
            disabled={disabled}
            onChange={(resultSeconds) => void save({ resultSeconds })}
          />
        </div>
        <LinkCard
          icon="dice"
          title="The game itself"
          text="Bets, the minute to gather, who gets away and what it says in chat."
          label="Games"
          href={GAMES_HREF}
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
              label="Play a pretend heist"
              icon="play"
              variant="ghost"
              size="sm"
              onClick={() => {
                setStartedAt(Date.now());
                setRun((n) => n + 1);
              }}
            />
          </div>
          <NowPlayingStage state={widgetPreviewState(widget, theme, { [HEIST_CARD_PROP]: heist })} label={`${themeName} preview of the heist card`} />
          <div className="card small muted ovs-points-note">
            Uses made-up names. A pretend heist plays here only: no {currency} move and nothing is said in chat.
          </div>
          {note}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- S-O26

export function LeaderboardWidgetPage({
  widget,
  theme,
  themeName,
  board = null,
  look,
  note,
  disabled,
  save,
}: {
  widget: PlayerWidget;
  theme: PlayerTheme;
  themeName: string;
  /** The real board as the Core fills it in; null shows made-up people. */
  board?: LeaderboardOnStream | null;
  look: LookParts | null;
  note?: ReactNode;
  disabled: boolean;
  save: Save;
}): ReactElement {
  const settings = leaderboardSettings(widget.props) ?? leaderboardSettings({})!;
  // Viewer points' currencies (S-50), first first; null until they are known.
  const points = useTopic("points.state");
  const currencies: readonly LeaderboardCurrency[] | null = points ? points.currencies.map((c) => ({ id: c.id, name: c.name })) : null;
  const currency = currencies ? leaderboardCurrency(currencies, settings.currency) : null;
  const name = currency?.name ?? UNKNOWN_CURRENCY;
  // Drawn once the currencies are known, so its title is never "Top points" for a board in Coins (UX-136).
  const shown = board ?? (currencies ? sampleLeaderboard(name) : null);

  return (
    <div className="ovs-split">
      <div className="col ovs-points-settings">
        <div className="card ovs-settings">
          <SettingRow
            title="Currency"
            control={(names) => (
              <select
                {...names}
                className="select ovs-points-currency"
                value={currency?.id ?? ""}
                disabled={disabled || !currencies || currencies.length < 2}
                onChange={(e) => {
                  const change = currencies && currencyChange(currencies, settings.currency, e.currentTarget.value);
                  if (change) void save(change);
                }}
              >
                {currencies ? (
                  currencies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))
                ) : (
                  <option value="">Loading…</option>
                )}
              </select>
            )}
          />
          <ChoiceRow
            title="How many"
            help=""
            value={String(settings.howMany) as `${(typeof LEADERBOARD_HOW_MANY)[number]}`}
            choices={LEADERBOARD_HOW_MANY.map((n) => ({ value: String(n) as `${typeof n}`, label: String(n) }))}
            disabled={disabled}
            onChange={(to) => void save({ howMany: Number(to) })}
          />
          <TextRow
            title="Title"
            uses="label"
            help="Leave it empty to hide it"
            value={leaderboardTitle(settings.title, name)}
            max={LEADERBOARD_LIMITS.title}
            disabled={disabled}
            onCommit={(to) => void save({ title: to.trim() })}
          />
          <SettingRow
            toggles
            title="Show amounts"
            text={useHelp(undefined, "amounts")}
            control={(names) => <Switch {...names} on={settings.showAmounts} disabled={disabled} onChange={(on) => void save({ showAmounts: on })} />}
          />
          <SettingRow
            toggles
            title="Leave out your mods"
            text="You and the accounts that earn nothing are never on it"
            control={(names) => <Switch {...names} on={settings.leaveOutMods} disabled={disabled} onChange={(on) => void save({ leaveOutMods: on })} />}
          />
          <SettingRow
            toggles
            title="Light up someone who moves up"
            text={useHelp(undefined, "moves")}
            control={(names) => <Switch {...names} on={settings.lightUpMoves} disabled={disabled} onChange={(on) => void save({ lightUpMoves: on })} />}
          />
        </div>
        <LinkCard icon="coin" title="Balances" text={`Earning, the commands and everyone's ${name}.`} label="Viewer points" href={VIEWER_POINTS_HREF} />
        {look?.card}
      </div>
      {look?.preview ?? (
        <div className="col ovs-live">
          <div className="row">
            <h2 className="ovs-cap">Live preview</h2>
            <Chip tone="accent">
              <>{themeName}</>
            </Chip>
          </div>
          <NowPlayingStage state={widgetPreviewState(widget, theme, { [LEADERBOARD_PROP]: shown })} label={`${themeName} preview of the leaderboard`} />
          <div className="card small muted ovs-points-note">
            {board ? "Shows your real balances, even off stream." : "Uses made-up names here. On stream it shows your real balances, even off stream."}
          </div>
          {note}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- parts

export function NumberChoiceRow<N extends number>({
  title,
  help,
  value,
  choices,
  words,
  disabled,
  onChange,
}: {
  title: string;
  help: ReactNode;
  value: N;
  choices: readonly N[];
  words: (n: N) => string;
  disabled: boolean;
  onChange: (n: N) => void;
}): ReactElement {
  return (
    <SettingRow
      title={title}
      text={help || undefined}
      control={(names) => (
        <select
          {...names}
          className="select ovs-points-choice"
          value={String(value)}
          disabled={disabled}
          onChange={(e) => {
            const picked = choices.find((n) => String(n) === e.currentTarget.value);
            if (picked !== undefined && picked !== value) onChange(picked);
          }}
        >
          {choices.map((n) => (
            <option key={n} value={String(n)}>
              {words(n)}
            </option>
          ))}
        </select>
      )}
    />
  );
}

/** "The game itself … Games": where the rest of it is set. */
export function LinkCard({ icon, title, text, label, href }: { icon: IconName; title: string; text: string; label: string; href: string }): ReactElement {
  return (
    <div className="card ovs-points-link">
      <div className="row top">
        <Icon name={icon} size="sm" />
        <div className="grow small">
          <b>{title}</b>
          <div className="muted">{text}</div>
        </div>
        <a className={buttonClass({ size: "sm" })} href={href}>
          {label}
        </a>
      </div>
    </div>
  );
}
