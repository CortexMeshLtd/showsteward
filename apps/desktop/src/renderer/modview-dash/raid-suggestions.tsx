/**
 * D-52 (decision record 64): a mod's raid suggestion (MV-14). It never starts a raid.
 *
 * - The cards above the chat (the dashboard's middle column), newest first, at most three: Raid opens the usual raid
 *   box (the Raid drawer's "Raid BlockByBlockBea?") with that channel chosen, and the streamer confirms there; No thanks
 *   tells the mod (`modView.answerRaid` "not-now").
 * - "From your mods" at the top of the Raid drawer's Suggestions, each with the mod's name.
 * - A raid started on a suggested channel tells its mods ("raided").
 *
 * `openRaidBox` asks whichever chat panel is drawn to open its Raid drawer on a channel, as Activity's Open does.
 */
import { useEffect, useRef, useState, type ReactElement } from "react";
import type { ModRaidSuggestion, ModViewState } from "@showsteward/protocol";
import { Icon, useToaster } from "@showsteward/ui";
import type { ShowStewardBridge } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { answeredByRaid, channelTone, raidCards, raidLine, raidSuggestions, suggestsWords } from "./dash-format.js";

const NO_ANSWER = "ShowSteward's background service did not answer. Try again.";

/** The channel the raid box opens on. */
export interface RaidAsk {
  login: string;
  name: string;
}

// ---------- opening the raid box from elsewhere (Activity's Open) ----------

const hosts: ((ask: RaidAsk) => void)[] = [];

/** Opens the Raid drawer on this channel where a chat panel is drawn. False when none is. */
export function openRaidBox(ask: RaidAsk): boolean {
  const host = hosts.at(-1);
  if (!host) return false;
  host(ask);
  return true;
}

/** While this component is shown, `openRaidBox` opens its Raid drawer. */
export function useRaidBoxHost(open: (ask: RaidAsk) => void): void {
  const latest = useRef(open);
  latest.current = open;
  useEffect(() => {
    const host = (ask: RaidAsk): void => latest.current(ask);
    hosts.push(host);
    return () => void hosts.splice(hosts.indexOf(host), 1);
  }, []);
}

/** The suggestion an Activity line's Open is about, as the raid box needs it. */
export function suggestionAsk(state: ModViewState | null, suggestionId: string | null): RaidAsk | null {
  const s = state?.raidSuggestions.find((r) => r.id === suggestionId);
  return s ? { login: s.channel.login, name: s.channel.name || s.channel.login } : null;
}

/** After a raid on `login` started: each suggestion of it is answered "raided", so its mods hear. */
export function tellRaided(bridge: ShowStewardBridge, state: ModViewState | null, login: string): void {
  for (const s of answeredByRaid(raidSuggestions(state), login))
    void bridge.request("modView.answerRaid", { suggestionId: s.id, answer: "raided" }).catch(() => undefined);
}

function Thumb({ login }: { login: string }): ReactElement {
  return <div className="thumb mvd-thumb" data-tone={channelTone(login)} aria-hidden="true" />;
}

// ---------- the cards above the chat ----------

export function RaidSuggestionCards({ onRaid }: { onRaid: (ask: RaidAsk) => void }): ReactElement | null {
  const bridge = useBridge();
  const toaster = useToaster();
  const state = useTopic("modView.state");
  /** Answered here, gone until the Core's state has it gone too. */
  const [gone, setGone] = useState<readonly string[]>([]);
  const cards = raidCards(state ? { ...state, raidSuggestions: state.raidSuggestions.filter((s) => !gone.includes(s.id)) } : null);
  if (cards.length === 0) return null;
  const noThanks = (s: ModRaidSuggestion): void => {
    const mod = s.by.name || s.by.login;
    setGone((g) => [...g, s.id]);
    bridge.request("modView.answerRaid", { suggestionId: s.id, answer: "not-now" }).then(
      (result) => {
        if (result.ok) return toaster.show({ kind: "done", title: `${mod} has been told: not this time` });
        setGone((g) => g.filter((id) => id !== s.id));
        toaster.show({ kind: "problem", title: `${mod} wasn't told`, text: result.message ?? NO_ANSWER });
      },
      () => {
        setGone((g) => g.filter((id) => id !== s.id));
        toaster.show({ kind: "problem", title: `${mod} wasn't told`, text: NO_ANSWER });
      },
    );
  };
  return (
    <ul className="mvd-raid-cards" aria-label="Raid suggestions from your mods">
      {cards.map((s) => {
        const name = s.channel.name || s.channel.login;
        return (
          <li key={s.id} className="mvd-sug">
            <Thumb login={s.channel.login} />
            <div className="grow mvd-sug-text">
              <div className="small mvd-by">
                <Icon name="shield" size="sm" /> {suggestsWords(s)}
              </div>
              <b className="truncate">{name}</b>
              <div className="small muted truncate">{raidLine(s)}</div>
            </div>
            <div className="col mvd-sug-side">
              <button type="button" className="btn sm primary" aria-label={`Raid ${name}`} onClick={() => onRaid({ login: s.channel.login, name })}>
                Raid
              </button>
              <button type="button" className="btn ghost sm" aria-label={`No thanks to raiding ${name}`} onClick={() => noThanks(s)}>
                No thanks
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

// ---------- the Raid drawer's "From your mods" ----------

export function FromYourMods({ raidOff, onRaid }: { raidOff: string | null; onRaid: (ask: RaidAsk) => void }): ReactElement | null {
  const state = useTopic("modView.state");
  const list = raidSuggestions(state);
  if (list.length === 0) return null;
  return (
    <>
      <h4>{`From your mods · ${list.length.toLocaleString("en-GB")}`}</h4>
      <ul className="raid-cards">
        {list.map((s) => {
          const name = s.channel.name || s.channel.login;
          return (
            <li key={s.id} className="raid-card" data-channel={s.channel.login}>
              <Thumb login={s.channel.login} />
              <div className="grow raid-card-text">
                <div className="row">
                  <span className="chat-avatar sm" data-tone={channelTone(s.channel.login)} aria-hidden="true">
                    {name.charAt(0).toUpperCase()}
                  </span>
                  <b className="truncate">{name}</b>
                </div>
                <div className="small mvd-by">{`${s.by.name || s.by.login} suggests`}</div>
                <div className="small dim">{raidLine(s)}</div>
              </div>
              <div className="col raid-card-side">
                <button
                  type="button"
                  className="btn sm primary"
                  disabled={raidOff !== null}
                  title={raidOff ?? undefined}
                  aria-label={`Raid ${name}`}
                  onClick={() => onRaid({ login: s.channel.login, name })}
                >
                  Raid
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
