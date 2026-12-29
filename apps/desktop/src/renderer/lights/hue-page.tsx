/**
 * S-53 Philips Hue lights (Studio, Connections, Integrations), mock-up docs/v2/mockups/studio.html "S-53",
 * decision record 63: finding the bridge (the home network, then Signify's bridge finder, then its address
 * typed), the 18 or over tick, pressing its button within 30 seconds, the one-time note about light effects;
 * then the bridge, what rules can use and which rules use it.
 *
 * Everything follows `hue.state`. The bridge's key never comes to the page.
 */
import { useEffect, useId, useRef, useState, type CSSProperties, type FormEvent, type ReactElement } from "react";
import { HUE_ACTION, type HueState } from "@showsteward/protocol";
import { Banner, Button, Chip, Icon, PageColumns, PageHeader, SettingRow, useBusy, useConfirm, useToaster, spell } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { useNow } from "../connections/use-now.js";
import { useHeadingFocus } from "../donations/use-donations.js";
import { studioCrumbs } from "../studio/studio-routes.js";
import { bridgeLine, bridgeTitle, countdown, foundHeading, groupsLine, hueBanner, hueChip, triedWords, tryChoices } from "./lights-format.js";
import { CountRow, UsedBy } from "./lights-parts.js";
import { useCall, useLightsUses } from "./use-lights.js";

const LEAD = "Rules and commands can turn your lights on and off, change their colour, recall a scene and flash them.";

/** Which of the page's states is showing, so that the keyboard follows when it changes. */
function pageOf(state: HueState | null): string {
  if (state === null) return "loading";
  if (!state.bridge || state.finding.phase !== "idle" || state.pairing) return state.pairing ? "pairing" : "find";
  return state.effectsNoteSeen ? "connected" : "note";
}

export function HuePage({ connection }: { connection: ConnectionState | null }): ReactElement {
  const state = useTopic("hue.state");
  const offline = connection !== "connected";
  const page = pageOf(state);
  const heading = useHeadingFocus(page);
  const bridge = useBridge();
  const toaster = useToaster();
  const call = useCall();
  const [ask, dialog] = useConfirm();
  const [leaving, leave] = useBusy();

  // With no bridge, opening the page looks for one at once.
  const looked = useRef(false);
  useEffect(() => {
    if (looked.current || offline || !state || state.bridge || state.finding.phase !== "idle" || state.pairing || !state.available) return;
    looked.current = true;
    void call(() => bridge.request("hue.find", {}), "Couldn't look for your Hue Bridge");
  }, [bridge, call, offline, state]);

  const disconnect = async (): Promise<void> => {
    const yes = await ask({
      title: "Disconnect your Hue Bridge?",
      body: "ShowSteward forgets the bridge's key. Steps that use the lights need a look until you pair again.",
      confirmLabel: "Disconnect",
    });
    if (!yes) return;
    await leave(async () => {
      const done = await call(() => bridge.request("hue.disconnect", {}), "Your Hue Bridge is still connected");
      if (done) toaster.show({ kind: "done", title: "Disconnected. Steps that used the lights now need a look." });
    });
  };

  const finding = page === "find" || page === "pairing";
  return (
    <section className="don-page don-service lt-page" data-stale={offline ? "true" : undefined} aria-labelledby="lt-hue-title">
      <PageHeader
        title="Philips Hue lights"
        headingId="lt-hue-title"
        headingRef={heading}
        crumbs={studioCrumbs("integrations", { label: "Philips Hue lights" })}
        lead={LEAD}
        actions={
          state?.bridge && (
            <Button label="Disconnect" variant="ghost" size="sm" className="danger" busy={leaving} disabled={offline} onClick={() => void disconnect()} />
          )
        }
      />
      {state === null ? (
        <p className="muted" role="status">
          <Icon name="clock" size="sm" /> {offline ? "Waiting for the background service." : "One moment…"}
        </p>
      ) : (
        <>
          {!state.available && (
            <Banner
              tone="info"
              title="Philips Hue lights are switched off in this copy of ShowSteward"
              text="It is a copy made for testing, so it never reaches your lights."
            />
          )}
          {finding ? (
            <HueFind state={state} offline={offline || !state.available} />
          ) : page === "note" ? (
            <EffectsNote offline={offline} />
          ) : (
            <HueConnected state={state} offline={offline} />
          )}
        </>
      )}
      {dialog}
    </section>
  );
}

// ---------------------------------------------------------------- finding and pairing

function HueFind({ state, offline }: { state: HueState; offline: boolean }): ReactElement {
  const id = useId();
  const bridge = useBridge();
  const call = useCall();
  const [address, setAddress] = useState("");
  const [busy, run] = useBusy();
  const box = useRef<HTMLInputElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const { finding, pairing, pairFailed } = state;
  // Lesson 168: the tick goes once it is ticked, and hands the focus to Next, or to the address when Next can't take it.
  const ticked = useRef(false);
  useEffect(() => {
    if (!state.adult || !ticked.current) return;
    ticked.current = false;
    if (next.current && !next.current.disabled) next.current.focus();
    else box.current?.focus();
  }, [state.adult]);
  const found = finding.found;
  const looking = finding.phase === "looking";

  const pair = (bridges: string[]): Promise<unknown> => call(() => bridge.request("hue.pair", { bridges }), "Couldn't start pairing");
  const lookAgain = (): void => void run(() => call(() => bridge.request("hue.find", {}), "Couldn't look for your Hue Bridge"));
  const typed = (event: FormEvent): void => {
    event.preventDefault();
    if (busy) return;
    const wanted = address.trim();
    if (wanted === "") {
      box.current?.focus();
      return;
    }
    void run(async () => {
      const after = await call(() => bridge.request("hue.find", { address: wanted }), "Couldn't reach that address");
      const hit = after?.finding.found.find((f) => f.via === "typed" || f.address === wanted);
      if (after && hit && after.adult) await pair([hit.id]);
    });
  };

  if (pairing) return <PairWait endsAt={pairing.endsAt} offline={offline} />;

  return (
    <>
      {pairFailed?.kind === "no-press" ? (
        <Banner
          tone="warn"
          title="The bridge didn't hear its button"
          text="Press Try again, then the button on the bridge within 30 seconds."
          actions={
            <Button label="Try again" size="sm" disabled={offline || found.length === 0 || !state.adult} onClick={() => void pair(found.map((f) => f.id))} />
          }
        />
      ) : pairFailed ? (
        <Banner tone="warn" title="Pairing didn't work" text={pairFailed.reason} asWritten />
      ) : null}
      {finding.phase === "done" && found.length === 0 && (
        <Banner
          tone="info"
          title="No Hue Bridge found"
          text="Check it is plugged in, its second light is on, and it is on the same network as this PC. Look again searches your network now; Signify's bridge finder can be asked once every 15 minutes."
          actions={
            <>
              <Button label="Look again" size="sm" busy={busy} disabled={offline} onClick={lookAgain} />
              <Button label="Type its address" variant="ghost" size="sm" onClick={() => box.current?.focus()} />
            </>
          }
        />
      )}
      <div className="card col lt-connect" role="group" aria-labelledby={`${id}-t`}>
        <b id={`${id}-t`}>Connect your Philips Hue lights</b>
        {looking ? (
          <span className="small muted" role="status">
            Looking on your home network…
          </span>
        ) : (
          found.length > 0 && <span className="small muted">{foundHeading(found.length)}</span>
        )}
        {found.length > 0 && (
          <div className="panel">
            <div className="list" role="list" aria-label="Bridges found">
              {found.map((f) => (
                <div className="item" role="listitem" key={f.id}>
                  <Icon name="bulb" size="sm" />
                  <div className="grow">
                    <div className="t">{bridgeTitle(f.name)}</div>
                    <div className="s mono">{f.address}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
        {!state.adult && (
          <label className="check small">
            <input
              type="checkbox"
              className="box"
              checked={false}
              disabled={offline}
              onChange={() => {
                ticked.current = true;
                void call(() => bridge.request("hue.adult", {}), "Not saved");
              }}
            />
            <span>I'm 18 or over, as Signify's terms for Hue ask</span>
          </label>
        )}
        <div className="row lt-wrap">
          <Button
            ref={next}
            label="Next"
            variant="primary"
            size="sm"
            disabled={offline || !state.adult || found.length === 0}
            onClick={() => void pair(found.map((f) => f.id))}
          />
          <span className="small muted">Then press the button on the one you want.</span>
        </div>
        <div className="divider lt-divider" />
        <form className="col lt-typed" onSubmit={typed} noValidate>
          <label className="small muted" htmlFor={`${id}-a`}>
            Not listed? Type its address.
          </label>
          <div className="row">
            <input
              ref={box}
              id={`${id}-a`}
              className="input grow"
              placeholder="For example 192.168.1.40"
              aria-label="The bridge's address"
              aria-invalid={finding.problem ? "true" : undefined}
              aria-describedby={finding.problem ? `${id}-e` : undefined}
              maxLength={300}
              spellCheck={false}
              value={address}
              onChange={(event) => setAddress(event.currentTarget.value)}
            />
            <Button label="Connect" type="submit" size="sm" busy={busy} disabled={offline} />
          </div>
          {finding.problem && (
            <span className="error" id={`${id}-e`} role="alert">
              {finding.problem}
            </span>
          )}
        </form>
      </div>
    </>
  );
}

/** The ring while the bridge waits for its button. */
function PairWait({ endsAt, offline }: { endsAt: number; offline: boolean }): ReactElement {
  const now = useNow(1000);
  const bridge = useBridge();
  const call = useCall();
  const left = countdown(endsAt, now);
  const share = Math.min(100, Math.max(0, (left.left / 30) * 100));
  return (
    <div className="card col lt-pair">
      <div className="lt-ring" role="img" aria-label={left.label} style={{ "--lt-ring": `${share}%` } as CSSProperties}>
        <span aria-hidden="true">{left.text}</span>
      </div>
      <b>Press the button on your Hue Bridge</b>
      <span className="small muted">
        The big round button on top of the bridge you want, within 30 seconds. ShowSteward connects by itself once it is pressed.
      </span>
      <Button
        label="Stop looking"
        variant="ghost"
        size="sm"
        disabled={offline}
        onClick={() => void call(() => bridge.request("hue.cancelPair", {}), "Couldn't cancel")}
      />
    </div>
  );
}

/** Once, before the lights are first used, as Signify's terms ask. */
function EffectsNote({ offline }: { offline: boolean }): ReactElement {
  const id = useId();
  const bridge = useBridge();
  const call = useCall();
  const [busy, run] = useBusy();
  return (
    <div className="card col lt-connect" role="group" aria-labelledby={`${id}-t`}>
      <b id={`${id}-t`}>About light effects</b>
      <span className="small muted">
        {spell(
          "Flashing lights and fast colour changes can cause discomfort, and in rare cases seizures. If they do, for you or anyone in the room, stop using them.",
        )}
      </span>
      <div className="row">
        <Button
          label="OK"
          variant="primary"
          size="sm"
          busy={busy}
          disabled={offline}
          onClick={() => void run(() => call(() => bridge.request("hue.noteSeen", {}), "Not saved"))}
        />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- connected

function HueConnected({ state, offline }: { state: HueState; offline: boolean }): ReactElement {
  const id = useId();
  const bridge = useBridge();
  const toaster = useToaster();
  const call = useCall();
  const now = useNow(60_000);
  const uses = useLightsUses(HUE_ACTION, !offline);
  const [reading, read] = useBusy();
  const [trying, tryIt] = useBusy();
  const choices = tryChoices(state.lists);
  const [chosen, setChosen] = useState("");
  const pick = choices.find((c) => c.value === chosen) ?? choices[0];
  const chip = hueChip(state);
  const banner = hueBanner(state);
  const paired = state.bridge!;
  const lists = state.lists;

  const findAgain = (): void => void call(() => bridge.request("hue.find", {}), "Couldn't look for your Hue Bridge");
  const readAgain = (): Promise<unknown> =>
    read(async () => {
      const after = await call(() => bridge.request("hue.refresh", {}), "Couldn't read the lists");
      const l = after?.lists;
      // Not answering, or a different bridge: the banner says so, not a done.
      if (l && after.health === "connected")
        toaster.show({
          kind: "done",
          title: `Read again from your bridge: ${l.rooms.length} ${l.rooms.length === 1 ? "room" : "rooms"}, ${l.zones.length} ${l.zones.length === 1 ? "zone" : "zones"}, ${l.lights.length} ${l.lights.length === 1 ? "light" : "lights"}, ${l.scenes.length} ${l.scenes.length === 1 ? "scene" : "scenes"}`,
        });
    });
  const flash = (): Promise<unknown> =>
    tryIt(async () => {
      if (!pick) return;
      const result = await call(() => bridge.request("hue.try", { target: { kind: pick.kind, id: pick.id, name: pick.name } }), "The lights didn't flash");
      if (!result) return;
      if (result.ok) toaster.show({ kind: "done", title: triedWords(pick.name) });
      else toaster.show({ kind: "problem", title: "The lights didn't flash", text: result.reason ?? undefined });
    });

  return (
    <>
      {banner && (
        // As written: the words hold the bridge's address.
        <Banner
          tone="warn"
          title={banner.title}
          text={banner.text}
          asWritten
          actions={
            banner.fix === "pair" ? (
              <Button label="Pair again" size="sm" disabled={offline} onClick={findAgain} />
            ) : (
              <>
                <Button label="Try again" size="sm" busy={reading} disabled={offline} onClick={() => void readAgain()} />
                <Button label="Find it again" variant="ghost" size="sm" disabled={offline} onClick={findAgain} />
              </>
            )
          }
        />
      )}
      <div className="lt-two page-beside">
        <PageColumns beside className="lt-main">
          <section className="col lt-sect" aria-labelledby={`${id}-b`}>
            <h2 className="lt-h" id={`${id}-b`}>
              Your bridge
            </h2>
            <div className="card setting-list lt-card">
              <SettingRow
                title={<>{bridgeTitle(paired.name)}</>}
                text={<>{bridgeLine(paired, now)}</>}
                control={
                  chip && (
                    <Chip tone={chip.tone} icon={chip.icon}>
                      {chip.text}
                    </Chip>
                  )
                }
              />
              <SettingRow
                title="Try your lights"
                text="The room dims and brightens once, so you can see which it is"
                control={
                  <span className="row lt-try">
                    <select
                      className="select lt-try-select"
                      aria-label="Room to flash"
                      value={pick?.value ?? ""}
                      disabled={choices.length === 0}
                      onChange={(event) => setChosen(event.currentTarget.value)}
                    >
                      {choices.length === 0 && <option value="">No rooms yet</option>}
                      {choices.map((c) => (
                        <option key={c.value} value={c.value}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                    <Button
                      label="Flash it"
                      variant="ghost"
                      size="sm"
                      busy={trying}
                      disabled={offline || !pick || state.health !== "connected"}
                      onClick={() => void flash()}
                    />
                  </span>
                }
              />
            </div>
            <p className="small dim lt-note">ShowSteward works with Philips Hue. It isn't made by Signify, who make Philips Hue.</p>
          </section>
          <section className="col lt-sect" aria-labelledby={`${id}-u`}>
            <div className="row lt-sect-head">
              <h2 className="lt-h grow" id={`${id}-u`}>
                What your rules can use
              </h2>
              <Button
                label="Read the lists again"
                icon="refresh"
                variant="ghost"
                size="sm"
                busy={reading}
                disabled={offline}
                onClick={() => void readAgain()}
              />
            </div>
            {lists ? (
              <div className="card setting-list lt-card">
                <CountRow title="Rooms" text={groupsLine(lists.rooms, "None yet: rooms are made in the Hue app")} count={lists.rooms.length} />
                <CountRow title="Zones" text={groupsLine(lists.zones, "None yet: zones are made in the Hue app")} count={lists.zones.length} />
                <CountRow title="Lights" text="Each one can also be chosen on its own" count={lists.lights.length} />
                <CountRow title="Hue scenes" text="The scenes made in the Hue app, such as Energise and Party" count={lists.scenes.length} />
              </div>
            ) : (
              <p className="small muted" role="status">
                {state.health === "connected" || state.health === "checking"
                  ? "Reading the lists from your bridge…"
                  : "The lists are read once the bridge answers."}
              </p>
            )}
            <p className="small dim lt-note">
              Rooms, zones and scenes are made in the Hue app. ShowSteward reads them when it starts and when you open a step.
            </p>
          </section>
        </PageColumns>
        <UsedBy
          uses={uses}
          none="No rule or command uses the lights yet. Add a Philips Hue lights step to one, under Lights and other apps."
          note="If the bridge doesn't answer during a stream, these steps are skipped and Activity says so. Nothing else waits for the lights."
        />
      </div>
    </>
  );
}
