/**
 * S-08 Ko-fi: make a link, paste it into Ko-fi, send a test, and then the page as it stays (link-parts.tsx, which Throne's page
 * is made of too). Ko-fi's first message moves it from waiting to connected by itself.
 */
import type { ReactElement } from "react";
import { KOFI_API_PAGE, type ServiceOf } from "./donations-format.js";
import { LinkBox, LinkPage, Step, useServiceLink } from "./link-parts.js";
import { OutsideLink, type PageProps } from "./service-parts.js";

type KofiProps = PageProps<ServiceOf<"kofi">>;

export const KofiPage = (props: KofiProps): ReactElement => <LinkPage {...props} steps={<Steps {...props} />} relayStays />;

function Steps({ actions, offline }: KofiProps): ReactElement {
  const shown = useServiceLink("kofi", offline);
  return (
    <ol className="don-steps">
      <Step n={1} title="Copy your ShowSteward link">
        <LinkBox provider="kofi" shown={shown} actions={actions} />
        <p className="small muted">This link is yours alone. Treat it like a password: anyone who has it could send pretend donations to your alerts.</p>
      </Step>
      <Step n={2} title="Paste it into Ko-fi">
        <p className="muted">
          On Ko-fi, open <b>More</b>, then <b>API</b>, and paste the link into the box called <b>Webhook URL</b>. Press <b>Update</b>.
        </p>
        <div className="row">
          <OutsideLink href={KOFI_API_PAGE} label="Open Ko-fi's API page" ghost={false} />
        </div>
      </Step>
      <Step n={3} title="Send a test from Ko-fi">
        <p className="muted">The same Ko-fi page has a test button for donations. Press it: your Donation alert plays, and Ko-fi is connected.</p>
        <div className="row" role="status">
          <span className="dot warn" />
          <span className="small muted">Nothing from Ko-fi yet. This page changes by itself when something arrives.</span>
        </div>
      </Step>
    </ol>
  );
}
