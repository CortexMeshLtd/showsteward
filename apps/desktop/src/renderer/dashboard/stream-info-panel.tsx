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
 * follows `streamStats.state` and `stream.live`. The Stream info icon (D-68) is the same: `useStreamInfo` for its title and
 * `StreamInfoBody` in its panel.
 */
import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";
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

/** This window's readers (the panel and the icon): what one is told, the other is too. Other windows hear by between-windows.ts. */
const readers = new Map<object, (account: string, info: StreamInfo) => void>();

export interface StreamInfoData {
  connected: boolean;
  /** Null while it isn't known whether Twitch is connected. */
  signedIn: boolean | null;
  auth: TwitchAuthState | null;
  info: StreamInfo | null;
  /** Why Twitch didn't say. */
  problem: string | null;
  /** Null while not known, or not connected. */
  live: boolean | null;
  startedAt: number | null;
  viewers: number | null;
  canEdit: boolean;
  again: () => void;
}

export function useStreamInfo(connection: ConnectionState | null, auth: TwitchAuthState | null): StreamInfoData {
  const bridge = useBridge();
  const connected = connection === "connected";
  const signedIn = channelSignedIn(auth);
  const account = auth?.broadcaster.status === "signed-in" ? (auth.broadcaster.account?.userId ?? null) : null;
  const stream = useTopic("stream.live");
  const stats = useTopic("streamStats.state");
  const [info, setInfo] = useState<StreamInfo | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const live = connected ? (stream?.live ?? null) : null;
  const shownStats = connected && signedIn ? stats : null;
  const category = shownStats?.category ?? null;

  /** Goes up with every save: a read asked for before it is older than what was saved (lesson 75). */
  const saves = useRef(0);
  /** When another reader last passed on what Twitch said. Also what this one is known by among them. */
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
          if (!account) return;
          tellWindows({ what: "stream-info", account, info: got, saved: false });
          for (const [reader, tell] of [...readers]) if (reader !== heardAt) tell(account, got);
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
  // Read by the other one in this window: the same here, so the two never differ.
  useEffect(() => {
    readers.set(heardAt, (theirs, read) => {
      if (theirs !== account) return;
      heardAt.current = Date.now();
      setInfo(read);
      setProblem(null);
    });
    return () => void readers.delete(heardAt);
  }, [account]);
  // Another account's title is never shown, not even for a moment.
  useEffect(() => {
    setInfo(null);
    setProblem(null);
  }, [account]);

  return {
    connected,
    signedIn,
    auth,
    info,
    problem,
    live,
    startedAt: stream?.startedAt ?? null,
    viewers: shownStats?.viewers ?? null,
    canEdit: connected && signedIn === true,
    again: useCallback(() => setRound((n) => n + 1), []),
  };
}

/** The title in full and the figures, which count on while it shows; or why there are none. */
export function StreamInfoBody({ data }: { data: StreamInfoData }): ReactElement {
  const { connected, signedIn, auth, info, problem, live, startedAt, viewers, again } = data;
  const now = useNow(live === true ? 1_000 : null);
  if (!connected)
    return (
      <p className="small muted sinfo-note" role="status">
        Stream info shows here again once ShowSteward&apos;s background service is back.
      </p>
    );
  if (signedIn === false) return <ConnectTwitch icon="edit" title="Connect Twitch to see your stream info" auth={auth} />;
  if (!info && problem)
    return (
      <div className="sinfo-note row wrap">
        <span className="small muted grow" role="alert">
          Twitch did not say what your stream info is. {problem}
        </span>
        <Button label="Try again" size="sm" onClick={again} />
      </div>
    );
  if (!info)
    return (
      <p className="small muted sinfo-note" role="status">
        Asking Twitch for your stream info…
      </p>
    );
  const title = titleShown(info.title);
  // The category read with the title (or just saved); a change made elsewhere shows on `streamStats.state` first, and the
  // title is read again then (above).
  const facts = streamFacts(info.category?.name ?? null, live, startedAt, viewers, now);
  return (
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

export function StreamInfoPanel({ connection, auth }: { connection: ConnectionState | null; auth: TwitchAuthState | null }): ReactElement {
  const data = useStreamInfo(connection, auth);
  const [editing, setEditing] = useState(false);
  const edit = (): void => setEditing(true);
  return (
    <section className="panel sinfo-panel live-data" aria-labelledby="sinfo-panel-title">
      {/* UX-009: one row; narrow, Edit becomes its icon, then moves into the More menu as "Edit". */}
      <PanelHead
        titleId="sinfo-panel-title"
        title="Stream info"
        actions={
          data.canEdit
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
      <StreamInfoBody data={data} />
      {editing && <StreamInfoDialog auth={auth} onClose={() => setEditing(false)} />}
    </section>
  );
}
