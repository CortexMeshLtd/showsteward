/**
 * Recaps in the Studio (S-45; decision record 58): what happened in each stream, kept on this PC.
 * The list of past streams on the left, the one picked on the right. The settings for every recap are behind
 * Recap settings in the page's head; a recap's own dots hold only what acts on it (UX-129).
 * The Core makes and keeps the recaps (packages/core/src/recaps); this page only shows them.
 */
import { useEffect, useRef, useState, type ReactElement, type ReactNode, type RefObject } from "react";
import {
  RECAP_KEEP,
  RECAP_KEEP_WORDS,
  recapTooOld,
  type Recap,
  type RecapKeep,
  type RecapMoment,
  type RecapsResult,
  type RecapsState,
} from "@showsteward/protocol";
import { Banner, Button, buttonClass, EmptyState, Icon, MenuButton, PageHeader, SettingRow, Switch, useConfirm, useToaster, type Crumb } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { copyText } from "../app-pages/app-pages-data.js";
import { useBridge, useTopic } from "../bridge.js";
import { Popover } from "../shell/popover.js";
import { studioCrumbs } from "../studio/studio-routes.js";
import {
  canWatch,
  discordLine,
  entryLine,
  momentsNote,
  momentWords,
  partWords,
  readRecapsRoute,
  recapDay,
  recapRoute,
  recapShortDay,
  recapSubtitle,
  recapText,
  recapTiles,
  RECAPS_ROUTE,
  THANK_ICONS,
  THANK_SHOWN,
  thankWords,
} from "./recaps-format.js";

const INTRO = "What happened in each stream, stored locally on your PC, and we have no access to it. Nothing here is shown to viewers.";

export function RecapsScreen({ hash, connection }: { hash: string; connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const online = connection === "connected";
  const state = useTopic("recaps.state");
  const wanted = readRecapsRoute(hash);
  const id = state ? (state.recaps.find((r) => r.id === wanted)?.id ?? state.recaps[0]?.id ?? null) : null;

  // The recap shown, read again whenever the state changes (deleted, or Twitch has deleted its past stream).
  const [recap, setRecap] = useState<Recap | null>(null);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    if (!id || !online) return;
    let live = true;
    bridge.request("recaps.read", { id }).then(
      (result) => live && setRecap(result.recap),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [bridge, id, online, state, again]);

  // Looking at the recap that is ready is opening it: "Your recap is ready" goes.
  const readyId = state?.ready?.id ?? null;
  const shownId = recap?.id === id ? id : null;
  useEffect(() => {
    if (online && readyId && readyId === shownId) void bridge.request("recaps.seen", { id: readyId }).catch(() => undefined);
  }, [bridge, online, readyId, shownId]);

  const heading = useRef<HTMLHeadingElement>(null);
  if (!state)
    return (
      <section className="rcp" aria-labelledby="recaps-title">
        <Head title="Recaps" titleRef={heading} />
        <p className="muted">{online ? "Loading…" : "Your recaps show here once ShowSteward's background service is running."}</p>
      </section>
    );

  const shown = recap && recap.id === id ? recap : null;
  const now = Date.now();
  return (
    <section className="rcp" aria-labelledby="recaps-title">
      <Head
        crumbs={shown ? studioCrumbs("recaps", { label: recapDay(shown.startedAt, now) }) : undefined}
        title={shown ? recapDay(shown.startedAt, now) : "Recaps"}
        text={shown ? <>{[recapSubtitle(shown), discordLine(shown, state.sending.includes(shown.id), now)].filter(Boolean).join(" · ")}</> : INTRO}
        titleRef={heading}
        actions={<Actions state={state} recap={shown} online={online} onGone={() => heading.current?.focus()} />}
      />
      {state.newer && (
        <Banner
          tone="warn"
          title="Your recaps were saved by a newer ShowSteward"
          text="This version won't save over them, so new recaps aren't kept. Update ShowSteward to keep them."
        />
      )}
      {state.unreadable && (
        <Banner
          tone="warn"
          title="Your recaps couldn't be read"
          text="ShowSteward won't save over them, so new recaps aren't kept until it can read them. It keeps trying."
        />
      )}
      {state.recaps.length === 0 ? (
        <>
          {state.live && <p className="small muted">This stream's recap is made when it ends.</p>}
          <EmptyState
            icon="history"
            title="No recaps yet"
            text="When a stream ends, its recap is here: viewers, followers, subs, the moments chat went wild and who to thank."
          />
        </>
      ) : (
        <div className="rcp-body">
          <div className="col rcp-side">
            {state.live && <p className="small muted">This stream's recap is made when it ends.</p>}
            <nav className="card rcp-list" aria-label="Past streams">
              {state.recaps.map((entry) => (
                <a
                  key={entry.id}
                  className={entry.id === id ? "rcl on" : "rcl"}
                  href={recapRoute(entry.id)}
                  aria-current={entry.id === id ? "page" : undefined}
                >
                  <b>{recapShortDay(entry.startedAt, now)}</b>
                  <span>{entryLine(entry)}</span>
                </a>
              ))}
            </nav>
          </div>
          {shown ? <RecapBody recap={shown} online={online} onWatched={() => setAgain((n) => n + 1)} /> : <p className="muted">Loading…</p>}
        </div>
      )}
    </section>
  );
}

function Head({
  title,
  text = INTRO,
  titleRef,
  actions,
  crumbs,
}: {
  title: string;
  /** The stream's own title and category go in as an element, left as written. */
  text?: ReactNode;
  titleRef: RefObject<HTMLHeadingElement | null>;
  actions?: ReactElement;
  /** Only on one stream's recap: Your show › Recaps › its day. */
  crumbs?: readonly Crumb[];
}): ReactElement {
  return <PageHeader crumbs={crumbs} title={title} headingId="recaps-title" headingRef={titleRef} lead={text} actions={actions} />;
}

/** Says a change that didn't happen, in the Core's words. */
function useSay(): (result: RecapsResult | null, done?: string) => boolean {
  const toaster = useToaster();
  return (result, done) => {
    if (!result) {
      toaster.show({ kind: "problem", title: "ShowSteward didn't answer", text: "Try again in a moment." });
      return false;
    }
    if (!result.ok) {
      toaster.show({ kind: "problem", title: "That didn't work", text: result.reason });
      return false;
    }
    if (done) toaster.show({ kind: "done", title: done });
    return true;
  };
}

function Actions({ state, recap, online, onGone }: { state: RecapsState; recap: Recap | null; online: boolean; onGone: () => void }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const say = useSay();
  const [confirm, confirmDialog] = useConfirm();
  const [posting, setPosting] = useState(false);
  const ask = <T,>(run: () => Promise<T>): Promise<T | null> => run().catch(() => null);

  const copy = async (): Promise<void> => {
    if (!recap) return;
    const copied = await copyText(recapText(recap, Date.now()));
    toaster.show(copied ? { kind: "done", title: "Recap copied" } : { kind: "problem", title: "The recap couldn't be copied", text: "Try again in a moment." });
  };
  const sending = recap !== null && state.sending.includes(recap.id);
  const post = async (): Promise<void> => {
    if (!recap || posting || sending) return;
    // Posted already (by hand, or by itself with the recap's switch on): asked first, so it isn't posted twice by mistake.
    const again = recap.postedAt !== null;
    if (again) {
      const sure = await confirm({
        title: "Post this recap to Discord again?",
        body: `${discordLine(recap, false, Date.now())}. Your Discord channel gets it a second time.`,
        confirmLabel: "Post again",
        tone: "primary",
        icon: "send",
      });
      if (!sure) return;
    }
    setPosting(true);
    // On its way, not arrived: if Discord doesn't take it, Activity says so.
    say(await ask(() => bridge.request("recaps.postToDiscord", again ? { id: recap.id, again: true } : { id: recap.id })), "On its way to Discord");
    setPosting(false);
  };
  const save = async (patch: { wildMarker?: boolean; keep?: RecapKeep }): Promise<void> => {
    say(await ask(() => bridge.request("recaps.saveSettings", patch)));
  };
  const keep = async (to: RecapKeep): Promise<void> => {
    const older = state.recaps.filter((r) => recapTooOld(r, to, Date.now())).length;
    if (older > 0) {
      const sure = await confirm({
        title: `Delete ${older === 1 ? "1 recap" : `${older} recaps`} older than ${RECAP_KEEP_WORDS[to].toLowerCase()}?`,
        body: "They are deleted now and can't be brought back.",
        confirmLabel: "Delete",
        tone: "danger",
        icon: "trash",
      });
      if (!sure) return;
    }
    await save({ keep: to });
  };
  const remove = async (): Promise<void> => {
    if (!recap) return;
    const sure = await confirm({
      title: `Delete the recap of ${recapDay(recap.startedAt, Date.now())}?`,
      body: "It is deleted from this PC and can't be brought back. Your past stream on Twitch stays.",
      confirmLabel: "Delete",
      tone: "danger",
      icon: "trash",
    });
    if (!sure) return;
    if (say(await ask(() => bridge.request("recaps.remove", { id: recap.id })), "Recap deleted")) {
      window.location.hash = RECAPS_ROUTE;
      onGone();
    }
  };

  return (
    <>
      {recap && <Button label="Copy as text" variant="ghost" size="sm" onClick={() => void copy()} />}
      {recap && state.discord && (
        <Button
          label={sending ? "On its way to Discord" : recap.postedAt !== null ? "Post again" : "Post to Discord"}
          icon="send"
          size="sm"
          disabled={!online || posting || sending}
          onClick={() => void post()}
        />
      )}
      <Popover
        id="recaps-settings"
        trigger={
          <>
            <Icon name="settings" size="sm" /> Recap settings
          </>
        }
        triggerClass="btn ghost sm"
        triggerLabel="Recap settings"
        label="Recap settings"
        className="rcp-pop"
      >
        {() => (
          <div className="col rcp-settings">
            <SettingRow
              toggles
              title="Put a marker when chat goes wild"
              text="At most one in 5 minutes"
              control={(names) => <Switch {...names} on={state.settings.wildMarker} disabled={!online} onChange={(wildMarker) => void save({ wildMarker })} />}
            />
            <SettingRow
              title="Keep recaps for"
              control={(names) => (
                <select
                  id="recaps-keep"
                  className="select"
                  aria-labelledby={names["aria-labelledby"]}
                  value={state.settings.keep}
                  disabled={!online}
                  // The popover moves between its buttons with the arrow keys; here they pick.
                  onKeyDown={(event) => (event.key === "ArrowDown" || event.key === "ArrowUp") && event.stopPropagation()}
                  onChange={(event) => void keep(event.currentTarget.value as RecapKeep)}
                >
                  {RECAP_KEEP.map((k) => (
                    <option key={k} value={k}>
                      {RECAP_KEEP_WORDS[k]}
                    </option>
                  ))}
                </select>
              )}
            />
          </div>
        )}
      </Popover>
      {recap && (
        <MenuButton
          label={`More for the recap of ${recapDay(recap.startedAt, Date.now())}`}
          trigger={
            <button type="button" className="btn ghost icon" aria-label="More for this recap" title="Delete this recap">
              <Icon name="more" />
            </button>
          }
          items={() => [
            {
              label: "Delete this recap",
              icon: "trash",
              danger: true,
              later: online ? undefined : "ShowSteward's background service isn't running",
              onSelect: () => void remove(),
            },
          ]}
        />
      )}
      {confirmDialog}
    </>
  );
}

function RecapBody({ recap, online, onWatched }: { recap: Recap; online: boolean; onWatched: () => void }): ReactElement {
  const [allThanks, setAllThanks] = useState(false);
  useEffect(() => setAllThanks(false), [recap.id]);
  const more = recap.thank.length - THANK_SHOWN + recap.thankMore;
  const thanks = allThanks ? recap.thank : recap.thank.slice(0, THANK_SHOWN);

  return (
    <div className="col rcp-main">
      <div className="rcp-tiles">
        {recapTiles(recap).map((tile) => (
          <div key={tile.label} className="tile">
            <span>{tile.label}</span>
            <b>{tile.value}</b>
            {tile.small && <small>{tile.small}</small>}
          </div>
        ))}
      </div>
      <section className="sec" aria-labelledby="rcp-moments">
        <h2 id="rcp-moments">Moments</h2>
        {recap.moments.length > 0 && <p className="small muted rcp-note">{momentsNote(recap)}</p>}
        {recap.moments.length === 0 ? (
          <div className="card rcp-quiet">
            <b>No busy moments this time</b>
            <p className="small muted">Chat kept a steady pace. Markers you press yourself show here too.</p>
          </div>
        ) : (
          <ul className="card rcp-moments">
            {recap.moments.map((moment) => (
              <Moment
                key={`${moment.kind}-${moment.at}`}
                recap={recap}
                moment={moment}
                watchable={canWatch(recap, moment)}
                online={online}
                onWatched={onWatched}
              />
            ))}
          </ul>
        )}
      </section>
      {recap.thank.length > 0 && (
        <section className="sec" aria-labelledby="rcp-thank">
          <h2 id="rcp-thank">To thank</h2>
          <div className="card rcp-thank">
            <ul className="row wrap">
              {thanks.map((thank) => (
                <li key={`${thank.kind}-${thank.name}`} className="chip">
                  <Icon name={THANK_ICONS[thank.kind]} size="sm" /> {thankWords(thank)}
                </li>
              ))}
              {more > 0 && !allThanks && (
                <li>
                  <button type="button" className="chip rcp-more" aria-expanded={false} onClick={() => setAllThanks(true)}>
                    and {more.toLocaleString("en-GB")} more
                  </button>
                </li>
              )}
              {allThanks && recap.thankMore > 0 && <li className="chip">and {recap.thankMore.toLocaleString("en-GB")} more</li>}
            </ul>
          </div>
        </section>
      )}
      {recap.parts.length > 0 && (
        <section className="sec" aria-labelledby="rcp-show">
          <h2 id="rcp-show">Your show</h2>
          <ul className="card rcp-parts">
            {recap.parts.map((part, at) => (
              <li key={`${at}-${part.name}`} className="setting">
                <span className="grow">
                  <b>{part.name}</b>
                  <span>{partWords(part)}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Moment({
  recap,
  moment,
  watchable,
  online,
  onWatched,
}: {
  recap: Recap;
  moment: RecapMoment;
  watchable: boolean;
  online: boolean;
  onWatched: () => void;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [busy, setBusy] = useState(false);
  const words = momentWords(moment, recap.startedAt);
  const watch = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    const result = await bridge.request("recaps.watch", { id: recap.id, at: moment.at }).catch(() => null);
    setBusy(false);
    if (result?.ok) {
      window.open(result.url, "_blank", "noopener");
      return;
    }
    toaster.show({ kind: "problem", title: "The past stream couldn't be opened", text: result?.reason ?? "ShowSteward didn't answer. Try again in a moment." });
    if (result?.gone) onWatched();
  };
  return (
    <li className="rcp-mom">
      <span className="rcp-clock">{words.clock}</span>
      <div className="rcp-what">
        <b>{words.title}</b>
        {words.text && <div className="rcp-q">{words.text}</div>}
      </div>
      {watchable && (
        <button
          type="button"
          className={buttonClass({ variant: "ghost", size: "sm" })}
          aria-label={`Watch on Twitch at ${words.clock}`}
          aria-busy={busy || undefined}
          disabled={!online || busy}
          onClick={() => void watch()}
        >
          Watch on Twitch <Icon name="external" size="sm" />
        </button>
      )}
    </li>
  );
}
