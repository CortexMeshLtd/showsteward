/**
 * D-09's Supporter part (decision record 65): a viewer linked by hand to a paying Patreon patron or Fourthwall
 * member. While they pay, the linked viewer has the Patron or Fourthwall member role (the Core gives and takes it);
 * when they stop paying, the link and the role go. Shown only while Patreon or Fourthwall is connected.
 *
 * Supporters' names come from the services: they are only ever drawn as text.
 */
import { useCallback, useEffect, useState, type ReactElement } from "react";
import { donationConnected, type RegularWho, type Supporter } from "@showsteward/protocol";
import { Button, Icon, Popover, useBusy, useToaster } from "@showsteward/ui";
import { useBridge, useTopic } from "../bridge.js";
import { isSupporterService } from "../donations/donations-format.js";
import { NO_ANSWER } from "./roles.js";
import { linkedLine, linkedToast, supporterChoices, supporterOf, unlinkedToast } from "./supporter-words.js";
import { whyNot } from "../shell/why-not.js";

/** The supporters the Core has heard of, read again whenever the donation services or the viewers change. null until read. */
function useSupporters(enabled: boolean): { supporters: readonly Supporter[] | null; failed: boolean; again: () => void } {
  const bridge = useBridge();
  const donations = useTopic("donations.state");
  const regulars = useTopic("regulars.state");
  const [supporters, setSupporters] = useState<readonly Supporter[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [asked, setAsked] = useState(0);
  const changed = JSON.stringify([donations?.services.filter(isSupporterService).map((s) => [s.changes, s.linked, s.status]), regulars?.version]);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    bridge.request("donations.supporters", {}).then(
      (answer) => {
        if (!live) return;
        setSupporters(answer.supporters);
        setFailed(false);
      },
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [bridge, enabled, changed, asked]);
  return { supporters, failed, again: useCallback(() => setAsked((n) => n + 1), []) };
}

export function SupporterLink({ who }: { who: RegularWho }): ReactElement | null {
  const bridge = useBridge();
  const toaster = useToaster();
  const donations = useTopic("donations.state");
  const shown = donations?.services.some((s) => isSupporterService(s) && donationConnected(s)) ?? false;
  const { supporters, failed, again } = useSupporters(shown);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, run] = useBusy();
  if (!shown) return null;
  const label = who.name || who.login;
  const linked = supporters ? supporterOf(supporters, who.id) : null;
  const choices = supporters ? supporterChoices(supporters) : [];

  const link = (supporter: Supporter, to: RegularWho | null): Promise<void> =>
    run(async () => {
      setProblem(null);
      try {
        const outcome = await bridge.request("donations.link", { provider: supporter.provider, id: supporter.id, who: to });
        if (!outcome.ok) return setProblem(outcome.message);
        toaster.show({ kind: "done", title: to ? linkedToast(label, supporter) : unlinkedToast(label, supporter) });
        again();
      } catch (err) {
        setProblem(whyNot(err, NO_ANSWER));
      }
    });

  return (
    <div className="col rg-supporter" role="group" aria-label="Supporter">
      <span className="label">Supporter</span>
      {linked ? (
        <div className="row">
          <Icon name={linked.provider === "patreon" ? "users" : "package"} size="sm" />
          <span className="grow don-words">{linkedLine(linked)}</span>
          <Button label="Unlink" icon="x" size="sm" busy={busy} onClick={() => void link(linked, null)} />
        </div>
      ) : (
        <div className="row">
          <Icon name="users" size="sm" className="dim" />
          <span className="grow muted">{supporters === null && failed ? NO_ANSWER : "Not linked"}</span>
          <Popover
            id={`supporter-${who.id}`}
            trigger={
              <>
                <Icon name="link" size="sm" /> Link to a patron or member
              </>
            }
            triggerClass="btn sm"
            triggerLabel="Link to a patron or member"
            label={`Link ${label} to a patron or member`}
            className="rg-supporters"
          >
            {(close) => (
              <>
                <div className="small dim rg-supporters-head">Paying now, not linked to anyone</div>
                {choices.length === 0 ? (
                  <div className="small muted rg-supporters-none">
                    {supporters === null ? "One moment…" : "Nobody is paying who isn't linked already. New patrons and members show here once they have paid."}
                  </div>
                ) : (
                  choices.map((c) => (
                    <button
                      key={`${c.supporter.provider}:${c.supporter.id}`}
                      type="button"
                      className="vw-tick"
                      onClick={() => {
                        close();
                        void link(c.supporter, who);
                      }}
                    >
                      <Icon name={c.supporter.provider === "patreon" ? "users" : "package"} size="sm" />
                      <span className="grow col">
                        <span className="truncate">{c.supporter.name}</span>
                        <span className="small muted truncate">{c.line}</span>
                      </span>
                    </button>
                  ))
                )}
              </>
            )}
          </Popover>
        </div>
      )}
      {problem && (
        <span className="small rg-error" role="alert">
          {problem}
        </span>
      )}
      <p className="small dim">Linked by hand. When they stop paying, the link and the role go.</p>
    </div>
  );
}
