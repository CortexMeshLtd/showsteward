/**
 * The Stream info panel (D-24-panels): the stream's title in full, its category, and while live the viewers and how
 * long it has run. Edit opens Stream info (D-23, status/stream-info-dialog.tsx); what is saved there, from this panel
 * or the top bar, shows at once (lesson 75). Before Twitch is connected it offers Connect Twitch (D-25). The figures sit side
 * by side in a wide panel and one to a row in a narrow one, by the panel's own width (lesson 188).
 *
 * A dashboard panel ("Add a panel", D-24). The title comes from `streamInfo.get` (Twitch), read when the panel opens,
 * when the category changes on `streamStats.state` (a change made elsewhere), when the background
 * service comes back, and every few minutes, as a title changed on Twitch's own site sends no word (lesson 84). Open in
 * several windows (D-61), they pass on what Twitch says and what is saved, so only one of them asks each time. The rest
 * follows `streamStats.state` and `stream.live`.
 */
import { useEffect, useRef, useState, type ReactElement } from "react";
import type { StreamInfo, TwitchAuthState } from "@showsteward/protocol";
import { Button } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { errorWords } from "../connections/twitch-shared.js";
import { useNow } from "../connections/use-now.js";
import { hearWindows, tellWindows } from "../shell/between-windows.js";
import { onStreamInfoSaved, StreamInfoDialog } from "../status/stream-info-dialog.js";
import { channelSignedIn, ConnectTwitch } from "./ads-panel.js";
import { PanelHead } from "./panel-frame.js";
import { streamFacts, titleShown } from "./stream-panels-format.js";

/** How often the title is read again while the panel shows. */
const READ_AGAIN_MS = 5 * 60_000;

export function StreamInfoPanel({ connection, auth }: { connection: ConnectionState | null; auth: TwitchAuthState | null }): ReactElement {
  const bridge = useBridge();
  const connected = connection === "connected";
  const signedIn = channelSignedIn(auth);
  const account = auth?.broadcaster.status === "signed-in" ? (auth.broadcaster.account?.userId ?? null) : null;
  const stream = useTopic("stream.live");
  const stats = useTopic("streamStats.state");
  const [info, setInfo] = useState<StreamInfo | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [round, setRound] = useState(0);
  const live = connected ? (stream?.live ?? null) : null;
  const now = useNow(live === true ? 1_000 : null);
  const shownStats = connected && signedIn ? stats : null;
  const category = shownStats?.category ?? null;

  /** Goes up with every save: a read asked for before it is older than what was saved (lesson 75). */
  const saves = useRef(0);
  /** When another window's panel last passed on what Twitch said. */
  const heardAt = useRef(0);
  useEffect(() => {
    if (!connected || !signedIn) return;
    // An answer for another account, or one that comes after the next question, is thrown away (lesson 18).
    let current = true;
    const read = (): void => {
      const asked = saves.current;
      void bridge.request("streamInfo.get", {}).then(
        (got) => {
          if (!current || asked !== saves.current) return;
          setInfo(got);
          setProblem(null);
          if (account) tellWindows({ what: "stream-info", account, info: got, saved: false });
        },
        (err: unknown) => current && asked === saves.current && setProblem(errorWords(err)),
      );
    };
    read();
    const timer = setInterval(() => {
      if (Date.now() - heardAt.current >= READ_AGAIN_MS) read();
    }, READ_AGAIN_MS);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [bridge, connected, signedIn, round, category, account]);
  // Saved from this panel's Edit or the top bar's Stream info: shown at once, as saved.
  useEffect(
    () =>
      onStreamInfoSaved((saved) => {
        saves.current++;
        setInfo(saved);
        setProblem(null);
      }),
    [],
  );
  // Read or saved in another window: the same here.
  useEffect(
    () =>
      hearWindows("stream-info", (said) => {
        if (said.account !== account) return;
        if (said.saved) saves.current++;
        heardAt.current = Date.now();
        setInfo(said.info);
        setProblem(null);
      }),
    [account],
  );
  // Another account's title is never shown, not even for a moment.
  useEffect(() => {
    setInfo(null);
    setProblem(null);
  }, [account]);

  const edit = (): void => setEditing(true);
  const canEdit = connected && signedIn === true;

  let body: ReactElement;
  if (!connected)
    body = (
      <p className="small muted sinfo-note" role="status">
        Stream info shows here again once ShowSteward&apos;s background service is back.
      </p>
    );
  else if (signedIn === false) body = <ConnectTwitch icon="edit" title="Connect Twitch to see your stream info" auth={auth} />;
  else if (!info && problem)
    body = (
      <div className="sinfo-note row wrap">
        <span className="small muted grow" role="alert">
          Twitch did not say what your stream info is. {problem}
        </span>
        <Button label="Try again" size="sm" onClick={() => setRound((n) => n + 1)} />
      </div>
    );
  else if (!info)
    body = (
      <p className="small muted sinfo-note" role="status">
        Asking Twitch for your stream info…
      </p>
    );
  else {
    const title = titleShown(info.title);
    // The category read with the title (or just saved); a change made elsewhere shows on `streamStats.state` first, and the
    // title is read again then (above).
    const facts = streamFacts(info.category?.name ?? null, live, stream?.startedAt ?? null, shownStats?.viewers ?? null, now);
    body = (
      <div className="sinfo-body">
        <p className={title ? "sinfo-title" : "sinfo-title muted"}>{title ?? "No title set"}</p>
        <dl className="sinfo-facts">
          {facts.map((f) => (
            <div key={f.key} className="sinfo-fact" data-fact={f.key}>
              <dt className="muted">{f.label}</dt>
              <dd>
                <b className={f.num ? "num" : undefined}>{f.value}</b>
              </dd>
            </div>
          ))}
        </dl>
      </div>
    );
  }

  return (
    <section className="panel sinfo-panel live-data" aria-labelledby="sinfo-panel-title">
      {/* UX-009: one row; narrow, Edit becomes its icon, then moves into the More menu as "Edit". */}
      <PanelHead
        titleId="sinfo-panel-title"
        title="Stream info"
        actions={
          canEdit
            ? [
                {
                  key: "edit",
                  priority: 10,
                  shortens: true,
                  render: (short) => (
                    <Button label="Edit" icon="edit" iconOnly={short} title="Edit title, category and tags" variant="ghost" size="sm" onClick={edit} />
                  ),
                  menu: () => [{ label: "Edit", icon: "edit", onSelect: edit }],
                },
              ]
            : []
        }
      />
      {body}
      {editing && <StreamInfoDialog auth={auth} onClose={() => setEditing(false)} />}
    </section>
  );
}
