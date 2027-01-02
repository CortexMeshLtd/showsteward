/**
 * The raid drawer (dashboard.html: D-11, D-12, Favourites, "Raids you sent" and D-13), opened from the Chat
 * panel's Raid button. The Core reads Twitch (`raids.suggestions`, `raids.search`) and keeps the raid in
 * progress, the favourites and the raids sent (`raids.state`); this draws them and filters the lists as you type.
 *
 * Raid asks first ("Raid BlockByBlockBea?"), with X-03's question before it when Twitch's raids permission is
 * missing. Once Twitch takes the raid, the target's channel opens in the browser and D-13's banner counts down.
 * "Raid now on Twitch" opens the streamer's own Twitch chat: Twitch has no API to skip the countdown, and the
 * banner says so in one line (UX-045). Raid is off while the channel is known not to be live: Twitch only raids from
 * a live channel. While a raid counts down the Chat panel's Raid button says so, and opens this drawer on the banner.
 *
 * D-52 (decision record 64): a mod's raid suggestion opens this drawer on its channel (`ask`), asking "Raid
 * BlockByBlockBea?" at once; Suggestions starts with "From your mods"; a raid on a suggested channel tells its mods.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import type { RaidChannel, RaidList, RaidSearchResult, RaidSuggestions, TwitchAuthState, TwitchUserRef } from "@showsteward/protocol";
import { Banner, Button, Drawer, Icon, Segmented, useConfirm, useToaster, spell, spelt } from "@showsteward/ui";
import { useBridge, useTopic } from "../bridge.js";
import { initial } from "../chat/chat-people.js";
import { errorWords, usePermissionAsk } from "../connections/twitch-shared.js";
import { useNow } from "../connections/use-now.js";
import { FromYourMods, tellRaided, type RaidAsk } from "../modview-dash/raid-suggestions.js";
import { cardChips, cardLine, countdown, matchesFilter, meLine, raidBannerTitle, RAID_NOW_NOTE, sentLine, sentRows, similarHeading } from "./raid-format.js";

const TABS = ["Suggestions", "Search results", "Favourites", "Raids you sent"] as const;
type Tab = 0 | 1 | 2 | 3;

const twitchPage = (login: string): string => `https://www.twitch.tv/${encodeURIComponent(login)}`;
/** Your own chat on Twitch, where the raid banner's Raid Now button is (as V1 opened it). */
const ownChat = (login: string): string => `https://www.twitch.tv/popout/${encodeURIComponent(login)}/chat?popout=`;

function tone(name: string): number {
  let sum = 0;
  for (const ch of name.toLowerCase()) sum += ch.codePointAt(0)!;
  return sum % 6;
}

function Avatar({ name }: { name: string }): ReactElement {
  return (
    <span className="chat-avatar sm" data-tone={tone(name)} aria-hidden="true">
      {initial(name)}
    </span>
  );
}

/**
 * The stream's preview, asked of the Core (`raids.preview`), which fetches it from Twitch's picture server,
 * because the window loads nothing from the internet. A colour of the channel's own shows until it comes, or
 * when there is none. Asked again when the drawer lists the card again, so it follows Twitch's new previews.
 */
function Preview({ c }: { c: RaidChannel }): ReactElement {
  const bridge = useBridge();
  const [picture, setPicture] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    bridge.request("raids.preview", { id: c.id }).then(
      (result) => {
        if (live) setPicture(result.picture);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [bridge, c]);
  return (
    <div className="thumb" data-tone={tone(c.login)} aria-hidden="true">
      {picture && <img src={picture} alt="" />}
    </div>
  );
}

interface CardActions {
  /** Why Raid can't be pressed now; null when it can. */
  raidOff: string | null;
  favourite: (c: TwitchUserRef) => boolean;
  onRaid: (c: RaidChannel) => void;
  onStar: (c: TwitchUserRef, on: boolean) => void;
}

function Star({ who, on, onStar }: { who: TwitchUserRef; on: boolean; onStar: CardActions["onStar"] }): ReactElement {
  const words = on ? spelt`Take ${who.name} out of your favourites` : spelt`Add ${who.name} to your favourites`;
  return (
    <button
      type="button"
      className="btn ghost icon sm raid-star"
      aria-pressed={on}
      aria-label={words}
      title={spell("Favourite")}
      onClick={() => onStar(who, !on)}
    >
      <Icon name="star" size="sm" />
    </button>
  );
}

function Card({ c, now, primary, tags, act }: { c: RaidChannel; now: number; primary: boolean; tags: boolean; act: CardActions }): ReactElement {
  const who = { id: c.id, login: c.login, name: c.name };
  return (
    <li className="raid-card" data-channel={c.login}>
      <Preview c={c} />
      <div className="grow raid-card-text">
        <div className="row">
          <Avatar name={c.name} />
          <b className="truncate">{c.name}</b>
          {cardChips(c).map((chip) => (
            <span key={chip.label} className={chip.tone ? `chip ${chip.tone}` : "chip"} title={chip.title}>
              {chip.label}
            </span>
          ))}
        </div>
        {c.title && <div className="small muted truncate raid-card-title">{c.title}</div>}
        <div className="small dim">{cardLine(c, now, tags)}</div>
      </div>
      <div className="col raid-card-side">
        <button
          type="button"
          className={primary ? "btn sm primary" : "btn sm"}
          disabled={act.raidOff !== null}
          title={act.raidOff ?? undefined}
          aria-label={`Raid ${c.name}`}
          onClick={() => act.onRaid(c)}
        >
          Raid
        </button>
        <Star who={who} on={act.favourite(who)} onStar={act.onStar} />
      </div>
    </li>
  );
}

function Cards({
  list,
  now,
  firstPrimary,
  tags,
  act,
}: {
  list: readonly RaidChannel[];
  now: number;
  firstPrimary: boolean;
  tags: boolean;
  act: CardActions;
}): ReactElement {
  return (
    <ul className="raid-cards">
      {list.map((c, i) => (
        <Card key={c.id} c={c} now={now} primary={firstPrimary && i === 0} tags={tags} act={act} />
      ))}
    </ul>
  );
}

/** A list Twitch didn't give: its reason, with Allow on Twitch for a missing permission (X-03). */
function ListProblem({ list, title, onAllow }: { list: Extract<RaidList, { ok: false }>; title: string; onAllow: () => void }): ReactElement {
  return (
    <Banner
      tone="warn"
      title={title}
      text={list.reason}
      asWritten
      actions={list.feature ? <Button size="sm" label="Allow on Twitch" icon="external" onClick={onAllow} /> : undefined}
    />
  );
}

export interface RaidDrawerProps {
  auth: TwitchAuthState | null;
  /** Opened from the Raid button while a raid counts down (UX-045): the keyboard starts on the countdown. */
  atCountdown?: boolean;
  onClose: () => void;
  fallbackFocus: () => HTMLElement | null;
  /** D-52: opened from a mod's raid suggestion, on its channel: asks "Raid <name>?" as it opens. */
  ask?: RaidAsk | null;
}

export function RaidDrawer({ auth, atCountdown = false, onClose, fallbackFocus, ask = null }: RaidDrawerProps): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [confirm, confirmDialog] = useConfirm();
  const [needs, askDialog] = usePermissionAsk(auth);
  const raids = useTopic("raids.state");
  const stream = useTopic("stream.live");
  const modView = useTopic("modView.state");
  const [tab, setTab] = useState<Tab>(0);
  const [typed, setTyped] = useState("");
  const [lists, setLists] = useState<RaidSuggestions | null>(null);
  const [loading, setLoading] = useState(false);
  const [found, setFound] = useState<RaidSearchResult | null>(null);
  const [searching, setSearching] = useState(false);
  const [starting, setStarting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  /** The channel whose page this drawer opened when its raid started. */
  const [opened, setOpened] = useState<string | null>(null);
  const asked = useRef(0);
  const searchAsked = useRef(0);
  const raid = raids?.raid ?? null;
  const now = useNow(raid ? 1_000 : 30_000);
  const own = auth?.broadcaster.status === "signed-in" ? (auth.broadcaster.account?.login ?? null) : null;
  const banner = useRef<HTMLDivElement>(null);
  const toBanner = useRef(atCountdown);
  // Once the countdown is drawn (this drawer hears raids.state a moment after it opens), and while the keyboard is
  // still where the drawer put it, on its title: not if the streamer has moved on.
  const counting = raid !== null;
  useLayoutEffect(() => {
    const at = banner.current;
    if (!toBanner.current || !at) return;
    toBanner.current = false;
    if (at.closest("aside")?.contains(document.activeElement)) at.focus({ preventScroll: true });
  }, [counting]);

  const load = useCallback(async (): Promise<void> => {
    const mine = ++asked.current;
    setLoading(true);
    let answer: RaidSuggestions;
    try {
      answer = await bridge.request("raids.suggestions", {});
    } catch (err) {
      answer = { ok: false, reason: errorWords(err), feature: null };
    }
    if (mine !== asked.current) return;
    setLists(answer);
    setLoading(false);
  }, [bridge]);

  const search = useCallback(
    async (query: string): Promise<void> => {
      const words = query.trim();
      setTab(1);
      if (!words) return;
      const mine = ++searchAsked.current;
      setSearching(true);
      let answer: RaidSearchResult;
      try {
        answer = await bridge.request("raids.search", { query: words });
      } catch (err) {
        answer = { ok: false, reason: errorWords(err), feature: null };
      }
      if (mine !== searchAsked.current) return;
      setFound(answer);
      setSearching(false);
    },
    [bridge],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const allow = (): void =>
    void needs("raids").then((granted) => {
      if (granted) void load();
    });

  const me = lists?.ok ? lists.me : null;
  // Twitch raids only from a live channel. Not knowing is left to Twitch, which says so in plain words.
  const notLive = stream?.live === false || (me !== null && !me.live && stream?.live !== true);
  const raidOff = raid
    ? "A raid is already counting down. Cancel it first."
    : notLive
      ? "Twitch only lets you raid while you are live."
      : starting
        ? "Starting the raid…"
        : null;
  const favourites = raids?.favourites ?? [];
  const isFavourite = (c: TwitchUserRef): boolean => favourites.some((f) => f.id === c.id);

  const star = (c: TwitchUserRef, on: boolean): void => {
    bridge.request("raids.favourite", { channel: c, on }).then(
      () => toaster.show({ kind: "done", title: on ? spelt`${c.name} is a favourite` : spelt`${c.name} is no longer a favourite` }),
      (err: unknown) => toaster.show({ kind: "problem", title: spell("Favourites not changed"), text: errorWords(err) }),
    );
  };

  const start = async (c: Pick<RaidChannel, "login" | "name">): Promise<void> => {
    const viewers = me?.live && me.viewers !== null ? `Your ${me.viewers.toLocaleString("en-GB")} ${me.viewers === 1 ? "viewer" : "viewers"}` : "Your viewers";
    const yes = await confirm({
      title: `Raid ${c.name}?`,
      body: `${viewers} will be sent to their channel after Twitch's countdown (up to 90 seconds). You can cancel during the countdown.`,
      confirmLabel: "Start raid",
      cancelLabel: "Cancel",
      tone: "primary",
    });
    if (!yes || !(await needs("raids"))) return;
    setStarting(true);
    try {
      const result = await bridge.request("raids.start", { channel: c.login });
      // D-52: the mods who suggested this channel hear that it was raided.
      tellRaided(bridge, modView, c.login);
      // Their channel, so the streamer can follow their viewers in (V1 did the same).
      window.open(twitchPage(result.to.login), "_blank", "noopener");
      setOpened(result.to.id);
    } catch (err) {
      toaster.show({ kind: "problem", title: `The raid on ${c.name} did not start`, text: errorWords(err) });
    } finally {
      setStarting(false);
    }
  };

  const cancel = async (): Promise<void> => {
    setCancelling(true);
    try {
      await bridge.request("raids.cancel", {});
      toaster.show({ kind: "done", title: spell("Raid cancelled") });
    } catch (err) {
      toaster.show({ kind: "problem", title: spell("The raid was not cancelled"), text: errorWords(err) });
    } finally {
      setCancelling(false);
    }
  };

  // D-52: opened from a suggestion, the raid box asks about its channel once.
  const asking = useRef(ask);
  useEffect(() => {
    const first = asking.current;
    asking.current = null;
    if (first) void start(first);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- asked once, as the drawer opens on the suggestion
  }, []);

  const act: CardActions = { raidOff, favourite: isFavourite, onRaid: (c) => void start(c), onStar: star };
  const filter = (list: RaidList): RaidChannel[] => (list.ok ? list.channels.filter((c) => matchesFilter(c, typed)) : []);
  const nothingMatches = (shown: number, total: number): ReactNode =>
    total > 0 && shown === 0 ? <p className="small muted">{`Nothing here matches "${typed.trim()}". Search Twitch to look further.`}</p> : null;

  let body: ReactNode;
  if (!lists) {
    body = <p className="small muted">Asking Twitch who is live…</p>;
  } else if (!lists.ok) {
    body = <ListProblem list={lists} title="Twitch did not give the suggestions" onAllow={allow} />;
  } else if (tab === 0) {
    const following = filter(lists.following);
    const similar = filter(lists.similar);
    const followTotal = lists.following.ok ? lists.following.channels.length : 0;
    body = (
      <div className="col raid-panel" id="raid-lists">
        <h4>{lists.following.ok ? `Following · ${lists.following.channels.length} live` : "Following"}</h4>
        {!lists.following.ok ? (
          <ListProblem list={lists.following} title="Twitch did not list the channels you follow" onAllow={allow} />
        ) : followTotal === 0 ? (
          <p className="small muted">None of the channels you follow are live right now.</p>
        ) : (
          <>
            <Cards list={following} now={now} firstPrimary tags act={act} />
            {nothingMatches(following.length, followTotal)}
          </>
        )}
        <h4>{similarHeading(lists.me)}</h4>
        {!lists.similar.ok ? (
          <ListProblem list={lists.similar} title="Twitch did not list similar streams" onAllow={allow} />
        ) : !lists.me.game ? (
          <p className="small muted">Set a category for your stream, and streams in it show here.</p>
        ) : lists.similar.channels.length === 0 ? (
          <p className="small muted">No other streams in your category and language are live right now.</p>
        ) : (
          <>
            <p className="small muted">Closest to your size first. Raids usually land best on channels your size or smaller.</p>
            <Cards list={similar} now={now} firstPrimary={followTotal === 0} tags={false} act={act} />
            {nothingMatches(similar.length, lists.similar.channels.length)}
          </>
        )}
      </div>
    );
  } else if (tab === 1) {
    const words = found?.ok ? found.query : typed.trim();
    body = (
      <div className="col raid-panel" id="raid-search">
        {searching && <p className="small muted">Searching Twitch…</p>}
        {!found ? (
          !searching && <p className="small muted">Type a channel or a game above, then choose Search Twitch.</p>
        ) : !found.ok ? (
          <ListProblem list={found} title="Twitch did not search" onAllow={allow} />
        ) : (
          <>
            <h4>{`Search results for "${words}"`}</h4>
            <Cards list={found.channels} now={now} firstPrimary={false} tags={false} act={act} />
            <div className="empty raid-count">
              <span className="small">{`Only live channels are shown. ${found.channels.length} ${found.channels.length === 1 ? "result" : "results"}.`}</span>
            </div>
          </>
        )}
      </div>
    );
  } else if (tab === 2) {
    // One made a favourite since the lists were read is live too, when any of them has it.
    const listed = lists.favourites.ok ? lists.favourites.channels : [];
    const others = [lists.following, lists.similar, lists.history, found].flatMap((list) => (list?.ok ? list.channels : []));
    const added = new Map(others.filter((c) => isFavourite(c) && !listed.some(({ id }) => id === c.id)).map((c) => [c.id, c]));
    const favsLive = [...listed, ...added.values()];
    const liveFavs = favsLive.filter((c) => matchesFilter(c, typed));
    body =
      favourites.length === 0 ? (
        <div className="empty" id="raid-favourites">
          <Icon name="star" size="xl" />
          <b>{spell("No favourites yet")}</b>
          <p>Star a channel and it will appear here whenever it&apos;s live.</p>
        </div>
      ) : (
        <div className="col raid-panel" id="raid-favourites">
          {!lists.favourites.ok ? (
            <ListProblem list={lists.favourites} title={spell("Twitch did not say which favourites are live")} onAllow={allow} />
          ) : favsLive.length === 0 ? (
            <p className="small muted">
              {favourites.length === 1
                ? spell("Your favourite isn't live right now.")
                : `None of your ${favourites.length} ${spell("favourites are")} live right now.`}
            </p>
          ) : (
            <>
              <Cards list={liveFavs} now={now} firstPrimary={false} tags act={act} />
              {nothingMatches(liveFavs.length, favsLive.length)}
            </>
          )}
        </div>
      );
  } else {
    const rows = sentRows(raids?.history ?? []).filter((r) => matchesFilter({ login: r.last.to.login, name: r.last.to.name, game: r.last.game }, typed));
    const liveNow = lists.history.ok ? lists.history.channels : [];
    body = (
      <div className="col raid-panel" id="raid-history">
        <h4>Raids you sent</h4>
        <p className="small muted">Newest first, kept for your last 50 raids. A channel that is live now can be raided again from here.</p>
        {!lists.history.ok && <ListProblem list={lists.history} title="Twitch did not say which of them are live" onAllow={allow} />}
        {rows.length === 0 ? (
          <div className="empty raid-count">
            <span className="small">
              {(raids?.history.length ?? 0) === 0 ? "Raids you send show here, newest first." : `Nothing here matches "${typed.trim()}".`}
            </span>
          </div>
        ) : (
          <ul className="raid-cards">
            {rows.map(({ last, times }) => {
              const live = liveNow.find((c) => c.id === last.to.id);
              return (
                <li key={last.to.id} className="raid-card" data-channel={last.to.login}>
                  <div className="grow raid-card-text">
                    <div className="row">
                      <Avatar name={last.to.name} />
                      <b className="truncate">{last.to.name}</b>
                      {live && <span className="chip good">Live now</span>}
                      {times > 1 && <span className="chip">{`Raided ${times} times`}</span>}
                      {last.outcome === "cancelled" && <span className="chip warn">{spell("Cancelled")}</span>}
                    </div>
                    <div className="small dim raid-sent-line">{sentLine(last, now)}</div>
                  </div>
                  <div className="col raid-card-side">
                    {live && (
                      <button
                        type="button"
                        className="btn sm"
                        disabled={raidOff !== null}
                        title={raidOff ?? undefined}
                        aria-label={`Raid ${live.name}`}
                        onClick={() => void start(live)}
                      >
                        Raid
                      </button>
                    )}
                    <Star who={last.to} on={isFavourite(last.to)} onStar={star} />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  }

  const left = raid ? countdown(raid.endsAt, now) : "";
  return (
    <>
      <Drawer
        title="Raid"
        id="raid"
        wide
        onClose={onClose}
        fallbackFocus={fallbackFocus}
        aside={<span className="muted small truncate raid-me">{meLine(me)}</span>}
        actions={
          <button
            type="button"
            className="btn ghost icon sm"
            aria-label="Refresh"
            title="Refresh"
            disabled={loading}
            onClick={() => {
              void load();
              if (tab === 1 && found?.ok) void search(found.query);
            }}
          >
            <Icon name="refresh" size="sm" />
          </button>
        }
      >
        {raid && (
          <div ref={banner} className="banner raid-progress" role="status" id="raid-progress" tabIndex={-1}>
            <Icon name="send" />
            <div className="grow">
              <b>
                {raidBannerTitle(raid.to.name, left)}
                {left !== "0:00" && (
                  <>
                    {" "}
                    <span className="num">{left}</span>
                  </>
                )}
              </b>
              <span>{RAID_NOW_NOTE}</span>
              <div className="row raid-progress-buttons">
                <Button
                  size="sm"
                  variant="primary"
                  icon="external"
                  label="Raid now on Twitch"
                  disabled={!own}
                  onClick={() => own && window.open(ownChat(own), "_blank", "noopener")}
                />
                {opened !== raid.to.id && (
                  <Button size="sm" icon="external" label="Open their channel" onClick={() => window.open(twitchPage(raid.to.login), "_blank", "noopener")} />
                )}
                <Button size="sm" variant="danger" label="Cancel raid" busy={cancelling} onClick={() => void cancel()} />
              </div>
            </div>
          </div>
        )}
        {notLive && !raid && (
          <Banner
            tone="warn"
            icon="clock"
            title="You are not live"
            text="Twitch only lets you raid while you are live. The suggestions are here so you can plan one."
          />
        )}
        <form
          className="row raid-find"
          onSubmit={(event) => {
            event.preventDefault();
            void search(typed);
          }}
        >
          <div className="search grow">
            <Icon name="search" size="sm" />
            <input
              className="input"
              id="raid-q"
              placeholder="Filter the lists, or search all of Twitch"
              aria-label="Filter the lists, or search all of Twitch"
              maxLength={100}
              value={typed}
              onChange={(event) => setTyped(event.currentTarget.value)}
            />
          </div>
          <Button type="submit" label="Search Twitch" busy={searching} disabled={!typed.trim()} />
        </form>
        <div className="row">
          <Segmented label="Raid lists" options={TABS.map((label) => ({ label }))} value={tab} onChange={(i) => setTab(i as Tab)} />
        </div>
        {loading && lists && <p className="small muted raid-loading">Asking Twitch again…</p>}
        {tab === 0 && <FromYourMods raidOff={raidOff} onRaid={(c) => void start(c)} />}
        {body}
      </Drawer>
      {confirmDialog}
      {askDialog}
    </>
  );
}
