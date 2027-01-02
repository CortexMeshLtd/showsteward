/**
 * D-09's "With you" part of a person's card (decision record 63; the note from D-48): what ShowSteward keeps on
 * them (first seen, last here, watch time, messages), the streamer's roles with Add a role, and the streamer's
 * note, which saves as it is typed (shell/saved-text.ts) and shows in every window, and under it the notes mods wrote
 * from the mod view (decision record 64, mod-notes.tsx). Only on this PC. A role given
 * or taken saves at once; the card shows it once the Core has said so, and shows what it said when it refused.
 *
 * - `RegularSection` goes in the chat's card (D-09, chat-tools.tsx UserDrawer). Never for the streamer, nor for
 *   another channel's viewer in shared chat: nothing is kept on them.
 * - `RegularDrawer` is the card where there is no chat panel: the Studio's Viewers page (S-46), and
 *   Activity's "Open" when the dashboard has no chat.
 * - Activity's "Open" asks `openPersonCard`: the chat panel, while it is there, opens its own card.
 * - Above "With you", while Patreon or Fourthwall is connected: the Supporter part (decision record 65, supporter-link.tsx).
 * - After the roles: the giveaways they won and how many they entered (D-09-won, decision 68), in Viewers (S-46) too.
 */
import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import { REGULARS_LIMITS, type GiveawayViewer, type OwnRole, type RegularPerson, type RegularWho } from "@showsteward/protocol";
import { Drawer, Icon, Popover } from "@showsteward/ui";
import { useBridge, useTopic } from "../bridge.js";
import { wonTile } from "../giveaways-panel/giveaway-panel-format.js";
import { useSavedText } from "../shell/saved-text.js";
import { ModNotesPart } from "./mod-notes.js";
import { firstSeenTile, lastHereTile, messagesTile, watchTile, type Tile } from "./regulars-format.js";
import { NO_ANSWER, RoleDialog, RoleDot, RoleTicks, useGiveRole } from "./roles.js";
import { SupporterLink } from "./supporter-link.js";
import { whyNot } from "../shell/why-not.js";

// ---------- who opens a card ----------

const hosts: ((who: RegularWho) => void)[] = [];

/** Opens the person's card where one is drawn (the chat panel). False when nothing here draws one. */
export function openPersonCard(who: RegularWho): boolean {
  const host = hosts.at(-1);
  if (!host) return false;
  host(who);
  return true;
}

/** While this component is shown, `openPersonCard` opens its card. */
export function usePersonCardHost(open: (who: RegularWho) => void): void {
  const latest = useRef(open);
  latest.current = open;
  useEffect(() => {
    const host = (who: RegularWho): void => latest.current(who);
    hosts.push(host);
    return () => void hosts.splice(hosts.indexOf(host), 1);
  }, []);
}

// ---------- the card's part ----------

/**
 * The Core's record of one person, read again whenever anybody changes. `undefined` until the first answer.
 * `gave` puts a role the Core has just given or taken on what is shown, until the next read has it.
 */
function usePerson(id: string): { person: RegularPerson | null | undefined; failed: boolean; gave: (role: string, has: boolean) => void } {
  const bridge = useBridge();
  const version = useTopic("regulars.state")?.version ?? -1;
  const [person, setPerson] = useState<RegularPerson | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    bridge.request("regulars.person", { id }).then(
      (answer) => {
        if (!current) return;
        setPerson(answer.person);
        setFailed(false);
      },
      // What was shown stays: a failed read never takes the note away.
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [bridge, id, version]);
  const gave = (role: string, has: boolean): void =>
    setPerson((p) => (p ? { ...p, roles: has ? (p.roles.includes(role) ? p.roles : [...p.roles, role]) : p.roles.filter((r) => r !== role) } : p));
  return { person, failed, gave };
}

function TileBox({ label, tile }: { label: string; tile: Tile }): ReactElement {
  return (
    <div className="tile">
      <span>{label}</span>
      <b>{tile.value}</b>
      {tile.note && <small>{tile.note}</small>}
    </div>
  );
}

export function RegularSection({ who, focusNote = false, now = Date.now() }: { who: RegularWho; focusNote?: boolean; now?: number }): ReactElement {
  const bridge = useBridge();
  const state = useTopic("regulars.state");
  const { person, failed, gave } = usePerson(who.id);
  const give = useGiveRole();
  const [roleProblem, setRoleProblem] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  const addId = useId();
  const noteId = useId();
  const area = useRef<HTMLTextAreaElement>(null);
  const box = useSavedText(
    person?.note ?? "",
    async (note) => {
      try {
        const answer = await bridge.request("regulars.setNote", { who, note });
        return answer.ok ? null : answer.reason;
      } catch (err) {
        return whyNot(err, NO_ANSWER);
      }
    },
    `your note on ${who.name || who.login}`,
  );
  const loaded = person !== undefined;
  const rehearsal = state?.rehearsal === true;
  const signedOut = state !== null && !state.channel;
  useEffect(() => {
    if (focusNote && loaded) area.current?.focus();
  }, [focusNote, loaded]);

  const first = person ? firstSeenTile(person, now) : null;
  const roles = state?.roles ?? [];
  const has = person?.roles ?? [];
  const theirs = roles.filter((r) => has.includes(r.id));
  const label = who.name || who.login;

  // One role given or taken at a time, as the Core answers (lesson 1).
  const toggle = (role: string, on: boolean): void => {
    setRoleProblem(null);
    void give(who, role, on).then((problem) => {
      if (problem) setRoleProblem(problem);
      else gave(role, on);
    });
  };
  const made = (role: OwnRole | null): void => {
    setMaking(false);
    if (role) toggle(role.id, true);
  };

  return (
    <div className="col rg-card">
      <SupporterLink who={who} />
      <h4 className="vw-with">
        With you <span className="small muted">· stored locally on this PC, and we have no access to it</span>
      </h4>
      {person && first && (
        <div className="chat-tiles rg-tiles">
          <TileBox label="First seen" tile={first} />
          <TileBox label="Last here" tile={lastHereTile(person, now)} />
          <TileBox label="Watch time" tile={watchTile(person)} />
          <TileBox label="Messages" tile={messagesTile(person)} />
        </div>
      )}
      {(person === null || (person && !first)) && <p className="small muted">ShowSteward hasn't seen them in your chat yet.</p>}
      {!loaded && failed && <p className="small muted">{NO_ANSWER}</p>}
      {loaded && (
        <div className="col vw-card-roles">
          <span className="label">Your roles</span>
          <div className="row wrap vw-role-row">
            {theirs.length === 0 && <span className="small muted">None</span>}
            {theirs.map((r) => (
              <span key={r.id} className="chip vw-chip">
                <RoleDot colour={r.colour} />
                {r.name}
                <button
                  type="button"
                  className="cmd-chip-x hit"
                  aria-label={`Take ${r.name} off`}
                  title={`Take ${r.name} off`}
                  onClick={() => toggle(r.id, false)}
                >
                  <Icon name="x" size="sm" />
                </button>
              </span>
            ))}
            <Popover
              id={`${addId}-add`}
              trigger={
                <>
                  <Icon name="plus" size="sm" /> Add a role
                </>
              }
              triggerClass="btn ghost sm"
              triggerLabel="Add a role"
              label={`Roles for ${label}`}
              className="vw-ticks"
              align="left"
            >
              {(close) => (
                <RoleTicks
                  roles={roles}
                  has={has}
                  onToggle={toggle}
                  onNew={() => {
                    close();
                    setMaking(true);
                  }}
                />
              )}
            </Popover>
          </div>
          {roleProblem && (
            <span className="small rg-error" role="alert">
              {roleProblem}
            </span>
          )}
        </div>
      )}
      {making && <RoleDialog roles={roles} onDone={made} />}
      {/* D-09-won (decision 68): the giveaways they won and how many they entered, after their roles. */}
      <GiveawaysWon viewerId={who.id} now={now} />
      <div className="col rg-note">
        <label className="label" htmlFor={noteId}>
          Your note
        </label>
        <textarea
          id={noteId}
          ref={area}
          className="input"
          placeholder="Something to remember about them"
          maxLength={REGULARS_LIMITS.note}
          readOnly={!loaded || rehearsal || signedOut}
          value={box.value}
          onChange={box.bind.onChange}
          onFocus={box.bind.onFocus}
          onBlur={box.bind.onBlur}
        />
        {box.error ? (
          <span className="small rg-error" role="alert">
            {box.error}
          </span>
        ) : rehearsal ? (
          <span className="small muted">Nothing is kept during a rehearsal, notes included.</span>
        ) : signedOut ? (
          <span className="small muted">Sign in to Twitch first: your notes go with your channel.</span>
        ) : (
          // D-48: the line is under a written note; an empty box has none.
          box.value.trim() !== "" && <span className="small muted">Stored locally on this PC, and we have no access to it. Never on stream.</span>
        )}
      </div>
      {/* D-09-mods and S-46-mods (decision record 64): each mod's own note, under yours, never as yours. */}
      {person && <ModNotesPart viewerId={who.id} notes={person.modNotes} now={now} />}
    </div>
  );
}

/**
 * D-09-won and S-46: "Won: Elden Ring key (Steam), 22 Dec", the rest of their wins and how many giveaways they entered;
 * "Entered 3 giveaways" alone for somebody who never won; nothing for somebody who never entered. Read from
 * `giveaways.viewer`, and again whenever History changes. A failed read shows nothing rather than "never entered".
 */
function GiveawaysWon({ viewerId, now }: { viewerId: string; now: number }): ReactElement | null {
  const bridge = useBridge();
  const giveaways = useTopic("giveaways.state");
  const newest = giveaways?.history[0];
  const changed = `${giveaways?.historyCount ?? -1}|${newest?.run ?? ""}|${newest?.outcome ?? ""}|${newest?.winners.length ?? 0}`;
  const [viewer, setViewer] = useState<GiveawayViewer | null>(null);
  useEffect(() => {
    let current = true;
    bridge.request("giveaways.viewer", { userId: viewerId }).then(
      (answer) => current && setViewer(answer),
      () => undefined, // what was shown stays
    );
    return () => {
      current = false;
    };
  }, [bridge, viewerId, changed]);
  const tile = wonTile(viewer, now);
  if (!tile) return null;
  return (
    <div className="tile rg-won">
      <Icon name="gift" size="lg" className="rg-won-icon" />
      <div className="grow">
        <span>{tile.label}</span>
        <b>{tile.value}</b>
        {tile.note && <small>{tile.note}</small>}
      </div>
    </div>
  );
}

/** The card on its own, where there is no chat panel to open one. */
export function RegularDrawer({
  who,
  focusNote = false,
  onClose,
  fallbackFocus,
}: {
  who: RegularWho;
  focusNote?: boolean;
  onClose: () => void;
  fallbackFocus?: () => HTMLElement | null;
}): ReactElement {
  return (
    <Drawer title={who.name || who.login} id="regular-card" onClose={onClose} {...(fallbackFocus ? { fallbackFocus } : {})}>
      <RegularSection key={who.id} who={who} focusNote={focusNote} />
    </Drawer>
  );
}
