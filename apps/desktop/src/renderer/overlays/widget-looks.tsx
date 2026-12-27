/**
 * What a widget's page shows of the HTML it has (S-O77; decisions 72 and 76): a test in its live preview, and which of its
 * settings that HTML takes no notice of. How it looks is changed in the theme editor, which uses some of this too.
 */
import { useEffect, useState, type ReactElement } from "react";
import type { LookSummary, LookType, PlayerWidget } from "@showsteward/protocol";
import { Icon } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import type { PreviewedItem } from "./look-preview.js";
import { afterTest, alwaysShown, frameBars, isFull, LOOK_KIND_WORDS, problemPlace, testButtons, unusedSettings, type LookSource } from "./looks-format.js";
import type { WidgetHtml } from "./widget-html.js";
import type { UnusedByLook } from "./widget-rows.js";

export type LookWidget = PlayerWidget & { type: LookType };

/** The HTML and CSS of the version in use, for what it takes no notice of. Null for the built-in one, and until it is read. */
export function useLookSource(look: Pick<LookSummary, "id" | "hash"> | null): LookSource | null {
  const bridge = useBridge();
  const [read, setRead] = useState<{ hash: string; source: LookSource } | null>(null);
  const id = look?.id;
  const hash = look?.hash;
  useEffect(() => {
    if (id === undefined || hash === undefined) return;
    let here = true;
    bridge.request("widgetLooks.get", { id }).then(
      ({ current }) => here && setRead({ hash: current.hash, source: { html: current.html, css: current.css } }),
      () => undefined, // Nothing is said beside the settings, which work as they are.
    );
    return () => {
      here = false;
    };
  }, [bridge, id, hash]);
  return read && read.hash === hash ? read.source : null;
}

/** "Your HTML doesn't use this one", beside the settings above. */
export function useUnusedByLook(type: string | undefined, html: WidgetHtml | null): UnusedByLook | null {
  const look = html && !html.instead ? html.look : null;
  const source = useLookSource(look);
  return look && source && type === look.type ? unusedSettings(look.type, source) : null;
}

/** The one test in the live preview's heading. */
export function useLookTest(widget: PlayerWidget | null): {
  test: ReturnType<typeof afterTest>;
  item: PreviewedItem | null;
  setItem: (item: PreviewedItem | null) => void;
  press: (() => void) | null;
  button: ReturnType<typeof testButtons>[number] | null;
} {
  const [item, setItem] = useState<PreviewedItem | null>(null);
  const [test, setTest] = useState<{ of: string; data: ReturnType<typeof afterTest> } | null>(null);
  const type = widget && Object.hasOwn(LOOK_KIND_WORDS, widget.type) ? (widget.type as LookType) : null;
  const of = widget ? `${widget.id} ${JSON.stringify(widget.props)}` : "";
  // A setting changed: what is being tried no longer belongs to it.
  const data = test?.of === of ? test.data : null;
  if (!type || !widget) return { test: null, item, setItem, press: null, button: null };
  const props = item?.props ?? widget.props;
  return {
    // Pressed on a bar that is hidden just now, it still shows what it does.
    test: data && { ...alwaysShown(type, props), ...data },
    item,
    setItem,
    button: testButtons(type, props)[0] ?? null,
    press: () => setTest({ of, data: afterTest(type, isFull(type, props) ? "reset" : testButtons(type, props)[0]!.id, props, data) }),
  };
}

type Slow = Extract<NonNullable<LookSummary["fault"]>, { kind: "slow" }>;
export function SlowCard({ name, when, fault }: { name: string; when: string; fault: Pick<Slow, "counts" | "fps" | "smooth" | "likely"> }): ReactElement {
  const smooth = Math.round(fault.smooth);
  const fps = Math.round(fault.fps);
  return (
    <div className="card col">
      <div className="row small">
        <b className="grow">Your overlay in OBS, frames drawn each second</b>
        <span className="muted">{when}</span>
      </div>
      {fault.counts.length > 0 && (
        <div className="wl-fps" role="img" aria-label={`About ${fps} frames a second while ${name} was showing, and about ${smooth} without it`}>
          {frameBars(fault).map((bar, i) => (
            <i key={i} className={bar.slow ? "is-slow" : undefined} style={{ height: `${bar.percent}%` }} />
          ))}
        </div>
      )}
      <div className="row wrap small muted wl-fps-words">
        <span className="grow">{smooth} is smooth</span>
        <span>
          <span className="dot bad" aria-hidden="true" /> {fps} while {name} was showing
        </span>
      </div>
      <div className="divider" />
      <div className="wl-check">
        <Icon name="alert" size="sm" className="wl-warn" />
        <div>
          <b>{fault.likely ? `The likely cause: ${problemPlace(fault.likely)}` : "What makes HTML slow"}</b>
          <span>{fault.likely?.text ?? "A wide blur, or many things that never stop moving. Checks in the editor says how quickly it draws."}</span>
        </div>
      </div>
    </div>
  );
}
