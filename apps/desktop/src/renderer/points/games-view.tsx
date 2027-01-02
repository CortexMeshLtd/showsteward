/**
 * S-51 Games (Studio, Viewers and games; decision record 60): slots, a heist, a duel and (decision 68) the Coins raffle, each a card with its own switch;
 * the open game's limits, chances and alert, and what it says in chat, started from a ready-made set and changed
 * line by line. Everything saves as it changes, as the whole of the games' settings (`games.save`), built on
 * what was last saved (lesson 48). #games/slots, #games/heist, #games/duel and #games/raffle open one game.
 */
import { useEffect, useRef, type ReactElement } from "react";
import {
  DUEL_LINE_LABELS,
  DUEL_LINE_WORDS,
  DUEL_LINES,
  DUEL_READY_LINES,
  GAMES,
  HEIST_LINE_LABELS,
  HEIST_LINE_WORDS,
  HEIST_LINES,
  HEIST_READY_LINES,
  HEIST_SET_NAMES,
  HEIST_SETS,
  HEIST_WHO,
  POINTS_LIMITS,
  RAFFLE_LINE_LABELS,
  RAFFLE_LINE_WORDS,
  RAFFLE_LINES,
  RAFFLE_READY_LINES,
  RAFFLE_SET_NAMES,
  RAFFLE_SETS,
  RAFFLE_WHO,
  SLOTS_LINE_LABELS,
  SLOTS_LINE_WORDS,
  SLOTS_LINES,
  SLOTS_READY_LINES,
  type DuelSettings,
  type GameName,
  type GamesSettings,
  type HeistSet,
  type HeistSettings,
  type HeistWho,
  type PointsState,
  type RaffleSet,
  type RaffleSettings,
  type RaffleWho,
  type SlotsSettings,
} from "@showsteward/protocol";
import { Icon, PageHeader, SettingRow, Switch, useToaster, type IconName } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { useSavedText } from "../shell/saved-text.js";
import { LineBox } from "./line-box.js";
import { NumberBox } from "./number-box.js";
import { bigHeistLine, duelCard, heistCard, heistExample, raffleCard, raffleExample, slotsCard, slotsReturnLine, waitForEach } from "./points-format.js";
import { keptUnsaved, whyNot } from "../shell/why-not.js";

const NO_ANSWER = "ShowSteward's background service did not answer. Try again.";

const GAME_TITLES: Readonly<Record<GameName, string>> = { slots: "Slots", heist: "Heist", duel: "Duel", raffle: "Raffle" };
const GAME_ICONS: Readonly<Record<GameName, IconName>> = { slots: "dice", heist: "users", duel: "flag", raffle: "gift" };
const GAME_EXAMPLES: Readonly<Record<GameName, string>> = { slots: "!slots 50", heist: "!heist 100", duel: "!duel @name 100", raffle: "!raffle" };
const RAFFLE_WHO_LABELS: Readonly<Record<RaffleWho, string>> = { mods: "Mods", you: "Only you" };
const WHO_LABELS: Readonly<Record<HeistWho, string>> = { everyone: "Everyone", followers: "Followers", subscribers: "Subs" };

/** The game a route opens: #games/heist. The slots without one. */
export function gameOfRoute(hash: string): GameName {
  const part = hash.replace(/^#/, "").split("/")[1] ?? "";
  return (GAMES as readonly string[]).includes(part) ? (part as GameName) : "slots";
}

type SaveGames = (change: (s: GamesSettings) => GamesSettings) => Promise<string | null>;

export function GamesScreen({ hash, connection }: { hash: string; connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const state = useTopic("games.state");
  const points = useTopic("points.state");
  const offline = connection !== "connected";
  const open = gameOfRoute(hash);

  // The settings as last saved: two quick changes build on each other, not on what was drawn (lesson 48).
  const saved = useRef<GamesSettings | null>(null);
  useEffect(() => {
    if (state) saved.current = state.settings;
  }, [state]);
  const saveGames: SaveGames = async (change) => {
    const base = saved.current ?? state?.settings ?? null;
    if (!base) return NO_ANSWER;
    const next = change(base);
    saved.current = next;
    try {
      const answer = await bridge.request("games.save", { settings: next });
      saved.current = answer.state.settings;
      return answer.ok ? null : answer.reason;
    } catch (err) {
      if (!keptUnsaved(err)) saved.current = base;
      return whyNot(err, NO_ANSWER);
    }
  };
  const change = (c: (s: GamesSettings) => GamesSettings): void =>
    void saveGames(c).then((problem) => problem && toaster.show({ kind: "problem", title: "Not saved", text: problem }));

  const head = (
    <PageHeader
      title="Games"
      headingId="games-title"
      lead={<>{`Played in chat, with ${points?.currencies[0]?.name ?? "points"}. Points can't be bought, so nobody spends money on a game.`}</>}
    />
  );
  if (!state || !points)
    return (
      <section className="gm-page" aria-labelledby="games-title">
        {head}
        <p className="muted">{offline ? "The games show here once ShowSteward's background service is running." : "Loading…"}</p>
      </section>
    );

  const nameOf = (id: string): string => points.currencies.find((c) => c.id === id)?.name ?? points.currencies[0]?.name ?? "points";
  const s = state.settings;
  const go = (game: GameName): void => void (window.location.hash = `#games/${game}`);
  const words: Readonly<Record<GameName, string>> = {
    slots: slotsCard(s.slots, nameOf(s.slots.currency)),
    heist: heistCard(s.heist, nameOf(s.heist.currency)),
    duel: duelCard(s.duel, nameOf(s.duel.currency)),
    raffle: raffleCard(s.raffle, nameOf(s.raffle.currency)),
  };
  const first = points.currencies[0]?.name ?? "Coins";

  return (
    <section className="gm-page" aria-labelledby="games-title">
      {head}
      <div className="banner info gm-banner">
        <Icon name="info" />
        <div className="grow">
          <b>Points only</b>
          <span>
            Games use your viewers' {first} and nothing else. Twitch's channel points are never used. Family friendly in Chat filters doesn't switch games off:
            that's up to you, here.
          </span>
        </div>
      </div>
      {!state.pointsOn && (
        <div className="banner warn gm-banner">
          <Icon name="alert" />
          <div className="grow">
            <b>Viewer points are off</b>
            <span>Games don't run until they're on again.</span>
          </div>
          <a className="btn sm ghost" href="#viewer-points">
            Viewer points
          </a>
        </div>
      )}
      <div className="grid g3 gm-cards gm-four">
        {GAMES.map((game) => (
          <div key={game} className={game === open ? "card gm on" : "card gm"} onClick={() => go(game)}>
            <div className="row">
              {/* The whole card can be pressed; the keyboard and screen readers have this button, beside the switch and not round it. */}
              <button type="button" className="row grow gm-choose" aria-pressed={game === open} aria-label={`${GAME_TITLES[game]} settings`}>
                <Icon name={GAME_ICONS[game]} size="lg" />
                <span className="grow">
                  <b>{GAME_TITLES[game]}</b>
                  <span className="small muted mono">{GAME_EXAMPLES[game]}</span>
                </span>
              </button>
              <Switch
                label={GAME_TITLES[game]}
                on={s[game].on}
                disabled={offline}
                onClick={(e) => e.stopPropagation()}
                onChange={(on) => change((x) => ({ ...x, [game]: { ...x[game], on } }))}
              />
            </div>
            <div className="small muted">{words[game]}</div>
          </div>
        ))}
      </div>

      <div className="row gm-open-head">
        <h2 className="grow" id="gm-open-title">
          {GAME_TITLES[open]}
        </h2>
        {open === "raffle" && <span className="small muted">Said in chat only</span>}
        {open === "heist" && (
          <>
            <span className="small muted">Shows on stream while it runs</span>
            <a className="btn sm ghost" href="#overlay-layout/-/heist-card">
              Heist card settings
            </a>
          </>
        )}
      </div>
      <div className="gm-open" key={open}>
        <div className="col gm-left">
          {open === "slots" && <SlotsSettingsCard s={s.slots} points={points} disabled={offline} saveGames={saveGames} />}
          {open === "heist" && <HeistSettingsCards h={s.heist} bigHeist={state.bigHeist} points={points} disabled={offline} saveGames={saveGames} />}
          {open === "duel" && <DuelSettingsCard d={s.duel} points={points} disabled={offline} saveGames={saveGames} />}
          {open === "raffle" && <RaffleSettingsCards r={s.raffle} points={points} disabled={offline} saveGames={saveGames} />}
        </div>
        <LinesCard game={open} settings={s} currency={nameOf(s[open].currency)} disabled={offline} saveGames={saveGames} onSet={change} />
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- settings

type Bets = { min: number; max: number };

/** Which currency a game uses: only with more than one. */
function CurrencySetting({
  game,
  value,
  points,
  disabled,
  saveGames,
}: {
  game: GameName;
  value: string;
  points: PointsState;
  disabled: boolean;
  saveGames: SaveGames;
}): ReactElement | null {
  const toaster = useToaster();
  if (points.currencies.length < 2) return null;
  return (
    <SettingRow
      title="Played with"
      control={
        <>
          <select
            className="select gm-select"
            aria-label={`What ${GAME_TITLES[game].toLowerCase()} is played with`}
            value={value}
            disabled={disabled}
            onChange={(e) => {
              const currency = e.currentTarget.value;
              void saveGames((x) => ({ ...x, [game]: { ...x[game], currency } })).then(
                (problem) => problem && toaster.show({ kind: "problem", title: "Not saved", text: problem }),
              );
            }}
          >
            {points.currencies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </>
      }
    />
  );
}

/** The smallest and largest bets, each kept within the other. */
function betBoxes(game: Exclude<GameName, "raffle">, bets: Bets, disabled: boolean, saveGames: SaveGames, latest: () => Bets) {
  const put = (patch: Partial<Bets>) => (_n: number) => saveGames((x) => ({ ...x, [game]: { ...x[game], bets: { ...x[game].bets, ...patch } } }));
  return {
    min: (
      <NumberBox
        value={bets.min}
        label="Smallest bet"
        bet
        min={1}
        max={POINTS_LIMITS.points}
        disabled={disabled}
        check={(n) => (n > latest().max ? "The smallest bet can't be more than the largest." : null)}
        save={(n) => put({ min: n })(n)}
      />
    ),
    max: (
      <NumberBox
        value={bets.max}
        label="Largest bet"
        bet
        min={1}
        max={POINTS_LIMITS.points}
        disabled={disabled}
        check={(n) => (n < latest().min ? "The largest bet can't be less than the smallest." : null)}
        save={(n) => put({ max: n })(n)}
      />
    ),
  };
}

function AlertSetting({ title, sub }: { title: string; sub?: string }): ReactElement {
  return (
    <SettingRow
      className="gm-alert"
      title={title}
      text={sub && <>{sub}</>}
      control={
        <a className="btn sm" href="#alerts">
          Alert
        </a>
      }
    />
  );
}

function SlotsSettingsCard({
  s,
  points,
  disabled,
  saveGames,
}: {
  s: SlotsSettings;
  points: PointsState;
  disabled: boolean;
  saveGames: SaveGames;
}): ReactElement {
  const latest = useRef(s);
  latest.current = s;
  const name = points.currencies.find((c) => c.id === s.currency)?.name ?? "points";
  const bets = betBoxes("slots", s.bets, disabled, saveGames, () => latest.current.bets);
  const put = (patch: (x: SlotsSettings) => SlotsSettings) => (_n: number) => saveGames((x) => ({ ...x, slots: patch(x.slots) }));
  const odd = (key: "jackpot" | "three" | "two", what: string, label: string) => (
    <>
      <span>{label}</span>
      <span className="amt">
        1 in{" "}
        <NumberBox
          value={s[key].oneIn}
          label={`${what} chance`}
          min={1}
          max={1_000_000}
          disabled={disabled}
          save={(n) => put((x) => ({ ...x, [key]: { ...x[key], oneIn: n } }))(n)}
        />
      </span>
      <span className="amt">
        <NumberBox
          value={s[key].pays}
          label={`${what} pays`}
          min={1}
          max={1000}
          disabled={disabled}
          save={(n) => put((x) => ({ ...x, [key]: { ...x[key], pays: n } }))(n)}
        />{" "}
        times
      </span>
    </>
  );
  const back = slotsReturnLine(s, name);
  return (
    <div className="card gm-card">
      <SettingRow
        title="Bets"
        text={waitForEach(s.waitSeconds)}
        control={
          <>
            <span className="amt">
              {bets.min} to {bets.max}
            </span>
          </>
        }
      />
      <CurrencySetting game="slots" value={s.currency} points={points} disabled={disabled} saveGames={saveGames} />
      <h3 className="gm-h4">Chances and prizes</h3>
      <div className="odds">
        <span className="h">The reels show</span>
        <span className="h">Chance</span>
        <span className="h">Pays</span>
        {odd("jackpot", "Jackpot", "Three 7s, the jackpot")}
        {odd("three", "Three the same", "Any other three the same")}
        {odd("two", "Two the same", "Two the same")}
      </div>
      <div className={back.problem ? "small gm-note gm-problem" : "small gm-note"} role={back.problem ? "alert" : undefined}>
        {back.text}
      </div>
      <AlertSetting title="The jackpot plays an alert" />
    </div>
  );
}

function HeistSettingsCards({
  h,
  bigHeist,
  points,
  disabled,
  saveGames,
}: {
  h: HeistSettings;
  /** S-10 "Only for", kept on the Big heist alert. */
  bigHeist: number;
  points: PointsState;
  disabled: boolean;
  saveGames: SaveGames;
}): ReactElement {
  const toaster = useToaster();
  const latest = useRef(h);
  latest.current = h;
  const name = points.currencies.find((c) => c.id === h.currency)?.name ?? "points";
  const bets = betBoxes("heist", h.bets, disabled, saveGames, () => latest.current.bets);
  const put = (patch: (x: HeistSettings) => HeistSettings) => (_n: number) => saveGames((x) => ({ ...x, heist: patch(x.heist) }));
  const chance = (key: "small" | "medium" | "large", crew: string, label: string) => (
    <>
      <span>{crew}</span>
      <span className="amt">
        <NumberBox
          value={h.chances[key]}
          label={label}
          min={0}
          max={10}
          disabled={disabled}
          save={(n) => put((x) => ({ ...x, chances: { ...x.chances, [key]: n } }))(n)}
        />{" "}
        in 10
      </span>
      <span />
    </>
  );
  return (
    <>
      <div className="card gm-card">
        <h3 className="gm-h4">Limits</h3>
        <SettingRow
          title="Smallest bet"
          control={
            <>
              <span className="amt">
                {bets.min} {name}
              </span>
            </>
          }
        />
        <SettingRow
          title="Largest bet"
          control={
            <>
              <span className="amt">
                {bets.max} {name}
              </span>
            </>
          }
        />
        <SettingRow
          title="The crew gathers for"
          text="Anyone can join with !heist and an amount"
          control={
            <>
              <span className="amt">
                <NumberBox
                  value={h.gatherSeconds}
                  label="Seconds to gather"
                  min={10}
                  max={600}
                  disabled={disabled}
                  save={(n) => put((x) => ({ ...x, gatherSeconds: n }))(n)}
                />{" "}
                seconds
              </span>
            </>
          }
        />
        <SettingRow
          title="Wait between heists"
          control={
            <>
              <span className="amt">
                <NumberBox
                  value={h.waitMinutes}
                  label="Minutes between heists"
                  min={0}
                  max={240}
                  disabled={disabled}
                  save={(n) => put((x) => ({ ...x, waitMinutes: n }))(n)}
                />{" "}
                minutes
              </span>
            </>
          }
        />
        <SettingRow
          title="Who can start one"
          control={
            <>
              <select
                className="select gm-select"
                aria-label="Who can start a heist"
                value={h.who}
                disabled={disabled}
                onChange={(e) => {
                  const who = e.currentTarget.value as HeistWho;
                  void saveGames((x) => ({ ...x, heist: { ...x.heist, who } })).then(
                    (problem) => problem && toaster.show({ kind: "problem", title: "Not saved", text: problem }),
                  );
                }}
              >
                {HEIST_WHO.map((w) => (
                  <option key={w} value={w}>
                    {WHO_LABELS[w]}
                  </option>
                ))}
              </select>
            </>
          }
        />
        <CurrencySetting game="heist" value={h.currency} points={points} disabled={disabled} saveGames={saveGames} />
      </div>
      <div className="card gm-card">
        <h3 className="gm-h4">Who gets away</h3>
        <p className="small muted gm-p">Each one in the crew gets away or is caught on their own. Bigger crews do better.</p>
        <div className="odds">
          <span className="h">Crew</span>
          <span className="h">Get away</span>
          <span />
          {chance("small", "1 to 4", "Out of 10, crew of 1 to 4")}
          {chance("medium", "5 to 9", "Out of 10, crew of 5 to 9")}
          {chance("large", "10 or more", "Out of 10, crew of 10 or more")}
        </div>
        <SettingRow
          title="Those who get away"
          text="Take home this many times what they put in. The others lose theirs."
          control={
            <>
              <span className="amt">
                <NumberBox
                  value={h.pays}
                  label="Times what they put in"
                  min={1}
                  max={1000}
                  disabled={disabled}
                  save={(n) => put((x) => ({ ...x, pays: n }))(n)}
                />{" "}
                times
              </span>
            </>
          }
        />
        <div className="small gm-note">{heistExample(h.chances, h.pays)}</div>
        <AlertSetting title="A big heist plays an alert" sub={bigHeistLine(bigHeist, name)} />
      </div>
    </>
  );
}

function DuelSettingsCard({ d, points, disabled, saveGames }: { d: DuelSettings; points: PointsState; disabled: boolean; saveGames: SaveGames }): ReactElement {
  const latest = useRef(d);
  latest.current = d;
  const bets = betBoxes("duel", d.bets, disabled, saveGames, () => latest.current.bets);
  const put = (patch: (x: DuelSettings) => DuelSettings) => (_n: number) => saveGames((x) => ({ ...x, duel: patch(x.duel) }));
  return (
    <div className="card gm-card">
      <SettingRow
        title="Bets"
        text={waitForEach(d.waitSeconds)}
        control={
          <>
            <span className="amt">
              {bets.min} to {bets.max}
            </span>
          </>
        }
      />
      <SettingRow
        title="They have to accept within"
        text="By typing !accept; otherwise nothing is taken"
        control={
          <>
            <span className="amt">
              <NumberBox
                value={d.acceptSeconds}
                label="Seconds to accept"
                min={10}
                max={600}
                disabled={disabled}
                save={(n) => put((x) => ({ ...x, acceptSeconds: n }))(n)}
              />{" "}
              seconds
            </span>
          </>
        }
      />
      <CurrencySetting game="duel" value={d.currency} points={points} disabled={disabled} saveGames={saveGames} />
      <h3 className="gm-h4">Chances</h3>
      <div className="small gm-note">Even: each has a 1 in 2 chance. Both put in the same amount, and the winner takes both.</div>
    </div>
  );
}

/** Decision 68, S-51 "Raffle": its limits, and who wins with the worked example. */
function RaffleSettingsCards({
  r,
  points,
  disabled,
  saveGames,
}: {
  r: RaffleSettings;
  points: PointsState;
  disabled: boolean;
  saveGames: SaveGames;
}): ReactElement {
  const toaster = useToaster();
  const latest = useRef(r);
  latest.current = r;
  const name = points.currencies.find((c) => c.id === r.currency)?.name ?? "points";
  const put = (patch: (x: RaffleSettings) => RaffleSettings) => (_n: number) => saveGames((x) => ({ ...x, raffle: patch(x.raffle) }));
  return (
    <>
      <div className="card gm-card">
        <h3 className="gm-h4">Limits</h3>
        <SettingRow
          title="The pot"
          text="Unless !raffle gives another, up to the largest"
          control={
            <span className="amt">
              <NumberBox
                value={r.pot}
                label="Pot"
                bet
                min={1}
                max={POINTS_LIMITS.points}
                disabled={disabled}
                check={(n) => (n > latest.current.maxPot ? "The pot can't be more than the largest pot." : null)}
                save={(n) => put((x) => ({ ...x, pot: n }))(n)}
              />{" "}
              {name}
            </span>
          }
        />
        <SettingRow
          title="Largest pot"
          control={
            <span className="amt">
              <NumberBox
                value={r.maxPot}
                label="Largest pot"
                bet
                min={1}
                max={POINTS_LIMITS.points}
                disabled={disabled}
                check={(n) => (n < latest.current.pot ? "The largest pot can't be less than the pot." : null)}
                save={(n) => put((x) => ({ ...x, maxPot: n }))(n)}
              />{" "}
              {name}
            </span>
          }
        />
        <SettingRow
          title="Open for"
          text="Anyone in chat joins with !join, once each"
          control={
            <span className="amt">
              <NumberBox value={r.seconds} label="Seconds open" min={5} max={600} disabled={disabled} save={(n) => put((x) => ({ ...x, seconds: n }))(n)} />{" "}
              seconds
            </span>
          }
        />
        <SettingRow
          title="Wait between raffles"
          control={
            <span className="amt">
              <NumberBox
                value={r.waitMinutes}
                label="Minutes between raffles"
                min={0}
                max={240}
                disabled={disabled}
                save={(n) => put((x) => ({ ...x, waitMinutes: n }))(n)}
              />{" "}
              minutes
            </span>
          }
        />
        <SettingRow
          title="Who can start one from chat"
          text="You can always start one from the dashboard"
          control={
            <select
              className="select gm-select"
              aria-label="Who can start a raffle"
              value={r.who}
              disabled={disabled}
              onChange={(e) => {
                const who = e.currentTarget.value as RaffleWho;
                void saveGames((x) => ({ ...x, raffle: { ...x.raffle, who } })).then(
                  (problem) => problem && toaster.show({ kind: "problem", title: "Not saved", text: problem }),
                );
              }}
            >
              {RAFFLE_WHO.map((w) => (
                <option key={w} value={w}>
                  {RAFFLE_WHO_LABELS[w]}
                </option>
              ))}
            </select>
          }
        />
        <CurrencySetting game="raffle" value={r.currency} points={points} disabled={disabled} saveGames={saveGames} />
      </div>
      <div className="card gm-card">
        <h3 className="gm-h4">Who wins</h3>
        <SettingRow
          title="Winners"
          text="Of those who join, at least 1"
          control={
            <>
              <span className="amt">
                1 in{" "}
                <NumberBox
                  value={r.winners.oneIn}
                  label="One winner in"
                  min={1}
                  max={1000}
                  disabled={disabled}
                  save={(n) => put((x) => ({ ...x, winners: { ...x.winners, oneIn: n } }))(n)}
                />
              </span>
              <span className="amt">
                at most{" "}
                <NumberBox
                  value={r.winners.max}
                  label="Most winners"
                  min={1}
                  max={100}
                  disabled={disabled}
                  check={(n) => (n < latest.current.winners.min ? "At most can't be less than at least." : null)}
                  save={(n) => put((x) => ({ ...x, winners: { ...x.winners, max: n } }))(n)}
                />
              </span>
            </>
          }
        />
        <div className="small gm-note" role="status">
          {raffleExample(r, name)}
        </div>
      </div>
      <p className="small muted gm-p">
        Start one from the dashboard's Run menu, with the usual pot and time, or from a deck button, a hotkey or a rule, which can carry their own pot. Mods
        start one in chat with <code>!raffle</code>, with the pot and seconds if they like (<code>!raffle 5000 30</code>).
      </p>
    </>
  );
}

// ---------------------------------------------------------------- what it says in chat

interface GameLines {
  lines: readonly string[];
  labels: Readonly<Record<string, string>>;
  words: Readonly<Record<string, readonly string[]>>;
  ready: Readonly<Record<string, string>>;
  kept: Readonly<Partial<Record<string, string>>>;
}

function linesOf(game: GameName, s: GamesSettings): GameLines {
  if (game === "slots") return { lines: SLOTS_LINES, labels: SLOTS_LINE_LABELS, words: SLOTS_LINE_WORDS, ready: SLOTS_READY_LINES, kept: s.slots.lines };
  if (game === "duel") return { lines: DUEL_LINES, labels: DUEL_LINE_LABELS, words: DUEL_LINE_WORDS, ready: DUEL_READY_LINES, kept: s.duel.lines };
  if (game === "raffle")
    return { lines: RAFFLE_LINES, labels: RAFFLE_LINE_LABELS, words: RAFFLE_LINE_WORDS, ready: RAFFLE_READY_LINES[s.raffle.set], kept: s.raffle.lines };
  return { lines: HEIST_LINES, labels: HEIST_LINE_LABELS, words: HEIST_LINE_WORDS, ready: HEIST_READY_LINES[s.heist.set], kept: s.heist.lines };
}

/** The raffle's {winners} is who won (the heist's is who got away). */
const RAFFLE_WORD_HELP: Readonly<Record<string, string>> = { winners: "Who won", user: "Who started it" };

/** "Not enough Coins": the labels say "points" where the currency's name goes. */
const withName = (label: string, currency: string): string => label.replace("Not enough points", `Not enough ${currency}`);

function LinesCard({
  game,
  settings,
  currency,
  disabled,
  saveGames,
  onSet,
}: {
  game: GameName;
  settings: GamesSettings;
  currency: string;
  disabled: boolean;
  saveGames: SaveGames;
  onSet: (c: (s: GamesSettings) => GamesSettings) => void;
}): ReactElement {
  const g = linesOf(game, settings);
  return (
    <div className="card gm-lines">
      <div className="row gm-lines-head">
        <h3 className="grow panel-title">What it says in chat</h3>
        <span className="small muted">Start from</span>
        {game === "heist" ? (
          <select
            className="select gm-set"
            aria-label="Ready-made lines"
            value={settings.heist.set}
            disabled={disabled}
            onChange={(e) => {
              const set = e.currentTarget.value as HeistSet;
              onSet((x) => ({ ...x, heist: { ...x.heist, set } }));
            }}
          >
            {HEIST_SETS.map((set) => (
              <option key={set} value={set}>
                {HEIST_SET_NAMES[set]}
              </option>
            ))}
          </select>
        ) : game === "raffle" ? (
          <select
            className="select gm-set"
            aria-label="Ready-made lines"
            value={settings.raffle.set}
            disabled={disabled}
            onChange={(e) => {
              const set = e.currentTarget.value as RaffleSet;
              onSet((x) => ({ ...x, raffle: { ...x.raffle, set } }));
            }}
          >
            {RAFFLE_SETS.map((set) => (
              <option key={set} value={set}>
                {RAFFLE_SET_NAMES[set]}
              </option>
            ))}
          </select>
        ) : (
          <select className="select gm-set" aria-label="Ready-made lines" value="one" disabled={disabled} onChange={() => undefined}>
            <option value="one">{game === "slots" ? "Slots" : "A duel"}</option>
          </select>
        )}
      </div>
      {g.lines.map((line) => (
        <GameLine
          key={`${game}-${line}`}
          game={game}
          line={line}
          label={withName(g.labels[line]!, currency)}
          ready={g.ready[line]!}
          kept={g.kept[line]}
          words={g.words[line]!}
          help={game === "raffle" ? RAFFLE_WORD_HELP : undefined}
          disabled={disabled}
          saveGames={saveGames}
        />
      ))}
      <p className="small dim gm-lines-foot">
        Each line can be up to {POINTS_LIMITS.line} characters; Twitch cuts longer messages. Replies come from your own Twitch account, like every command's.
      </p>
    </div>
  );
}

function GameLine({
  game,
  line,
  label,
  ready,
  kept,
  words,
  help,
  disabled,
  saveGames,
}: {
  game: GameName;
  line: string;
  label: string;
  ready: string;
  kept: string | undefined;
  words: readonly string[];
  help?: Readonly<Record<string, string>>;
  disabled: boolean;
  saveGames: SaveGames;
}): ReactElement {
  const box = useSavedText(
    kept ?? ready,
    (text) =>
      saveGames((x) => {
        const lines: Record<string, string> = { ...x[game].lines };
        // Only lines that differ from the ready-made one are kept, so "Start from" swaps the rest.
        if (text === ready) delete lines[line];
        else lines[line] = text;
        return { ...x, [game]: { ...x[game], lines } };
      }),
    `the line "${label}"`,
  );
  return (
    <LineBox
      label={label}
      value={box.value}
      ready={ready}
      words={words}
      help={help}
      error={box.error}
      disabled={disabled}
      onChange={box.set}
      onFocus={box.bind.onFocus}
      onBlur={box.bind.onBlur}
    />
  );
}
