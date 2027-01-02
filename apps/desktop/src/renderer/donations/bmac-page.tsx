/**
 * S-08-bmac Buy Me a Coffee (decision 111): make a link, make a webhook with it on Buy Me a Coffee, send a test from there, and
 * then the page as it stays (link-parts.tsx, as Ko-fi's). The link is all there is: its signing secret is never asked for.
 */
import type { ReactElement } from "react";
import { BMAC_INTEGRATIONS_PAGE, type ServiceOf } from "./donations-format.js";
import { LinkBox, LinkPage, Step, useServiceLink } from "./link-parts.js";
import { OutsideLink, type PageProps } from "./service-parts.js";

type BmacProps = PageProps<ServiceOf<"bmac">>;

/** What is done on Buy Me a Coffee's own pages, here and in the setup wizard's W-15. */
export const MAKE_A_WEBHOOK = (
  <>
    On Buy Me a Coffee, open <b>Integrations</b> and press <b>Create webhook</b>. Paste the link as its <b>Endpoint URL</b>, add <b>every event</b>, and press{" "}
    <b>Save</b>.
  </>
);
export const SEND_A_TEST = (
  <>
    The webhook's page has <b>Send test event</b>. Choose a donation and send it: your Donation alert plays, and Buy Me a Coffee is connected.
  </>
);

export const BmacPage = (props: BmacProps): ReactElement => <LinkPage {...props} steps={<Steps {...props} />} />;

function Steps({ actions, offline }: BmacProps): ReactElement {
  const shown = useServiceLink("bmac", offline);
  return (
    <ol className="don-steps">
      <Step n={1} title="Copy your ShowSteward link">
        <LinkBox provider="bmac" shown={shown} actions={actions} />
        <p className="small muted">This link is yours alone. Treat it like a password: anyone who has it could send pretend donations to your alerts.</p>
      </Step>
      <Step n={2} title="Make a webhook on Buy Me a Coffee">
        <p className="muted">A webhook is how Buy Me a Coffee tells another app about a payment. {MAKE_A_WEBHOOK}</p>
        <div className="row">
          <OutsideLink href={BMAC_INTEGRATIONS_PAGE} label="Open Buy Me a Coffee's integrations page" ghost={false} />
        </div>
      </Step>
      <Step n={3} title="Send a test from Buy Me a Coffee">
        <p className="muted">{SEND_A_TEST}</p>
        <div className="row" role="status">
          <span className="dot warn" />
          <span className="small muted">Nothing from Buy Me a Coffee yet. This page changes by itself when something arrives.</span>
        </div>
      </Step>
    </ol>
  );
}
