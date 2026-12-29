/**
 * S-07-streamelements (decision 65): StreamElements tips. The streamer pastes the JWT from their
 * StreamElements dashboard; the Core tries it on StreamElements' gateway and keeps it in Windows' secure
 * store. Then the same page as every other service.
 *
 * The JWT is a key to the whole StreamElements account. It lives in the paste box until Connect is
 * pressed and is cleared from it at once, whatever the answer: it is never shown again, never in a
 * notice, and never in the state the Core sends.
 *
 * The setup wizard's W-15 (setup/donations-step.tsx) draws PasteJwt in its own frame.
 */
import { useEffect, useId, useRef, useState, type FormEvent, type ReactElement } from "react";
import { Banner, Button, Chip, Icon, PageColumns, SettingRow, useBusy } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { useNow } from "../connections/use-now.js";
import { refusalWords, seHeldWords, seListening, STREAMELEMENTS_SITE, type ServiceOf } from "./donations-format.js";
import { DisconnectRow, NeedsBanner, RecentEvents, ServiceHead, SettingsCard, TroubleBanner, type PageProps } from "./service-parts.js";

type SeProps = PageProps<ServiceOf<"streamelements">>;

export function StreamElementsPage(props: SeProps): ReactElement {
  const { service, state, actions, offline, heading } = props;
  const [changing, setChanging] = useState(false);
  const head = <ServiceHead service={service} heading={heading} />;
  const connected = service.status !== "off" && service.status !== "connecting";
  // Connected again with a new JWT: back to the page.
  useEffect(() => {
    if (!connected) setChanging(false);
  }, [connected]);

  if (!connected || changing)
    return (
      <>
        {head}
        <PageColumns>
          <div className="card col don-connect">
            <PasteJwt service={service} actions={actions} offline={offline} onDone={() => setChanging(false)} changing={connected} />
          </div>
          <AboutJwt />
        </PageColumns>
      </>
    );
  const held = seHeldWords(service.held);
  return (
    <>
      {head}
      <PageColumns>
        <NeedsBanner service={service} offline={offline} onFix={() => setChanging(true)} />
        <TroubleBanner service={service} actions={actions} offline={offline} />
        {service.status === "on" && <Listening service={service} />}
        {held && (
          <div role="status">
            <Banner tone="info" icon="clock" {...held} />
          </div>
        )}
        <SettingsCard service={service} state={state} actions={actions} offline={offline} />
        <RecentEvents service={service} waiting={state.waiting} actions={actions} offline={offline} />
        <div className="card setting-list">
          <SettingRow
            title="Your JWT"
            text={
              <>
                {`Stored locally, in Windows' secure store on this PC. We have no access to it.${service.account ? ` It is for the StreamElements channel ${service.account}.` : ""} Paste a new one if you change it on StreamElements.`}
              </>
            }
            control={() => <Button label="Paste a new JWT" disabled={offline} onClick={() => setChanging(true)} />}
          />
        </div>
        <AboutJwt />
        <DisconnectRow provider="streamelements" actions={actions} offline={offline} />
      </PageColumns>
    </>
  );
}

function Listening({ service }: { service: ServiceOf<"streamelements"> }): ReactElement {
  const now = useNow(30_000);
  return <Banner tone="good" {...seListening(service, now)} asWritten className="don-words" />;
}

/**
 * Where the JWT is, the box to paste it in, and Connect. `compact`: the wizard's open row. `changing`:
 * a JWT is kept already, so Cancel goes back to the page.
 */
export function PasteJwt({
  service,
  actions,
  offline,
  onDone,
  changing,
  compact,
}: Pick<SeProps, "service" | "actions" | "offline"> & { onDone: () => void; changing?: boolean; compact?: boolean }): ReactElement {
  const bridge = useBridge();
  const id = useId();
  const [token, setToken] = useState("");
  const [refusal, setRefusal] = useState<string | null>(null);
  const [busy, run] = useBusy();
  const box = useRef<HTMLInputElement>(null);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  const checking = busy || service.status === "connecting";

  const connect = async (sent: string): Promise<void> => {
    setRefusal(null);
    try {
      const outcome = await bridge.request("donations.streamElementsConnect", { token: sent });
      if (outcome.ok) {
        if (here.current) onDone();
      } else if (here.current) {
        setRefusal(outcome.message);
        box.current?.focus();
      }
      // The page was left while it was being tried: the answer is a notice instead.
      else actions.refused(outcome.message);
    } catch (err) {
      actions.problem("StreamElements could not be connected", err);
    }
  };
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (checking || offline) return;
    const sent = token.trim();
    if (sent === "") return void box.current?.focus();
    // Out of the page as soon as it is on its way.
    setToken("");
    void run(() => connect(sent));
  };
  const muted = compact ? "small dim" : "muted";

  return (
    <form className="col don-connect" onSubmit={submit} aria-describedby={`${id}-where`}>
      {compact ? (
        <label htmlFor={`${id}-jwt`}>
          <b>Your StreamElements JWT</b>
        </label>
      ) : (
        <h2 className="sec-title">{changing ? "Paste your new JWT" : "Paste your StreamElements JWT"}</h2>
      )}
      <ol className={`${muted} don-se-where`} id={`${id}-where`}>
        <li>
          Sign in to your dashboard on StreamElements' website.{" "}
          {!compact && (
            <a href={STREAMELEMENTS_SITE} target="_blank" rel="noopener noreferrer">
              Open StreamElements
            </a>
          )}
        </li>
        <li>Click your picture at the top right, then your channel's name, and choose the channel.</li>
        <li>
          Copy the token called <b>JWT</b>. The Overlay Token won't work.
        </li>
      </ol>
      <p className="small muted">
        If your StreamElements account has more than one platform linked, such as Twitch and YouTube, switch to your Twitch one from the same menu first: each
        has its own token.
      </p>
      <div className="row">
        <input
          ref={box}
          id={`${id}-jwt`}
          className="input mono grow"
          type="password"
          spellCheck={false}
          autoComplete="off"
          maxLength={4000}
          placeholder="Paste it here"
          aria-label="Your StreamElements JWT"
          aria-invalid={refusal ? "true" : undefined}
          value={token}
          disabled={offline}
          onChange={(event) => {
            setToken(event.currentTarget.value);
            setRefusal(null);
          }}
        />
        {changing && <Button label="Keep the one I have" variant="ghost" onClick={onDone} />}
        <Button label="Connect" type="submit" variant="primary" busy={checking} disabled={offline} />
      </div>
      <p className="small muted">
        Treat it like a password: it opens your whole StreamElements account. ShowSteward stores it locally, in Windows' secure store, where we have no access
        to it.
      </p>
      {checking && (
        <p className="small muted" role="status">
          Checking it with StreamElements.
        </p>
      )}
      {refusal && (
        <div role="alert">
          <Banner tone="warn" {...refusalWords(refusal)} asWritten />
        </div>
      )}
    </form>
  );
}

/** What ShowSteward does with the JWT, and what it doesn't. */
export function AboutJwt(): ReactElement {
  return (
    <div className="card col don-relay">
      <div className="row">
        <Icon name="shield" />
        <h2 className="sec-title">What ShowSteward does with it</h2>
      </div>
      <p className="muted">
        It listens for tips, and nothing else. It never changes anything on StreamElements, and your JWT is stored locally, only in Windows' secure store on
        this PC, where we have no access to it. It is never in set-up files, support bundles or logs. Your follows, subscriptions and cheers come from Twitch
        itself, so StreamElements' copies of them are ignored and nothing plays twice. StreamElements doesn't keep tips for apps to collect later, so one made
        while ShowSteward is closed shows on StreamElements but doesn't play here.
      </p>
      <div className="row wrap">
        <Chip icon="lock">Stored locally: we have no access to it</Chip>
        <Chip icon="dollar">Tips only</Chip>
        <Chip icon="eyeoff">Donors' email addresses thrown away</Chip>
      </div>
    </div>
  );
}
