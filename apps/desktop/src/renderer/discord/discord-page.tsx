/**
 * S-47 Discord (Studio, Connections, Integrations), mock-up docs/v2/mockups/studio.html "S-47": paste a
 * webhook's address and a test is posted; then the channel, the four posts with their switches and words,
 * who gets pinged, and beside them the post that you went live as Discord shows it.
 *
 * The address goes to the Core once, through discord.connect, and never comes back: the page shows the
 * webhook's name in Discord and the address's last four letters. Everything else follows `discord.state`.
 */
import { useId, useRef, useState, type FormEvent, type ReactElement } from "react";
import {
  DISCORD_DEFAULT_WORDS,
  DISCORD_LIMITS,
  DISCORD_PING_WORDS,
  DISCORD_PINGS,
  DISCORD_PLACEHOLDERS,
  DISCORD_POST_WORDS,
  DISCORD_POSTS,
  discordRoleIdSchema,
  type DiscordMessage,
  type DiscordPing,
  type DiscordPost,
  type DiscordResult,
  type DiscordState,
} from "@showsteward/protocol";
import { autofocus, Banner, Button, Dialog, Icon, PageColumns, PageHeader, SettingRow, Switch, useBusy, useConfirm, useToaster, spell } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { Choice } from "../chat-filters/parts.js";
import { timeOfDay } from "../clock.js";
import { failureText } from "../commands/commands-format.js";
import { useHeadingFocus } from "../donations/use-donations.js";
import { studioCrumbs } from "../studio/studio-routes.js";
import { asDiscordShows, discordFailedTitle, postsTo, waitingLine } from "./discord-format.js";
import { useDiscord, useDiscordPreview, type DiscordData } from "./use-discord.js";

const PING_OPTIONS = DISCORD_PINGS.map((value) => ({ value, label: DISCORD_PING_WORDS[value] }));

export function DiscordPage({ connection }: { connection: ConnectionState | null }): ReactElement {
  const data = useDiscord();
  const offline = connection !== "connected";
  const { state } = data;
  const [ask, dialog] = useConfirm();
  const [leaving, leave] = useBusy();
  const bridge = useBridge();
  const toaster = useToaster();
  const heading = useHeadingFocus(state === null ? "loading" : state.hook ? "connected" : "connect");

  const disconnect = async (): Promise<void> => {
    const yes = await ask({
      title: "Disconnect Discord?",
      body: "ShowSteward stops posting to your channel and forgets the address. The webhook stays in Discord: delete it there if you don't want it any more.",
      confirmLabel: "Disconnect",
    });
    if (!yes) return;
    await leave(async () => {
      try {
        await bridge.request("discord.disconnect", {});
        toaster.show({ kind: "done", title: "Discord disconnected" });
      } catch (err) {
        toaster.show({ kind: "problem", title: "Discord is still connected", text: failureText(err, "change") });
      }
    });
  };

  return (
    <section className="don-page don-service dsc-page" data-stale={offline ? "true" : undefined} aria-labelledby="dsc-title">
      <PageHeader
        title="Discord"
        headingId="dsc-title"
        headingRef={heading}
        crumbs={studioCrumbs("integrations", { label: "Discord" })}
        lead="Tells your server when you go live, and more. Each one starts switched off."
        actions={
          state?.hook && (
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
              title="Posting to Discord is switched off in this copy of ShowSteward"
              text="It is a copy made for testing, so it never reaches Discord."
            />
          )}
          {state.hook ? (
            <Connected data={data} state={state} offline={offline} />
          ) : (
            <Connect title="Connect a Discord channel" offline={offline || !state.available} />
          )}
        </>
      )}
      {dialog}
    </section>
  );
}

// ---------------------------------------------------------------- the first time, and a new address

function Connect({ title, offline, onCancel }: { title: string; offline: boolean; onCancel?: () => void }): ReactElement {
  const id = useId();
  const bridge = useBridge();
  const toaster = useToaster();
  const [address, setAddress] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, run] = useBusy();
  const box = useRef<HTMLInputElement>(null);

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (busy) return;
    if (address.trim() === "") {
      setProblem("Paste the webhook's address first.");
      box.current?.focus();
      return;
    }
    void run(async () => {
      let result: DiscordResult;
      try {
        result = await bridge.request("discord.connect", { address });
      } catch (err) {
        setProblem(failureText(err, "change"));
        return;
      }
      if (result.ok) {
        setAddress("");
        setProblem(null);
        toaster.show({ kind: "done", title: "Connected. A test was posted in your Discord channel." });
        onCancel?.();
      } else if (result.kept) {
        // Kept, but the test didn't arrive: the page shows the connected channel, and says why. The Core says
        // whether the new address was kept; an old one still connected is no sign of it (DISC4-8).
        setAddress("");
        toaster.show({ kind: "warning", title: "Connected", text: result.reason });
        onCancel?.();
      } else {
        setProblem(result.reason);
        box.current?.focus();
      }
    });
  };

  return (
    <form className="card col dsc-connect" aria-labelledby={`${id}-title`} onSubmit={submit}>
      <h2 className="sec-title" id={`${id}-title`}>
        {title}
      </h2>
      <ol className="small muted dsc-steps">
        <li>In Discord, open the channel's settings (the cog beside its name).</li>
        <li>Press Integrations, then Webhooks, then New Webhook.</li>
        <li>Press Copy Webhook URL, and paste it here.</li>
      </ol>
      <input
        ref={box}
        className="input mono"
        type="text"
        autoComplete="off"
        spellCheck={false}
        placeholder="https://discord.com/api/webhooks/…"
        aria-label="Webhook address"
        aria-invalid={problem !== null || undefined}
        aria-describedby={problem ? `${id}-problem` : undefined}
        maxLength={500}
        value={address}
        onChange={(event) => {
          setAddress(event.currentTarget.value);
          setProblem(null);
        }}
      />
      {problem && (
        <p id={`${id}-problem`} className="small dsc-problem" role="alert">
          {problem}
        </p>
      )}
      <div className="row">
        <Button type="submit" label="Connect and send a test" variant="primary" busy={busy} disabled={offline} />
        {onCancel && <Button label="Keep the one I have" variant="ghost" onClick={onCancel} />}
      </div>
    </form>
  );
}

// ---------------------------------------------------------------- once it is connected

function Connected({ data, state, offline }: { data: DiscordData; state: DiscordState; offline: boolean }): ReactElement {
  const ids = useId();
  const [pasting, setPasting] = useState(false);
  const [words, setWords] = useState<DiscordPost | null>(null);
  const changeButton = useRef<HTMLButtonElement>(null);
  const waiting = waitingLine(state);
  const stopPasting = (): void => {
    setPasting(false);
    requestAnimationFrame(() => changeButton.current?.focus());
  };
  return (
    <>
      {state.needs && !pasting && (
        <div role="alert">
          <Banner
            tone="warn"
            title={state.needs === "gone" ? "Discord says this address is gone" : "The address isn't on this PC any more"}
            text={
              state.needs === "gone"
                ? "Someone deleted it in Discord. Your stream isn't affected."
                : "It was kept with your passwords, and isn't there now. Your stream isn't affected."
            }
            actions={<Button label="Paste a new one" size="sm" disabled={offline} onClick={() => setPasting(true)} />}
          />
        </div>
      )}
      {!state.needs && state.failed && (
        <div role="status">
          <Banner tone="warn" title={discordFailedTitle(state.failed)} text={state.failed.reason} asWritten />
        </div>
      )}
      {pasting && <Connect title={state.needs ? "Paste a new address" : "Change the address"} offline={offline} onCancel={stopPasting} />}
      <div className="dsc-grid page-beside">
        <PageColumns beside className="dsc-main">
          <section className="sec" aria-labelledby={`${ids}-channel`}>
            <h2 id={`${ids}-channel`}>Your channel</h2>
            <div className="card setting-list dsc-card-list">
              <SettingRow
                title="Posts to"
                text={<>{postsTo(state)}</>}
                control={() => <ChannelButtons offline={offline} onChange={() => setPasting(true)} changeRef={changeButton} />}
              />
            </div>
            {waiting && (
              <p className="small muted" role="status">
                {waiting} If Discord doesn't answer, it is tried for 10 minutes.
              </p>
            )}
          </section>
          <section className="sec" aria-labelledby={`${ids}-posts`}>
            <h2 id={`${ids}-posts`}>What to post</h2>
            <div className="card setting-list dsc-card-list">
              {DISCORD_POSTS.map((post) => (
                <SettingRow
                  key={post}
                  title={DISCORD_POST_WORDS[post].title}
                  text={DISCORD_POST_WORDS[post].text}
                  control={(names) => (
                    <span className="row">
                      <Button
                        label="Change the words"
                        variant="ghost"
                        size="sm"
                        aria-label={`Change the words: ${DISCORD_POST_WORDS[post].title}`}
                        onClick={() => setWords(post)}
                      />
                      <Switch
                        label={DISCORD_POST_WORDS[post].title}
                        aria-describedby={names["aria-describedby"]}
                        on={state.posts[post].on}
                        disabled={offline}
                        onChange={(on) => void data.save({ post: { post, on } })}
                      />
                    </span>
                  )}
                />
              ))}
            </div>
          </section>
          <section className="sec" aria-labelledby={`${ids}-pinged`}>
            <h2 id={`${ids}-pinged`}>Who gets pinged</h2>
            <Pinged data={data} state={state} offline={offline} />
          </section>
        </PageColumns>
        <LivePreview state={state} offline={offline} />
      </div>
      {words && <WordsDialog post={words} state={state} offline={offline} onDone={() => setWords(null)} />}
    </>
  );
}

function ChannelButtons({ offline, onChange, changeRef }: { offline: boolean; onChange: () => void; changeRef: React.Ref<HTMLButtonElement> }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [busy, run] = useBusy();
  const test = (): Promise<void> =>
    run(async () => {
      try {
        const result = await bridge.request("discord.test", {});
        if (result.ok) toaster.show({ kind: "done", title: "Test posted. Look in your Discord channel." });
        else toaster.show({ kind: "problem", title: "The test didn't arrive", text: result.reason });
      } catch (err) {
        toaster.show({ kind: "problem", title: "The test wasn't sent", text: failureText(err, "change") });
      }
    });
  return (
    <>
      <Button label="Send a test" variant="ghost" size="sm" busy={busy} disabled={offline} onClick={() => void test()} />
      <Button ref={changeRef} label="Change" variant="ghost" size="sm" aria-label="Change the address" disabled={offline} onClick={onChange} />
    </>
  );
}

function Pinged({ data, state, offline }: { data: DiscordData; state: DiscordState; offline: boolean }): ReactElement {
  const id = useId();
  /** "A role…" chosen, and its id not saved yet. */
  const [picking, setPicking] = useState(false);
  const [role, setRole] = useState(state.ping.role ?? "");
  const [problem, setProblem] = useState<string | null>(null);
  const shown: DiscordPing = picking ? "role" : state.ping.who;
  const saveRole = async (): Promise<void> => {
    const checked = discordRoleIdSchema.safeParse(role.trim());
    if (!checked.success) {
      setProblem(checked.error.issues[0]?.message ?? "That isn't a role's id.");
      return;
    }
    if ((await data.save({ ping: { who: "role", role: checked.data } })) === null) {
      setPicking(false);
      setProblem(null);
    }
  };
  return (
    <div className="card setting-list dsc-card-list">
      <SettingRow
        title="When you go live"
        text="The other posts never ping anyone"
        control={(names) => (
          <Choice
            className="dsc-ping"
            {...names}
            value={shown}
            options={PING_OPTIONS}
            disabled={offline}
            onChange={(who) => {
              setProblem(null);
              if (who === "role" && !state.ping.role) return setPicking(true);
              setPicking(false);
              void data.save({ ping: { who, role: who === "role" ? state.ping.role : null } });
            }}
          />
        )}
      />
      {shown === "role" && (
        <SettingRow
          className="dsc-role"
          title="The role's id"
          text={
            <>
              In Discord, turn on Developer Mode (Settings, Advanced), then right-click the role and press Copy Role ID.
              {problem && (
                <span className="dsc-problem" role="alert">
                  {problem}
                </span>
              )}
            </>
          }
          control={(names) => (
            <span className="row">
              <input
                id={`${id}-role`}
                className="input mono dsc-role-box"
                inputMode="numeric"
                maxLength={22}
                {...names}
                aria-invalid={problem !== null || undefined}
                value={role}
                disabled={offline}
                onChange={(event) => {
                  setRole(event.currentTarget.value);
                  setProblem(null);
                }}
              />
              <Button label="Save" size="sm" disabled={offline || role.trim() === ""} onClick={() => void saveRole()} />
            </span>
          )}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- how it looks in Discord

function LivePreview({ state, offline }: { state: DiscordState; offline: boolean }): ReactElement {
  const key = JSON.stringify([state.posts.live.words, state.ping, state.hook?.name]);
  const message = useDiscordPreview("live", undefined, key, offline);
  return (
    <div className="col dsc-aside">
      <h2 className="panel-title">You went live, in Discord</h2>
      {message ? <DiscordPreview message={message} /> : <div className="dsc-msg dsc-msg-empty" aria-hidden="true" />}
      <p className="small muted">The picture is your stream's own, a minute after you start.</p>
    </div>
  );
}

function DiscordPreview({ message }: { message: DiscordMessage }): ReactElement {
  // How Discord would show it on this computer: the clock and language chosen on General.
  const time = timeOfDay(new Date());
  return (
    <div className="dsc-msg" role="img" aria-label={`How it looks in Discord: ${asDiscordShows(message.content)}`}>
      <div className="dsc-msg-name">
        {message.name}
        <em>APP</em>
        <span className="dsc-msg-time">Today at {time}</span>
      </div>
      <div className="dsc-msg-text">{asDiscordShows(message.content)}</div>
      {message.embed && (
        <div className="dsc-embed">
          <span className="dsc-embed-title">{message.embed.title}</span>
          <div className="dsc-embed-fields">
            {message.embed.fields.map((field) => (
              <span key={field.name}>
                <b>{field.name}</b>
                {asDiscordShows(field.value)}
              </span>
            ))}
          </div>
          {message.embed.picture && <div className="dsc-embed-pic" />}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- the words

function WordsDialog({ post, state, offline, onDone }: { post: DiscordPost; state: DiscordState; offline: boolean; onDone: () => void }): ReactElement {
  const id = useId();
  const bridge = useBridge();
  const toaster = useToaster();
  const dialog = useRef<HTMLDialogElement>(null);
  const [words, setWords] = useState(state.posts[post].words);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, run] = useBusy();
  const preview = useDiscordPreview(post, words, "", offline);
  const name = DISCORD_POST_WORDS[post].title;
  const changed = words !== state.posts[post].words;

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (busy) return;
    if (!changed) return void dialog.current?.close("cancel");
    if (words.trim() === "") return setProblem("Type the words to post.");
    void run(async () => {
      try {
        await bridge.request("discord.save", { post: { post, words } });
        toaster.show({ kind: "done", title: `The words for “${name}” are saved` });
        dialog.current?.close("saved");
      } catch (err) {
        setProblem(failureText(err, "save"));
      }
    });
  };

  return (
    <Dialog ref={dialog} labelledBy={`${id}-title`} size="wide" className="dialog dsc-dialog" onClose={onDone}>
      <form className="col" onSubmit={submit}>
        <h2 id={`${id}-title`}>The words for “{name}”</h2>
        <div className="field">
          <label htmlFor={`${id}-words`}>What to post</label>
          <textarea
            id={`${id}-words`}
            ref={autofocus}
            className="input dsc-words"
            rows={4}
            maxLength={DISCORD_LIMITS.words}
            aria-describedby={`${id}-fill`}
            aria-invalid={problem !== null || undefined}
            value={words}
            onChange={(event) => {
              setWords(event.currentTarget.value);
              setProblem(null);
            }}
          />
        </div>
        {problem && (
          <p className="small dsc-problem" role="alert">
            {problem}
          </p>
        )}
        <div id={`${id}-fill`} className="small muted">
          <p>These are filled in for you:</p>
          <ul className="dsc-fills">
            {DISCORD_PLACEHOLDERS[post].map((p) => (
              <li key={p.name}>
                <code>{`{${p.name}}`}</code> {spell(p.about)}
              </li>
            ))}
          </ul>
          {post === "live" && <p>Your title, category and picture go under the words, as in the preview.</p>}
        </div>
        <h3 className="dsc-dialog-h">How it looks, with an example</h3>
        {preview ? <DiscordPreview message={preview} /> : <div className="dsc-msg dsc-msg-empty" aria-hidden="true" />}
        <div className="row end">
          <Button
            label="Put back the starting words"
            variant="ghost"
            className="dsc-reset"
            disabled={words === DISCORD_DEFAULT_WORDS[post]}
            onClick={() => {
              setWords(DISCORD_DEFAULT_WORDS[post]);
              setProblem(null);
            }}
          />
          <Button label="Cancel" variant="ghost" onClick={() => dialog.current?.close("cancel")} />
          <Button type="submit" label="Save" variant="primary" busy={busy} disabled={offline} />
        </div>
      </form>
    </Dialog>
  );
}
