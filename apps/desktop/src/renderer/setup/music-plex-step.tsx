/**
 * Connect Plex (mock-ups W-13), in the wizard's frame: the same steps as S-M09 in the Studio
 * (music/setup/plex-steps.tsx). Which one shows follows what the Core says, so approving in the browser
 * moves the page on by itself.
 */
import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import type { PlexState } from "@showsteward/protocol";
import { Banner, Button, useBusy } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { useNow } from "../connections/use-now.js";
import { musicFailure } from "../music/failure.js";
import { useMusicLive } from "../music/live.js";
import { libraryAlbums, serverSeen, type PlexServer } from "../music/setup/plex-format.js";
import { NoLibraries, NoServers, openPlex, PlexCode, useFindServers, useLibraryPicks, usePlexSignIn } from "../music/setup/plex-steps.js";
import { NotYet } from "../music/setup/setup-ui.js";
import { usePlex, type Plex } from "../music/setup/use-plex.js";
import { leaveMusicPage } from "./leave-music.js";
import { SetupFrame } from "./setup-frame.js";
import { SetupProblem } from "./setup-problem.js";
import type { SetupStepProps } from "./setup-step.js";
import { dateLocale } from "../language.js";

type Waiting = Extract<PlexState["account"], { status: "awaiting-approval" }>;

/** Why W-17 shows: what the Core said, or that the streamer pressed "Something not working?". */
interface Failed {
  heading: string;
  text: string;
  /** What the details say came of it. */
  came: string;
}
const NOT_CONNECTED = "Plex did not connect";
const ASKED: Failed = {
  heading: "Plex is not connected yet",
  text: "Plex has not told ShowSteward that you approved it. Check you are signed in on plex.tv with the right account. Trying again opens the page with a new code.",
  came: "not approved yet",
};

export function MusicPlexStep(props: SetupStepProps): ReactElement {
  const { connection, back } = props;
  const plex = usePlex(connection);
  const state = plex.live.value;
  const sources = useMusicLive("music.sources", connection).value?.sources ?? [];
  const now = useNow(1_000);
  const [failed, setFailed] = useState<Failed | null>(null);
  // A sign-in was begun or waited for here, so its end is said here. One that ended before this page opened is not.
  const tried = useRef(false);
  const signIn = usePlexSignIn(plex, (text) => setFailed({ heading: NOT_CONNECTED, text, came: "the sign-in did not start" }));

  const account = state?.account;
  const waiting = account?.status === "awaiting-approval" ? account : null;
  if (waiting) tried.current = true;
  const ranOut = waiting !== null && now >= waiting.expiresAt;
  const ended = tried.current && account?.status === "signed-out" ? state?.problem : null;
  const problem: Failed | null =
    failed ??
    (ranOut
      ? { heading: NOT_CONNECTED, text: "The code ran out before it was approved. Trying again gives you a new one.", came: "the code ran out" }
      : null) ??
    (ended ? { heading: NOT_CONNECTED, text: ended, came: "the sign-in ended" } : null);

  const start = async (again: boolean): Promise<void> => {
    tried.current = true;
    if (await signIn({ again })) setFailed(null);
  };
  const hasMusic = sources.some((s) => s.provider === "local") || !!state?.libraries.some((l) => l.included);
  const leave = (): void => leaveMusicPage(props, hasMusic);

  // Approved after all while the problem showed: there is none.
  const signedIn = account?.status === "signed-in";
  useEffect(() => {
    if (signedIn) setFailed(null);
  }, [signedIn]);

  if (!state)
    return (
      <SetupFrame step="music" heading="Connect Plex" onBack={back} onSkip={leave} primary={<Button label="Continue" variant="primary" disabled />}>
        <NotYet what="Plex" live={plex.live} />
      </SetupFrame>
    );
  if (problem && !signedIn)
    return <Problem failed={problem} busy={plex.busy !== null} onRetry={() => void start(waiting !== null)} onSkip={leave} onBack={back} />;
  if (waiting)
    return (
      <SetupFrame
        view="approve"
        step="music"
        heading="Connect Plex"
        lead="We've opened plex.tv in your browser. Sign in there and approve ShowSteward. If Plex shows a code, check it matches this one. ShowSteward never sees your password."
        cardClass="setup-plex-code"
        onBack={back}
        onSkip={leave}
        primary={<Button label="Continue" variant="primary" disabled />}
      >
        <Approve account={waiting} onHelp={() => setFailed(ASKED)} />
      </SetupFrame>
    );
  if (signedIn) return <Pick {...props} key={state.server?.id ?? ""} plex={plex} state={state} leave={leave} />;

  const again = account?.status === "needs-sign-in" ? account : null;
  return (
    <SetupFrame
      view="start"
      step="music"
      heading="Connect Plex"
      lead="Play the music on your Plex server through ShowSteward. You sign in on Plex's own website, so ShowSteward never sees your password."
      onBack={back}
      onSkip={leave}
      primary={
        <Button
          label={again ? "Sign in again" : "Connect Plex"}
          icon="external"
          variant="primary"
          disabled={!plex.live.connected}
          busy={plex.busy === "sign-in"}
          onClick={() => void start(false)}
        />
      }
    >
      {again && <Banner tone="warn" title="Plex needs you to sign in again" text={again.reason} asWritten />}
      {state.problem && <Banner tone="warn" title="Plex had a problem" text={state.problem} asWritten />}
      <p className="small dim">ShowSteward asks Plex for your list of servers and reads the music libraries you choose.</p>
    </SetupFrame>
  );
}

/** W-17 for Plex. The details never hold the code or the address it belongs to. */
function Problem({ failed, busy, onRetry, onSkip, onBack }: { failed: Failed; busy: boolean; onRetry: () => void; onSkip: () => void; onBack: () => void }) {
  const [at] = useState(() => new Date());
  const when = at.toLocaleString(dateLocale(), { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  return (
    <SetupProblem
      step="music"
      title="Setup · Connect Plex"
      heading={failed.heading}
      text={failed.text}
      details={[`Plex sign-in · ${failed.came}`, when]}
      onRetry={() => {
        if (!busy) onRetry();
      }}
      onSkip={onSkip}
      onBack={onBack}
    />
  );
}

function Approve({ account, onHelp }: { account: Waiting; onHelp: () => void }): ReactElement {
  return (
    <>
      <PlexCode code={account.code} />
      <Button label="Open Plex again" icon="external" variant="primary" onClick={() => openPlex(account.url)} />
      <div className="row muted" role="status">
        <span className="spin" /> Waiting for you to approve on Plex. This screen moves on by itself.
      </div>
      <p className="small dim">
        <button type="button" className="music-link" onClick={onHelp}>
          Something not working?
        </button>
      </p>
    </>
  );
}

/** Which server, and which of its libraries. Opened again, it shows the ones in use. */
function Pick({ back, plex, state, leave, ...props }: SetupStepProps & { plex: Plex; state: PlexState; leave: () => void }): ReactElement {
  const bridge = useBridge();
  const ids = useId();
  const now = useNow(60_000);
  const { connected } = plex.live;
  const { servers, server } = state;
  const [problem, setProblem] = useState<{ title: string; text: string } | null>(null);
  const [wanted, setWanted] = useState<PlexServer | null>(null);
  const find = useFindServers(plex, state, (text) => setProblem({ title: "Your servers could not be listed", text }));
  const { libraries, chosen, changed, set, save } = useLibraryPicks(plex, state);
  const [saving, run] = useBusy();
  const included = state.libraries.some((l) => l.included);

  const take = (to: PlexServer): void => {
    setProblem(null);
    const title = `${to.name} could not be used`;
    const say = (text: string): void => {
      setWanted(null);
      setProblem({ title, text });
    };
    void plex.run(
      "use",
      title,
      async () => {
        const { ok, message } = await bridge.request("plex.useServer", { id: to.id });
        if (ok) await plex.live.refresh();
        else say(message ?? "Try again, or pick another server.");
      },
      say,
    );
  };
  const choose = (to: PlexServer): void => {
    setWanted(to);
    // Nothing is played from the one in use yet, so nothing is lost by changing. Otherwise it is asked first.
    if (!included) take(to);
  };

  // The first server that answers is used to start with, as there is nothing to choose a library from before.
  const first = connected && server === null ? (servers?.find((s) => s.online) ?? null) : null;
  const used = useRef(false);
  useEffect(() => {
    if (!first || used.current) return;
    used.current = true;
    choose(first);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the first list arrives
  }, [first]);

  const marked = wanted ?? server;
  const asks = included && wanted !== null && wanted.id !== server?.id ? wanted : null;
  const opening = plex.busy === "use" ? marked : null;
  const carryOn = async (): Promise<void> => {
    if (changed) {
      try {
        await save();
      } catch (err) {
        setProblem({ title: "The libraries were not added", text: musicFailure(err) });
        return;
      }
    }
    leaveMusicPage({ ...props, back }, true);
  };

  return (
    <SetupFrame
      view="pick"
      step="music"
      heading="Connect Plex"
      onBack={back}
      onSkip={leave}
      primary={
        <Button
          label="Continue"
          variant="primary"
          disabled={!connected || !server || chosen.length === 0 || asks !== null || opening !== null}
          busy={saving}
          onClick={() => void run(carryOn)}
        />
      }
    >
      <Banner tone="good" title="Signed in to Plex" text={included ? "Your Plex libraries are part of your music now." : "Now choose where your music is."} />
      {problem && (
        <div role="alert">
          <Banner
            tone="warn"
            title={problem.title}
            text={problem.text}
            asWritten
            actions={
              servers === null ? (
                <Button
                  label="Try again"
                  size="sm"
                  disabled={!connected}
                  onClick={() => {
                    setProblem(null);
                    find();
                  }}
                />
              ) : undefined
            }
          />
        </div>
      )}
      <h4 aria-level={2} id={`${ids}-servers`}>
        Server
      </h4>
      {servers === null ? (
        !problem && (
          <p className="muted" role="status">
            {connected ? "Asking Plex for your servers…" : "Waiting for the background service."}
          </p>
        )
      ) : servers.length === 0 ? (
        <NoServers disabled={!connected || plex.busy !== null} onAgain={find} />
      ) : (
        <div className="card setup-settings" role="radiogroup" aria-labelledby={`${ids}-servers`}>
          {servers.map((s) => (
            <label className="setting" key={s.id} data-server={s.name}>
              <input
                type="radio"
                className="radio"
                name={`${ids}-server`}
                checked={s.id === marked?.id}
                disabled={!connected || plex.busy !== null}
                onChange={() => choose(s)}
              />
              <span className="grow">
                <b>{s.name}</b>
                <span>{serverSeen(s, now)}</span>
              </span>
              {s.online ? (
                <span className="chip good">
                  <span className="dot good" /> Reachable
                </span>
              ) : (
                <span className="chip">
                  <span className="dot" /> Offline
                </span>
              )}
            </label>
          ))}
        </div>
      )}
      {asks && (
        <div role="status">
          <Banner
            tone="info"
            title={`Use ${asks.name} instead of ${server?.name ?? "this server"}?`}
            text={`The tracks from ${server?.name ?? "the server in use"} leave your music, and you pick libraries again.`}
            asWritten
            actions={
              <>
                <Button label="Keep it as it is" size="sm" variant="ghost" onClick={() => setWanted(null)} />
                <Button label={`Use ${asks.name}`} asWritten size="sm" disabled={!connected} busy={plex.busy === "use"} onClick={() => take(asks)} />
              </>
            }
          />
        </div>
      )}
      {opening && (
        <p className="muted" role="status">
          {`Looking at the music on ${opening.name}…`}
        </p>
      )}
      {server && !asks && !opening && (
        <>
          <h4 aria-level={2} id={`${ids}-libraries`}>
            Music libraries on {server.name}
          </h4>
          {libraries.length === 0 ? (
            <NoLibraries plex={plex} server={server.name} />
          ) : (
            <div className="card setup-settings" role="group" aria-labelledby={`${ids}-libraries`}>
              {libraries.map((library) => (
                <label className="setting" key={library.key} data-library={library.name}>
                  <input
                    type="checkbox"
                    className="box"
                    checked={library.included}
                    disabled={!connected}
                    onChange={(event) => set(library.key, { included: event.currentTarget.checked })}
                  />
                  <span className="grow">
                    <b>{library.name}</b>
                    <span>{libraryAlbums(library)}</span>
                  </span>
                </label>
              ))}
            </div>
          )}
          {libraries.length > 0 && chosen.length === 0 && (
            <p className="small muted" role="status">
              Tick a library to play from, or press Skip this step.
            </p>
          )}
        </>
      )}
      <p className="small dim">If the server is switched off during a stream, ShowSteward skips its tracks and carries on with your other music.</p>
    </SetupFrame>
  );
}
