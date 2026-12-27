/**
 * D-53 (decision record 64), for streamers who are also mods elsewhere:
 *
 * - A shield in the main rail, only while at least one channel has given this streamer the mod view (`modView.state`
 *   channels); its dot is green while one of them is live. Pressed, it lists them: live or offline, the level there,
 *   what of this streamer's waits there, and Open (their ShowSteward is on) or Prepare (it is closed: the held changes
 *   of MV-09). Either opens that channel's mod view window (MV-18, modview-window/host.ts). Opening the list asks for it
 *   again (`modView.channels`).
 * - "See the channels you mod for?" at the top of the list while Twitch hasn't been asked to let ShowSteward read them:
 *   Ask Twitch signs in again for the "moderated-channels" feature, on the account already signed in. Until then no
 *   channel is listed: any streamer can add any account, under any name. The login is beside each name.
 * - "comedymonkey took your mod view away" under the top bar, when a channel whose window was open takes it away; the
 *   window process closes the window itself.
 */
import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import { MOD_LEVEL_LABELS, type ModViewState, type MvChannel } from "@showsteward/protocol";
import { Banner, Button, RailItem, useFloating, useToaster, type AnchorBox } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { useAllowOnTwitch } from "../chat/chat-tools.js";
import { usePopoverClose } from "../shell/popover-focus.js";
import { anyLive, channelAction, channelLine, channelRows, channelTone, showShield } from "./dash-format.js";
import { problemText } from "./top-bar-chips.js";

const RAIL_LABEL = "Channels you mod for";

export function ModChannelsRail({ state }: { state: ModViewState | null }): ReactElement | null {
  const bridge = useBridge();
  const [open, setOpen] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  const titleId = `mod-channels-${useId()}`;
  const shown = showShield(state);
  useEffect(() => {
    if (!shown) setOpen(false);
  }, [shown]);
  // Asked again each time the list opens, so a channel that has just given the mod view is there.
  useEffect(() => {
    if (open) void bridge.request("modView.channels", {}).catch(() => undefined);
  }, [bridge, open]);
  const close = usePopoverClose({ open, inside: card, opener: railButton, onClose: () => setOpen(false) });
  useFloating(open, besideRail, card, "left");
  useEffect(() => {
    if (open) card.current?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
  }, [open]);
  if (!shown || !state) return null;
  return (
    <>
      <RailItem label={RAIL_LABEL} icon="shield" pip={anyLive(state)} onSelect={() => setOpen((o) => !o)} />
      {open && (
        <div
          ref={card}
          popover="manual"
          className="menu pop mvd-channels-pop"
          role="dialog"
          aria-labelledby={titleId}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              close("escape");
            }
          }}
        >
          <ChannelsList state={state} titleId={titleId} onOpened={() => close("done")} />
        </div>
      )}
    </>
  );
}

/** The list inside (drawn alone by the tests). */
export function ChannelsList({ state, titleId, onOpened }: { state: ModViewState; titleId: string; onOpened: () => void }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const allow = useAllowOnTwitch();
  const [busy, setBusy] = useState<string | null>(null);
  const rows = channelRows(state.channels.channels);
  const openWindow = async (c: MvChannel): Promise<void> => {
    setBusy(c.login);
    try {
      await bridge.modViewWindows.open(c.login);
      onOpened();
    } catch (err) {
      toaster.show({ kind: "problem", title: `${c.name || c.login}'s mod view didn't open`, text: problemText(err) });
    } finally {
      setBusy(null);
    }
  };
  const ask = (): void =>
    void allow("moderated-channels").then((granted) => {
      if (granted) void bridge.request("modView.channels", {}).catch(() => undefined);
    });
  return (
    <>
      <div className="row mvd-channels-head">
        <h2 id={titleId}>{RAIL_LABEL}</h2>
        <span className="spacer" />
        <span className="small muted">{rows.length.toLocaleString("en-GB")}</span>
      </div>
      {!state.channels.asked && (
        <Banner
          tone="info"
          title="See the channels you mod for?"
          text="Somebody has added you to their mod view. ShowSteward needs Twitch's permission to read which channels you mod for, and shows only those. Twitch asks you once, for the account you already signed in with; nothing else changes."
          actions={<Button size="sm" label="Ask Twitch" onClick={ask} />}
        />
      )}
      <ul className="mvd-channels">
        {rows.map((c) => {
          const name = c.name || c.login;
          const action = channelAction(c);
          return (
            <li key={c.login} className={c.live ? "row" : "row mvd-off"}>
              <span className="chat-avatar sm" data-tone={channelTone(c.login)} aria-hidden="true">
                {name.charAt(0).toUpperCase()}
              </span>
              <div className="grow mvd-channel-text">
                <div className="truncate mvd-channel-name">
                  {name} <span className="small muted">@{c.login}</span>
                </div>
                <div className="small muted">
                  {c.live && <span className="dot live" aria-hidden="true" />}
                  {channelLine(c)}
                </div>
              </div>
              <span className="chip">{MOD_LEVEL_LABELS[c.level]}</span>
              <button
                type="button"
                className={action === "Open" ? "btn sm primary" : "btn sm"}
                disabled={busy !== null}
                aria-busy={busy === c.login ? "true" : undefined}
                aria-label={`${action} ${name}'s mod view`}
                onClick={() => void openWindow(c)}
              >
                {action}
              </button>
            </li>
          );
        })}
      </ul>
      <p className="small muted mvd-channels-foot">
        Only channels that have given you the mod view. Each opens in its own window, with what that channel lets you use.
      </p>
    </>
  );
}

/** D-53 "Access taken away while open": shown until the streamer closes it, or another channel opens. */
export function TakenAwayBanner({ state }: { state: ModViewState | null }): ReactElement | null {
  const [gone, setGone] = useState<string | null>(null);
  const before = useRef<ModViewState | null>(null);
  useEffect(() => {
    const was = before.current;
    before.current = state;
    if (!was || !state) return;
    const now = new Set(state.channels.channels.map((c) => c.login));
    const taken = was.channels.open.find((login) => was.channels.channels.some((c) => c.login === login) && !now.has(login));
    if (taken) setGone(was.channels.channels.find((c) => c.login === taken)?.name || taken);
  }, [state]);
  if (gone === null) return null;
  return (
    <div role="status" className="mvd-taken">
      <Banner
        tone="warn"
        title={`${gone} took your mod view away`}
        asWritten
        text="Their window has closed. Your own stream isn't affected."
        actions={<Button size="sm" variant="ghost" icon="x" iconOnly label="Close" onClick={() => setGone(null)} />}
      />
    </div>
  );
}

const railButton = (): HTMLElement | null => document.querySelector<HTMLElement>(`#rail [aria-label="${RAIL_LABEL}"]`);

/** Placed just right of the rail, level with the shield (as Update ready's card is, dashboard/update-ready.tsx). */
const besideRail = {
  current: {
    getBoundingClientRect: (): AnchorBox => {
      const button = railButton()?.getBoundingClientRect();
      const rail = document.getElementById("rail")?.getBoundingClientRect();
      if (!button) return { left: 0, right: 0, top: 0, bottom: 0 };
      const left = (rail?.right ?? button.right) + 8;
      return { left, right: left, top: button.bottom, bottom: button.top };
    },
  },
};
