/**
 * The mod view in the dashboard's top bar (decision record 64):
 *
 * - D-49 "2 mods here", beside Stream info while at least one mod has the mod view open. Pressed: who, their level,
 *   phone, computer or ShowSteward, and how long, each with Take away (`modView.takeAway`); and Mod view settings, which
 *   opens S-55 in the Studio. Not shown with nobody there, nor with the mod view off. Where the bar is short (portrait, a
 *   narrow window: its "info" fold) only the icon and the number show, and its title says "2 mods on the mod view".
 * - MV-18 "Modding comedymonkey", while a channel's mod view window is open (`modView.state` channels.open). One
 *   window: pressed, it comes forward. Several: "Modding 2 channels", with the list and Close all.
 */
import { useState, type ReactElement } from "react";
import type { ModHere, ModViewState } from "@showsteward/protocol";
import { Icon, Popover, useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { useNow } from "../connections/use-now.js";
import { channelName, hereLine, hereRows, MOD_VIEW_SETTINGS_ROUTE, moddingWords, modsHere, modsHereCount, modsHereWords } from "./dash-format.js";
import { whyNot } from "../shell/why-not.js";

const NO_ANSWER = "ShowSteward's background service did not answer. Try again.";

/** D-49's chip and its list. Null with nobody on the mod view, or with it off. */
export function ModsHereChip({ state }: { state: ModViewState | null }): ReactElement | null {
  const here = modsHere(state);
  const count = modsHereCount(here);
  if (count === 0) return null;
  const words = modsHereWords(count);
  return (
    <Popover
      id="mods-here-button"
      trigger={
        <span className="mvd-chip" title={words.title}>
          <span className="dot good" aria-hidden="true" />
          <Icon name="shield" size="sm" />
          <b className="num">{count.toLocaleString("en-GB")}</b>
          <span className="topbar-words">{words.label}</span>
        </span>
      }
      triggerClass="btn ghost sm mvd-chip-button"
      triggerLabel={words.title}
      label="On the mod view now"
      className="mvd-here-pop"
    >
      {(close) => <HereList here={here} close={close} />}
    </Popover>
  );
}

function HereList({ here, close }: { here: readonly ModHere[]; close: () => void }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const now = useNow(30_000);
  const [busy, setBusy] = useState<string | null>(null);
  const takeAway = async (h: ModHere): Promise<void> => {
    const name = h.name || h.login;
    setBusy(h.userId);
    try {
      const answer = await bridge.request("modView.takeAway", { userId: h.userId });
      if (answer.ok) toaster.show({ kind: "done", title: `${name}'s access taken away` });
      else toaster.show({ kind: "problem", title: `${name}'s access wasn't taken away`, text: answer.message ?? NO_ANSWER });
    } catch (err) {
      toaster.show({ kind: "problem", title: `${name}'s access wasn't taken away`, text: whyNot(err, NO_ANSWER) });
    } finally {
      setBusy(null);
    }
  };
  return (
    <>
      <h4>On the mod view now</h4>
      <ul className="mvd-here-list">
        {hereRows(here).map((h) => (
          <li key={`${h.userId}-${h.device}`} className="row">
            <span className="dot good" aria-hidden="true" />
            <div className="grow mvd-here-who">
              <div className="truncate">{h.name || h.login}</div>
              <div className="small muted">{hereLine(h, now)}</div>
            </div>
            <button
              type="button"
              className="btn ghost sm danger"
              disabled={busy === h.userId}
              aria-label={`Take away ${h.name || h.login}'s access`}
              onClick={() => void takeAway(h)}
            >
              Take away
            </button>
          </li>
        ))}
      </ul>
      <div className="mvd-pop-foot">
        <button
          type="button"
          className="btn ghost sm"
          onClick={() => {
            close();
            void bridge.windows
              .open("studio", MOD_VIEW_SETTINGS_ROUTE)
              .catch(() => toaster.show({ kind: "problem", title: "Studio did not open", text: NO_ANSWER }));
          }}
        >
          <Icon name="settings" size="sm" /> Mod view settings
        </button>
      </div>
    </>
  );
}

/** MV-18's chip: which channels' windows are open. Null with none. */
export function ModdingChip({ state }: { state: ModViewState | null }): ReactElement | null {
  const bridge = useBridge();
  const toaster = useToaster();
  const open = state?.channels.open ?? [];
  const channels = state?.channels.channels ?? [];
  const words = moddingWords(open, channels);
  if (words === null) return null;
  const forward = (login: string): void =>
    void bridge.modViewWindows.open(login).catch((err: unknown) => toaster.show({ kind: "problem", title: "The window didn't open", text: problemText(err) }));
  const label = (
    <>
      <Icon name="shield" size="sm" />
      <span className="topbar-words">{words}</span>
    </>
  );
  if (open.length === 1) {
    const login = open[0]!;
    return (
      <button type="button" className="btn ghost sm mvd-modding" id="modding-button" title={words} aria-label={words} onClick={() => forward(login)}>
        {label}
      </button>
    );
  }
  return (
    <Popover id="modding-button" trigger={label} triggerClass="btn ghost sm mvd-modding" triggerLabel={words} label={words} className="mvd-modding-pop">
      {(close) => (
        <>
          <h4>{words}</h4>
          {open.map((login) => (
            <button
              key={login}
              type="button"
              onClick={() => {
                close();
                forward(login);
              }}
            >
              <Icon name="shield" size="sm" /> {channelName(login, channels)}
            </button>
          ))}
          <div className="mvd-pop-foot">
            <button
              type="button"
              className="btn ghost sm"
              onClick={() => {
                close();
                void bridge.modViewWindows.closeAll().catch(() => undefined);
              }}
            >
              Close all
            </button>
          </div>
        </>
      )}
    </Popover>
  );
}

/** The window process's words when it refused; its own "did not answer" otherwise. */
export function problemText(err: unknown): string {
  const message = (err as { message?: unknown } | null)?.message;
  return typeof message === "string" && message ? message : NO_ANSWER;
}
