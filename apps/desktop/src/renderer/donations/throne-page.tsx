/**
 * S-08-throne Throne (decision 110): make a link, paste it into Throne, wait for the first gift, and then the page as it stays
 * (link-parts.tsx, as Ko-fi's). Throne has no test button, so the first real gift connects it.
 */
import { useEffect, useState, type ReactElement } from "react";
import { ALERT_WORDINGS, WISHLIST_ALERT_KEY, type AlertWordings } from "@showsteward/protocol";
import { useBridge } from "../bridge.js";
import { Artwork } from "../music/shared.js";
import { THRONE_INTEGRATIONS_PAGE, wordingSamples, type ServiceOf } from "./donations-format.js";
import { LinkBox, LinkPage, Step, useServiceLink } from "./link-parts.js";
import { OutsideLink, type PageProps } from "./service-parts.js";

type ThroneProps = PageProps<ServiceOf<"throne">>;

export const ThronePage = (props: ThroneProps): ReactElement => (
  <LinkPage {...props} steps={<Steps {...props} />} plays={<WhatPlays currency={props.state.currency} offline={props.offline} />} />
);

function Steps({ actions, offline }: ThroneProps): ReactElement {
  const shown = useServiceLink("throne", offline);
  return (
    <ol className="don-steps">
      <Step n={1} title="Copy your ShowSteward link">
        <LinkBox provider="throne" shown={shown} actions={actions} />
        <p className="small muted">This link is yours alone. Only gifts that Throne itself signed get through it.</p>
      </Step>
      <Step n={2} title="Paste it into Throne">
        <p className="muted">
          On Throne, open <b>Integrations</b> and paste the link into its <b>Webhook</b> setting.
        </p>
        <div className="row">
          <OutsideLink href={THRONE_INTEGRATIONS_PAGE} label="Open Throne's integrations page" ghost={false} />
        </div>
      </Step>
      <Step n={3} title="That's it">
        <p className="muted">This page says Connected when your first gift arrives. Until then you can try the alert with Test in Alerts.</p>
        <div className="row" role="status">
          <span className="dot warn" />
          <span className="small muted">Nothing from Throne yet. This page changes by itself when something arrives.</span>
        </div>
      </Step>
    </ol>
  );
}

const AS_IT_CAME: { mainLine: string; wordings: AlertWordings } = {
  mainLine: "Wishlist gift",
  wordings: {
    gift: ALERT_WORDINGS.gift.words,
    surprise: ALERT_WORDINGS.surprise.words,
    "chip-in": ALERT_WORDINGS["chip-in"].words,
    funded: ALERT_WORDINGS.funded.words,
  },
};

/** What the Wishlist gift alert says as the streamer has it now: the words it came with until they are read, or when it was removed. */
function useAlertWords(offline: boolean): typeof AS_IT_CAME {
  const bridge = useBridge();
  const [words, setWords] = useState(AS_IT_CAME);
  useEffect(() => {
    if (offline) return;
    let live = true;
    void (async () => {
      const { alerts } = await bridge.request("alerts.list", {});
      const row = alerts.find(({ type }) => type === WISHLIST_ALERT_KEY);
      const alert = row && (await bridge.request("alerts.get", { id: row.id }));
      if (live && alert?.wordings) setWords({ mainLine: alert.mainLine, wordings: alert.wordings });
    })().catch(() => undefined);
    return () => {
      live = false;
    };
  }, [bridge, offline]);
  return words;
}

/** "What plays on stream": one alert, four wordings. Its look is each theme's, so these only say the words. */
function WhatPlays({ currency, offline }: { currency: string; offline: boolean }): ReactElement {
  const { mainLine, wordings } = useAlertWords(offline);
  return (
    <div className="card col don-plays">
      <h2 className="sec-title">What plays on stream</h2>
      <p className="small muted">
        The same Wishlist gift alert, with different words and the item's picture. Each theme has its own look for it. A price is never shown for a gift, and a
        gift's message stays off your stream.
      </p>
      <div className="don-plays-four">
        {wordingSamples(wordings, currency).map(({ wording, title, second, icon, tone }) => (
          <div className="don-plays-one" key={wording}>
            <Artwork of={wording} tone={tone} icon={icon} size={52} />
            <div className="don-words">
              <div className="don-plays-main">{mainLine}</div>
              <b>{title}</b>
              {second && <div className="small">{second}</div>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
