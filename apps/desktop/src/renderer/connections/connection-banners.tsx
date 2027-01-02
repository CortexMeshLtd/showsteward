/**
 * The connection states at the top of the main window, under the top bar (states.html):
 *
 *   X-02  Twitch (or the bot account) needs signing in again: "Sign in to Twitch" starts the same
 *         short-code sign-in as the wizard, and the card shows the code until it is approved.
 *   X-01  Twitch unreachable (after the live events have failed to reconnect twice), with
 *         "Try now" and the countdown to the next try; OBS not found, with "Open OBS" (or "Try now"
 *         and the countdown for OBS's other problems). "Not now" hides a card until it changes, or until its trouble has
 *         gone and come back (stillPutAway).
 *   X-13  the overlay's address moved because another program had it: fixed by itself (a quiet
 *         banner), or not yet (OBS closed): "Fix it" opens OBS, and the source is fixed when it connects.
 *         With a source for each layout (decision 61) it names every overlay source and music.
 *   X-01  also a donation service that can't be reached for now: "Ko-fi donations are delayed", with Try now.
 *   X-04  a donation service that stopped until the streamer puts it right ("Tiltify has disconnected", with
 *         Reconnect Tiltify or the page that puts it right), and the Plex server gone offline: Retry, Remove
 *         this server, the Plex tracks it skips, and Details. S-M08's "Help me fix it", and Fix for Plex in
 *         D-04, S-23 and S-01, open the dashboard at PLEX_CARD_ROUTE, which brings this card back up.
 *   X-05  ShowSteward's source went missing from scenes it was in: a strip with "Put it back",
 *         which opens the dialog that says what it will do, then "Back in place" with Test. Only
 *         before the one-time swap: after it, a layout's source missing from its scene is X-20's
 *         (the dashboard's warnings, D-18, and Connections › OBS, S-05).
 *
 * Each card follows the one pattern: what happened, what still works (only what really is: stillWorking), one main action, a quieter
 * second choice, and Details. UX-040: after 10 seconds, or the first Not now, a card folds into a one-line row like
 * the warnings' (ConnCard), with Details opening the rest.
 */
import { useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import {
  DONATION_PROVIDER_WORDS,
  type AppStatus,
  type DonationsState,
  type ObsSourceCheck,
  type ObsWindowState,
  type PlexState,
  type TwitchAuthState,
  type TwitchConnectionState,
} from "@showsteward/protocol";
import { autofocus, Button, Chip, Dialog, Icon, useToaster } from "@showsteward/ui";
import { isTiltifySignIn } from "../donations/donations-format.js";
import { useMusicTopic } from "../music/topics.js";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import {
  alertsCanCome,
  chatWorks,
  countdownWords,
  ensureWords,
  missingLook,
  movedLook,
  obsDownLook,
  overNow,
  putBackSteps,
  secondsUntil,
  signInLook,
  stillPutAway,
  twitchDownLook,
  type ConnectionCardLook,
} from "./connections-format.js";
import {
  donationCards,
  PLEX_CARD_ROUTE,
  plexCardLook,
  removePlexWords,
  type DonationCardLook,
  type PlexCardLook,
  type WorkingFacts,
} from "./provider-cards-format.js";
import { GetObs } from "./obs-version.js";
import { openObs } from "./open-obs.js";
import { errorWords, SignInCode, useTwitchSignIn } from "./twitch-shared.js";
import { useNow } from "./use-now.js";
import { useLayouts } from "../overlays/overlay-frame.js";

export interface ConnectionBannersProps {
  connection: ConnectionState | null;
  auth: TwitchAuthState | null;
  live: TwitchConnectionState | null;
  obs: ObsWindowState | null;
  sources: ObsSourceCheck | null;
  status: AppStatus | null;
  /** Setup is unfinished and OBS is still to do in it: D-25's banner says so, so nothing here does too. */
  obsNotSetUp?: boolean;
  /** The donation services (X-01, X-04) and Plex (X-04); null while not known. */
  donations?: DonationsState | null;
  plex?: PlexState | null;
}

/** A card's identity while it is hidden with "Not now": it shows again when what it says changes. */
const keyOf = (look: { key: string; title: string; text?: string }): string => `${look.key}|${look.title}${look.text ? `|${look.text}` : ""}`;

/** What every card shows: ConnectionCardLook, or a service's own card. */
type CardLook = Pick<ConnectionCardLook, "icon" | "title" | "text" | "works" | "details"> & { key: string };

/** UX-040: a connection card folds into a one-line row once it has been seen this long. */
const CARD_FOLDS_AFTER_MS = 10_000;

export function ConnectionBanners({
  connection,
  auth,
  live,
  obs,
  sources,
  status,
  obsNotSetUp = false,
  donations = null,
  plex = null,
}: ConnectionBannersProps): ReactElement | null {
  const bridge = useBridge();
  const toaster = useToaster();
  const signIn = useTwitchSignIn();
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [started, setStarted] = useState<ReadonlySet<"broadcaster" | "bot">>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [putBack, setPutBack] = useState(false);
  const layouts = useLayouts(connection).state;
  const music = useMusicTopic("music.state");
  const queue = useMusicTopic("music.queue");
  const musicSources = useMusicTopic("music.sources");
  const [removing, setRemoving] = useState<PlexCardLook | null>(null);
  // Set when PLEX_CARD_ROUTE is asked for: the Plex card opens up and takes the keyboard, then sets it back to 0.
  const [plexWake, setPlexWake] = useState(0);
  const tick = obs?.nextAttemptAt ?? live?.nextAttemptAt ?? plex?.server?.nextAttemptAt ?? null;
  const now = useNow(tick !== null ? 1000 : 30_000);
  const facts: WorkingFacts = { live, auth, obs, status, music, donations };
  const plexCard = plexCardLook(plex, { music, queue, sources: musicSources?.sources ?? null, status }, now);

  // S-M08's "Help me fix it" and the Fix buttons for Plex: the card comes back if it was put away.
  useEffect(() => {
    const look = (): void => {
      if (location.hash !== PLEX_CARD_ROUTE) return;
      location.replace("#dashboard");
      setHidden((h) => new Set([...h].filter((k) => !k.startsWith("plex|"))));
      setPlexWake((n) => n + 1);
    };
    look();
    window.addEventListener("hashchange", look);
    return () => window.removeEventListener("hashchange", look);
  }, []);
  const plexKnown = plex !== null;
  const plexShown = plexCard !== null;
  useEffect(() => {
    // Asked for once the server is back: nothing to fix, and it says so.
    if (plexWake === 0 || !plexKnown || plexShown) return;
    toaster.show({ kind: "info", title: "Plex is working: there is nothing to fix" });
    setPlexWake(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when asked: not each time the server comes and goes
  }, [plexWake]);

  const signInCard = signInLook(auth, started, facts);
  const twitchDown = twitchDownLook(live, auth, facts);
  const obsDown = obsNotSetUp ? null : obsDownLook(obs, facts);
  const donationsDown = donationCards(donations, facts, now);
  const moved = obsNotSetUp ? null : movedLook(status, sources, obs, layouts, facts);
  const missing = missingLook(sources, layouts?.perLayout === true);

  // Not now is for this time: a card's trouble over, it shows again if the same thing goes wrong again. While the
  // background service is away nothing is known to have been put right.
  const over = overNow({ live, auth, obs, sources, status, donations, plex }).join("|");
  useEffect(() => {
    if (connection === "connected") setHidden((h) => stillPutAway(h, over.split("|")));
  }, [connection, over]);

  // Once a sign-in started here has finished (or stopped), the card no longer follows it.
  useEffect(() => {
    if (!auth) return;
    setStarted((s) => {
      const next = new Set([...s].filter((slot) => auth[slot].status === "awaiting-approval"));
      return next.size === s.size ? s : next;
    });
  }, [auth]);

  if (connection !== "connected") return null;

  const run = async (key: string, title: string, work: () => Promise<void>): Promise<void> => {
    setBusy(key);
    try {
      await work();
    } catch (err) {
      toaster.show({ kind: "problem", title, text: errorWords(err) });
    } finally {
      setBusy(null);
    }
  };
  const hide = (key: string): void => setHidden((h) => new Set(h).add(key));
  const openIt = (): Promise<void> => run("open-obs", "ShowSteward could not open OBS", () => openObs(bridge, toaster));

  const cards: ReactElement[] = [];

  // X-02
  if (signInCard && !hidden.has(keyOf(signInCard))) {
    const slot = signInCard.key === "bot-signin" ? "bot" : "broadcaster";
    const state = auth![slot];
    cards.push(
      <ConnCard
        key={keyOf(signInCard)}
        look={signInCard}
        tone="info"
        onNotNow={() => hide(keyOf(signInCard))}
        // While its code waits to be typed on Twitch, the card stays whole.
        stayOpen={Boolean(state.signIn)}
        lead={
          <div className="banner conn-how">
            <Icon name="info" />
            <div className="grow">
              <b>How it works</b>
              <span>
                ShowSteward shows a short code and opens twitch.tv/activate in your browser. Type the code there and you are back in. It takes about a minute.
              </span>
            </div>
          </div>
        }
        actions={(small) =>
          state.signIn ? (
            <SignInCode state={state} />
          ) : (
            <Button
              label={slot === "bot" ? "Sign in to the bot account" : "Sign in to Twitch"}
              icon="external"
              variant="primary"
              size={small ? "sm" : undefined}
              busy={busy === "signin"}
              onClick={() =>
                void run("signin", "Twitch sign-in did not start", async () => {
                  if (await signIn(slot)) setStarted((s) => new Set(s).add(slot));
                })
              }
            />
          )
        }
      />,
    );
  }

  // X-01 Twitch
  if (twitchDown && !hidden.has(keyOf(twitchDown))) {
    const wait = secondsUntil(live?.nextAttemptAt, now);
    cards.push(
      <ConnCard
        key={keyOf(twitchDown)}
        look={twitchDown}
        tone="warn"
        onNotNow={() => hide(keyOf(twitchDown))}
        countdown={wait}
        actions={(small) => (
          <Button
            label="Try now"
            icon="refresh"
            variant="primary"
            size={small ? "sm" : undefined}
            busy={busy === "twitch"}
            onClick={() =>
              void run("twitch", "ShowSteward could not try Twitch again", async () => {
                await bridge.request("twitch.retry", {});
                toaster.show({ kind: "info", title: "Trying Twitch again" });
              })
            }
          />
        )}
      />,
    );
  }

  // X-01 OBS
  if (obsDown && !hidden.has(keyOf(obsDown))) {
    const wait = secondsUntil(obs?.nextAttemptAt, now);
    cards.push(
      <ConnCard
        key={keyOf(obsDown)}
        look={obsDown}
        tone="warn"
        onNotNow={() => hide(keyOf(obsDown))}
        queueNote
        countdown={obsDown.closed ? null : wait}
        actions={(small) => {
          const size = small ? "sm" : undefined;
          return obsDown.closed ? (
            <>
              <Button label="Open OBS" icon="external" variant="primary" size={size} busy={busy === "open-obs"} onClick={() => void openIt()} />
              <Button label="OBS is open but still not found" variant="ghost" size={size} onClick={() => void bridge.windows.open("studio", "#obs")} />
            </>
          ) : (
            <>
              {obsDown.tooOld && <GetObs variant="primary" size={size} />}
              <Button
                label={obsDown.tooOld ? "Check again" : "Try now"}
                icon="refresh"
                variant={obsDown.tooOld ? "default" : "primary"}
                size={size}
                busy={busy === "obs"}
                onClick={() => void run("obs", "ShowSteward could not try OBS again", () => bridge.request("obs.retry", {}).then(() => undefined))}
              />
              <Button label="OBS settings" variant="ghost" size={size} onClick={() => void bridge.windows.open("studio", "#obs")} />
            </>
          );
        }}
      />,
    );
  }

  // X-01 "delayed" and X-04 "has disconnected", for each donation service that dropped out
  for (const card of donationsDown) {
    if (hidden.has(keyOf(card))) continue;
    cards.push(
      <ConnCard
        key={keyOf(card)}
        look={card}
        tone="warn"
        onNotNow={() => hide(keyOf(card))}
        actions={(small) => <DonationAction card={card} small={small} busy={busy === card.key} run={run} />}
      />,
    );
  }

  // X-04 Plex
  if (plexCard && !hidden.has(keyOf(plexCard))) {
    const wait = secondsUntil(plex?.server?.nextAttemptAt, now);
    cards.push(
      <ConnCard
        key={keyOf(plexCard)}
        look={{ ...plexCard, icon: "disc" }}
        tone="warn"
        onNotNow={() => hide(keyOf(plexCard))}
        countdown={wait}
        wake={plexWake}
        onWoken={() => setPlexWake(0)}
        body={<PlexSkipped look={plexCard} />}
        actions={(small) => (
          <Button
            label="Retry"
            icon="refresh"
            variant="primary"
            size={small ? "sm" : undefined}
            busy={busy === "plex"}
            onClick={() =>
              void run("plex", `ShowSteward could not try "${plexCard.server}" again`, async () => {
                await bridge.request("plex.retry", {});
                toaster.show({ kind: "info", title: `Looking for "${plexCard.server}"` });
              })
            }
          />
        )}
        extra={(small) => (
          <Button label="Remove this server" variant="ghost" size={small ? "sm" : undefined} className="conn-danger" onClick={() => setRemoving(plexCard)} />
        )}
      />,
    );
  }

  // X-13
  if (moved && !hidden.has(`moved|${moved.kind}`)) {
    if (moved.kind === "fixed") {
      cards.push(
        <div key="moved" className="banner good strip conn-moved">
          <Icon name="check" />
          <div className="grow">
            <b>{moved.title}</b>
            <span>{moved.text}</span>
            <Details text={moved.details} after={<Button label="Dismiss" size="sm" variant="ghost" onClick={() => hide("moved|fixed")} />} />
          </div>
        </div>,
      );
    } else {
      const look: ConnectionCardLook = {
        key: "twitch-down",
        icon: "plug",
        title: moved.title,
        text: moved.text,
        works: moved.works,
        details: moved.details,
      };
      cards.push(
        <ConnCard
          key="moved"
          look={look}
          tone="warn"
          onNotNow={() => hide("moved|not-fixed")}
          foot={<span className="small dim">{moved.foot}</span>}
          actions={(small) => (
            <Button
              label="Fix it"
              icon="wand"
              variant="primary"
              size={small ? "sm" : undefined}
              busy={busy === "open-obs" || busy === "fix"}
              onClick={() =>
                void (moved.obsClosed
                  ? openIt()
                  : run("fix", "ShowSteward could not fix its source", async () => {
                      const words = ensureWords(
                        await bridge.request("obs.ensureSources", { scenes: [] }),
                        layouts?.perLayout ? "Your overlay sources point at the new address" : "ShowSteward Overlay points at the new address",
                      );
                      toaster.show(
                        words.ok
                          ? { kind: "done", title: words.title }
                          : { kind: "problem", title: "ShowSteward could not fix its source", text: words.problem },
                      );
                    }))
              }
            />
          )}
        />,
      );
    }
  }

  // X-05
  const missingKey = missing ? `missing|${missing.scenes.join("|")}` : "";
  if (missing && sources && !hidden.has(missingKey)) {
    cards.push(
      <div key="missing" className="banner warn strip conn-missing" role="status">
        <Icon name="layers" />
        <div className="grow">
          <b>{missing.title}</b>
          <span>{missing.text}</span>
        </div>
        <div className="actions">
          <Button label="Put it back" size="sm" variant="primary" onClick={() => setPutBack(true)} />
        </div>
      </div>,
    );
  }

  return (
    <div className="conn-banners" aria-live="polite">
      {cards}
      {removing && (
        <RemovePlexDialog
          look={removing}
          onClose={(removed) => {
            setRemoving(null);
            if (removed) toaster.show({ kind: "done", title: `"${removing.server}" removed` });
          }}
        />
      )}
      {putBack && sources && (
        <PutBackDialog
          check={sources}
          chat={chatWorks(facts)}
          alerts={alertsCanCome(facts)}
          onClose={(notNow) => {
            setPutBack(false);
            if (notNow && missingKey) hide(missingKey);
          }}
        />
      )}
    </div>
  );
}

function Countdown({ seconds }: { seconds: number }): ReactElement {
  return (
    // In the banners' live region, but its ticking is not read out each second.
    <span className="muted small conn-countdown" aria-live="off">
      <span className="dot warn" />
      &nbsp; Trying again by itself in <b className="num">{countdownWords(seconds)}</b>
    </span>
  );
}

function Details({ text, after }: { text: string; after?: ReactNode }): ReactElement {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <div className="row conn-actions">
        <DetailsToggle open={open} controls={id} onToggle={() => setOpen((o) => !o)} />
        {after}
      </div>
      <DetailsPanel id={id} open={open} text={text} />
    </>
  );
}

function DetailsToggle({ open, controls, onToggle }: { open: boolean; controls: string; onToggle: () => void }): ReactElement {
  return <Button label="Details" size="sm" variant="ghost" aria-expanded={open} aria-controls={controls} onClick={onToggle} />;
}

function DetailsPanel({ id, open, text }: { id: string; open: boolean; text: string }): ReactElement {
  return (
    <div className="details mono conn-details" id={id} hidden={!open}>
      {text}
    </div>
  );
}

/**
 * One X-01 / X-02 card: the icon, what happened, what still works, the actions, Not now and Details.
 *
 * UX-040 (decision 62, mock-up audit/mockups/dashboard-warnings.html): once seen for 10 seconds, or after the first
 * Not now, the card folds into a one-line row like the warnings' (icon, title, the explanation in grey, the actions,
 * the countdown, Details and Not now), so chat keeps its room while something is wrong. Details opens the rest: what
 * happened in full, what still works, How it works and the technical words. Not now on the row hides it until it
 * changes, as before. A card that is in the middle of something (a sign-in code to type) stays a card.
 */
function ConnCard({
  look,
  tone,
  onNotNow,
  queueNote,
  lead,
  foot,
  body,
  countdown = null,
  stayOpen = false,
  wake = 0,
  onWoken,
  actions,
  extra,
}: {
  look: CardLook;
  tone: "warn" | "info";
  onNotNow: () => void;
  /** X-01 OBS: alerts wait in the queue meanwhile. */
  queueNote?: boolean;
  /** In Details: X-02's "How it works". */
  lead?: ReactNode;
  /** Shown under the actions: X-13's note on what "Fix it" does. */
  foot?: ReactNode;
  /** Under the words, before what still works: X-04's now playing and skipped tracks. */
  body?: ReactNode;
  /** Asked for again (PLEX_CARD_ROUTE): a folded row opens back into the card, and its first button takes the keyboard. */
  wake?: number;
  /** The card has woken: the next time it shows, it does so quietly. */
  onWoken?: () => void;
  /** A quieter button after the space, before Details: X-04's "Remove this server". */
  extra?: (small: boolean) => ReactNode;
  /** Seconds to the next try by itself, if one is coming. */
  countdown?: number | null;
  /** Never folds while true. */
  stayOpen?: boolean;
  /** The card's own buttons; `small` in the folded row. */
  actions: (small: boolean) => ReactNode;
}): ReactElement {
  const id = useId();
  const box = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(false);
  const [folded, setFolded] = useState(false);
  // Where the keyboard goes once the card has become a row: Not now if it was pressed, else the first button.
  const focusAfter = useRef<"not-now" | "first" | null>(null);
  const foldNow = (): void => {
    focusAfter.current = "not-now";
    setOpen(false);
    setFolded(true);
  };
  useEffect(() => {
    if (stayOpen || folded) return;
    const timer = setTimeout(() => {
      focusAfter.current = box.current?.contains(document.activeElement) === true ? "first" : null;
      setOpen(false);
      setFolded(true);
    }, CARD_FOLDS_AFTER_MS);
    return () => clearTimeout(timer);
  }, [stayOpen, folded]);
  // Asked for (PLEX_CARD_ROUTE): whole again, then the keyboard on its first button once it has been drawn as a card.
  const [woken, setWoken] = useState(0);
  useEffect(() => {
    if (wake === 0) return;
    setOpen(false);
    setFolded(false);
    setWoken((n) => n + 1);
  }, [wake]);
  useEffect(() => {
    if (woken === 0) return;
    box.current?.scrollIntoView({ block: "nearest" });
    // The card's own first button (Retry), not one in its body.
    box.current?.querySelector<HTMLElement>(".conn-actions .btn")?.focus();
    onWoken?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each time it is asked for
  }, [woken]);
  useEffect(() => {
    const to = focusAfter.current;
    focusAfter.current = null;
    if (!folded || !to) return;
    const target = to === "not-now" ? box.current?.querySelector<HTMLElement>(".conn-not-now") : box.current?.querySelector<HTMLElement>(".btn");
    target?.focus();
  }, [folded]);
  const isRow = folded && !stayOpen;
  const notNow = (small: boolean): ReactElement => (
    <Button
      label="Not now"
      variant="ghost"
      size={small ? "sm" : undefined}
      className="conn-not-now"
      onClick={() => (isRow || stayOpen ? onNotNow() : foldNow())}
    />
  );
  const details = <DetailsToggle open={open} controls={`cd-${id}`} onToggle={() => setOpen((o) => !o)} />;
  // With nothing to name, there is no "Still working" line at all.
  const works =
    look.works.length > 0 || queueNote ? (
      <div className="conn-works">
        {look.works.length > 0 && <b>Still working:</b>}
        {look.works.map((w) => (
          <Chip key={w} tone="good" icon="check">
            {w}
          </Chip>
        ))}
        {queueNote && <Chip icon="clock">Alerts wait in the queue</Chip>}
      </div>
    ) : null;

  if (isRow)
    return (
      <section ref={box} className={`banner ${tone} warn-row conn-card conn-row`} aria-labelledby={`cc-${id}`} data-card={look.key}>
        <Icon name={look.icon} />
        <div className="grow truncate warn-row-words" title={`${look.title}. ${look.text}`}>
          <b id={`cc-${id}`}>{look.title}</b>
          <span>{look.text}</span>
        </div>
        <div className="actions">
          {actions(true)}
          {countdown !== null && <Countdown seconds={countdown} />}
          {extra?.(true)}
          {details}
          {notNow(true)}
        </div>
        <div className="conn-row-details" id={`cd-${id}`} hidden={!open}>
          <p>{look.text}</p>
          {body}
          {works}
          {lead}
          {foot}
          <div className="details mono conn-details">{look.details}</div>
        </div>
      </section>
    );

  return (
    <section ref={box} className={`card conn-card ${tone}`} aria-labelledby={`cc-${id}`} data-card={look.key}>
      <Icon name={look.icon} size="lg" className={tone === "warn" ? "conn-warn" : "conn-info"} />
      <div className="conn-card-body">
        <h2 id={`cc-${id}`}>{look.title}</h2>
        <p>{look.text}</p>
        {body}
        {works}
        <div className="row wrap conn-actions">
          {actions(false)}
          {countdown !== null && <Countdown seconds={countdown} />}
          {notNow(false)}
          <span className="spacer" />
          {extra?.(false)}
          {details}
        </div>
        {foot}
        <div className="col conn-card-details" id={`cd-${id}`} hidden={!open}>
          {lead}
          <div className="details mono conn-details">{look.details}</div>
        </div>
      </div>
    </section>
  );
}

/** X-05: what "Put it back" will do, then "Back in place" with Test. */
function PutBackDialog({
  check,
  chat,
  alerts,
  onClose,
}: {
  check: ObsSourceCheck;
  chat: boolean;
  /** An alert can come now (alertsCanCome). */
  alerts: boolean;
  onClose: (notNow: boolean) => void;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [scenes] = useState(() => check.missing);
  const [stage, setStage] = useState<"ask" | "done">("ask");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const name = check.overlay?.status === "missing" ? "ShowSteward Overlay" : (check.overlay?.name ?? "ShowSteward Overlay");
  const names = scenes.map((s) => s.sceneName);
  const where = names.length === 1 ? `the scene "${names[0]}"` : `${names.length} scenes`;
  const steps = putBackSteps(check, names);
  // Only what works now, as on the cards: no alert is seen in a scene where the overlay is hidden in OBS.
  const others = alerts ? check.inScenes.filter((s) => !check.hidden?.some((h) => h.sceneUuid === s.sceneUuid)).length : 0;
  const works = [...(chat ? ["Chat", "Commands"] : []), ...(others > 0 ? [`Alerts in ${others} other ${others === 1 ? "scene" : "scenes"}`] : [])];
  const testButton = useRef<HTMLButtonElement>(null);
  // The Put it back button has gone: focus moves to Test, the next thing to do.
  useEffect(() => {
    if (stage === "done") testButton.current?.focus();
  }, [stage]);

  const putItBack = async (): Promise<void> => {
    setBusy(true);
    setProblem(null);
    try {
      const words = ensureWords(await bridge.request("obs.ensureSources", { scenes: scenes.map((s) => ({ sceneUuid: s.sceneUuid })) }), "Back in place");
      if (words.ok) setStage("done");
      else setProblem(words.problem);
    } catch (err) {
      setProblem(errorWords(err));
    } finally {
      setBusy(false);
    }
  };

  const test = async (): Promise<void> => {
    try {
      const result = await bridge.request("alerts.test", { kind: "follow" });
      toaster.show({
        kind: result.played.length > 0 ? "done" : "problem",
        title: result.played.length > 0 ? "Test alert playing · watch OBS" : result.message,
      });
    } catch (err) {
      toaster.show({ kind: "problem", title: "ShowSteward could not play the test", text: errorWords(err) });
    }
  };

  return (
    <Dialog ref={dialog} question labelledBy={`pb-${id}`} onClose={(value) => onClose(value === "not-now")}>
      {stage === "ask" ? (
        <>
          <div className="row top">
            <Icon name="obs" size="lg" className="conn-warn" />
            <h2 className="grow" id={`pb-${id}`}>
              {name} is missing from {where}
            </h2>
          </div>
          <p>It was probably deleted in OBS. Without it, alerts play in ShowSteward but your viewers can't see them there.</p>
          {works.length > 0 && (
            <div className="conn-works">
              <b>Still working:</b>
              {works.map((w) => (
                <Chip key={w} tone="good" icon="check">
                  {w}
                </Chip>
              ))}
            </div>
          )}
          <div className="col conn-steps">
            <div className="label">"Put it back" will:</div>
            <ol>
              {steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            <span className="small dim">Nothing else in your scenes is moved or changed.</span>
          </div>
          {problem && <p className="small conn-warn-text">{problem}</p>}
          <div className="row end">
            <button type="button" className="btn ghost" ref={autofocus} onClick={() => dialog.current?.close("not-now")}>
              Not now
            </button>
            <Button label="Put it back" icon="wand" variant="primary" busy={busy} onClick={() => void putItBack()} />
          </div>
          <Details
            text={`Not in ${names.map((n) => `"${n}"`).join(", ")} · ${check.overlay?.status === "missing" ? "source not in OBS" : `source "${name}" found`}`}
          />
        </>
      ) : (
        <>
          <div className="row">
            <Icon name="check" size="lg" className="conn-good" />
            <h2 className="grow" id={`pb-${id}`}>
              Back in place
            </h2>
          </div>
          <p>
            {name} is in {names.map((n) => `"${n}"`).join(", ")} again, on top of the scene and locked.
          </p>
          <ul className="list conn-placed">
            <li className="item">
              <Icon name="layers" size="sm" />
              <div className="grow">
                <div className="t">{name}</div>
                <div className="s">{[...check.inScenes.map((s) => s.sceneName), ...names].join(", ")}</div>
              </div>
              <Chip tone="good" icon="check">
                Back in place
              </Chip>
            </li>
          </ul>
          <div className="row end">
            <button type="button" className="btn ghost" onClick={() => dialog.current?.close("done")}>
              Close
            </button>
            <button type="button" className="btn primary" ref={testButton} onClick={() => void test()}>
              <Icon name="bell" size="sm" />
              Test
            </button>
          </div>
          <p className="small">Test plays a test follow alert on the overlay, so you can see it in OBS.</p>
        </>
      )}
    </Dialog>
  );
}

/** X-01 and X-04's main button for a donation service: Try now, Reconnect Tiltify, or the page that puts it right. */
function DonationAction({
  card,
  small,
  busy,
  run,
}: {
  card: DonationCardLook;
  small: boolean;
  busy: boolean;
  run: (key: string, title: string, work: () => Promise<void>) => Promise<void>;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const name = DONATION_PROVIDER_WORDS[card.provider];
  const size = small ? "sm" : undefined;
  const { action } = card;
  if (action.kind === "open")
    return (
      <Button label={action.label} asWritten icon="external" variant="primary" size={size} onClick={() => void bridge.windows.open("studio", action.route)} />
    );
  if (action.kind === "tiltify-sign-in")
    return (
      <Button
        label={action.label}
        asWritten
        icon="external"
        variant="primary"
        size={size}
        busy={busy}
        onClick={() =>
          void run(card.key, "The Tiltify sign-in did not start", async () => {
            const started = await bridge.request("donations.tiltifySignIn", {});
            if (!started.ok) throw new Error(started.message);
            // As on Tiltify's page (use-donations.ts): only the sign-in at ShowSteward's own relay is opened.
            if (!isTiltifySignIn(started.url))
              return void toaster.show({
                kind: "problem",
                title: "Tiltify could not be opened",
                text: "The address to sign in at wasn't Tiltify's, so ShowSteward didn't open it.",
              });
            window.open(started.url, "_blank", "noopener");
            toaster.show({ kind: "info", title: "Tiltify opened in your browser" });
          })
        }
      />
    );
  return (
    <Button
      label={action.label}
      asWritten
      icon="refresh"
      variant="primary"
      size={size}
      busy={busy}
      onClick={() =>
        void run(card.key, `${name} could not be asked again`, async () => {
          await bridge.request("donations.retry", { provider: card.provider });
          toaster.show({ kind: "info", title: `Trying ${name} again` });
        })
      }
    />
  );
}

/** X-04's panel: what plays now, and the Plex tracks skipped while the server is away, with Show. */
function PlexSkipped({ look }: { look: PlexCardLook }): ReactElement | null {
  const [open, setOpen] = useState(false);
  const id = useId();
  if (!look.playing && look.skipped.length === 0) return null;
  const count = look.skipped.length;
  return (
    <ul className="list conn-plex" aria-label="Your music">
      {look.playing && (
        <li className="item">
          <Icon name="music" size="sm" />
          <div className="grow">
            <div className="t">Now playing: {look.playing.title}</div>
            {look.playing.from && <div className="s">{look.playing.from}</div>}
          </div>
          <Chip tone="good" icon="play">
            Playing
          </Chip>
        </li>
      )}
      {count > 0 && (
        <li className="item">
          <Icon name="skip" size="sm" />
          <div className="grow">
            <div className="t">
              {count} Plex {count === 1 ? "track" : "tracks"} skipped
            </div>
            <div className="s">They stay in your queue and play again when {look.server} is back.</div>
          </div>
          <Button label={open ? "Hide" : "Show"} variant="ghost" size="sm" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)} />
        </li>
      )}
      {count > 0 && (
        <li id={id} hidden={!open} className="conn-plex-skipped">
          <ol aria-label={`${count} Plex ${count === 1 ? "track" : "tracks"} skipped`}>
            {look.skipped.map((t) => (
              <li key={t.key} className="dim">
                {t.artist ? `${t.title} · ${t.artist}` : t.title}
              </li>
            ))}
          </ol>
        </li>
      )}
    </ul>
  );
}

/** X-04's "Remove this server": what goes and what does not, then plex.removeServer. */
function RemovePlexDialog({ look, onClose }: { look: PlexCardLook; onClose: (removed: boolean) => void }): ReactElement {
  const bridge = useBridge();
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const words = removePlexWords(look);
  const remove = async (): Promise<void> => {
    setBusy(true);
    setProblem(null);
    try {
      await bridge.request("plex.removeServer", {});
      dialog.current?.close("removed");
    } catch (err) {
      setProblem(errorWords(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog ref={dialog} question labelledBy={`rp-${id}`} onClose={(value) => onClose(value === "removed")}>
      <h2 id={`rp-${id}`}>{words.title}</h2>
      <p>{words.text}</p>
      {problem && <p className="small conn-warn-text">{problem}</p>}
      <div className="row end">
        <button type="button" className="btn ghost" ref={autofocus} onClick={() => dialog.current?.close("keep")}>
          Keep it
        </button>
        <Button label="Remove server" variant="danger" busy={busy} onClick={() => void remove()} />
      </div>
    </Dialog>
  );
}
