/** Features (mock-up S-65, decision 85): which pages are in the Studio's menu. S-66, the line on a page that isn't, is here too. */
import type { ReactElement } from "react";
import { FEATURE_GROUPS, FEATURE_LINES, FEATURES, type FeatureId } from "@showsteward/protocol";
import { Banner, Button, Chip, Icon, PageHeader, Switch, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { errorText } from "../app-pages/app-pages-data.js";
import { ALWAYS, entryOf } from "./features-format.js";

type Change = (change: { show?: readonly FeatureId[]; hide?: readonly FeatureId[] }) => void;

/** Puts pages in the menu or takes them out; the menu follows features.state. */
function useChange(): Change {
  const bridge = useBridge();
  const toaster = useToaster();
  return ({ show = [], hide = [] }) =>
    void bridge
      .request("features.set", { show: [...show], hide: [...hide] })
      .catch((err: unknown) => toaster.show({ kind: "problem", title: "Your menu did not change", text: errorText(err) }));
}

export function FeaturesView({ connection }: { connection: ConnectionState | null }): ReactElement {
  const state = useTopic("features.state");
  const change = useChange();
  const ready = connection === "connected" && state !== null;
  const shown = state?.shown ?? [];
  return (
    <div className="ap-page">
      <PageHeader
        title="Features"
        lead="Choose what's in your menu. Hiding something never switches it off or deletes anything."
        actions={
          <>
            <Button label="Just the basics" variant="ghost" disabled={!ready || shown.length === 0} onClick={() => change({ hide: FEATURES })} />
            <Button label="Show everything" disabled={!ready || shown.length === FEATURES.length} onClick={() => change({ show: FEATURES })} />
          </>
        }
      />
      <div className="stack-lg">
        <div className="features">
          {FEATURE_GROUPS.map((group) => (
            <section className="card" key={group.id} aria-labelledby={`features-${group.id}`} data-features={group.id}>
              <h2 id={`features-${group.id}`}>{group.name}</h2>
              {group.features.map((id) => {
                const { label, icon } = entryOf(id);
                return (
                  <label className="features-row" key={id} data-feature={id}>
                    <Icon name={icon} />
                    <span className="grow">
                      <b>{label}</b> {state?.inUse.includes(id) && <Chip tone="good">In use</Chip>}
                      <span className="muted small" id={`feature-${id}`}>
                        {FEATURE_LINES[id]}
                      </span>
                    </span>
                    <Switch
                      on={shown.includes(id)}
                      label={label}
                      aria-describedby={`feature-${id}`}
                      disabled={!ready}
                      onChange={(on) => change(on ? { show: [id] } : { hide: [id] })}
                    />
                  </label>
                );
              })}
            </section>
          ))}
        </div>
        <section className="card col" aria-labelledby="features-always">
          <h2 id="features-always" className="features-always-title">
            Always in your menu
          </h2>
          <ul className="features-always">
            {ALWAYS.map(({ label, icon }) => (
              <li key={label}>
                <Chip icon={icon}>{label}</Chip>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

/** S-66: above a page a link opened that isn't in the menu. */
export function NotInMenu({ id }: { id: FeatureId }): ReactElement {
  const change = useChange();
  const { label } = entryOf(id);
  return (
    <div className="not-in-menu" data-not-in-menu={id}>
      <Banner
        tone="info"
        title={`${label} isn't in your menu`}
        text="You can still use it from here."
        actions={<Button label="Add to menu" size="sm" onClick={() => change({ show: [id] })} />}
      />
    </div>
  );
}
