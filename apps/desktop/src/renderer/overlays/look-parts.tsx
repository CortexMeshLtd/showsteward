/**
 * S-O77 on a widget's page: "How it looks" under its settings, and the live preview while its theme has HTML for it. That
 * preview is drawn by the overlay's page with people made up, so it takes the place of the page's own, which may show what
 * happened on stream. With the built-in HTML the page keeps its own.
 */
import type { ReactElement, ReactNode } from "react";
import { Button, Chip, Icon } from "@showsteward/ui";
import { HowItLooks } from "./how-it-looks.js";
import { LOOK_KIND_SCREENS } from "./look-kind-screens.js";
import { LookStage } from "./look-preview.js";
import { hasNoTarget } from "./looks-format.js";
import { widgetHeading } from "./overlays-format.js";
import { htmlDrawn, widgetHtmlWords, type WidgetHtml } from "./widget-html.js";
import type { LookWidget, useLookTest } from "./widget-looks.js";

type Test = ReturnType<typeof useLookTest>;

export interface LookParts {
  /** Under the settings. */
  readonly card: ReactNode;
  /** In place of the page's own preview; null with the built-in HTML. */
  readonly preview: ReactNode;
}

/** The chip beside the theme's name on a preview that is drawn with the theme's own HTML. */
export const OwnHtmlChip = (): ReactElement => <Chip>Its own HTML</Chip>;

export function WidgetLooksCard({ widget, html, test, disabled }: { widget: LookWidget; html: WidgetHtml; test: Test; disabled: boolean }): ReactElement {
  return (
    <HowItLooks theme={html.theme} at={html.place} text={widgetHtmlWords(html, widget.type)} disabled={disabled}>
      {html.look && test.item && hasNoTarget(widget.type, test.item.props) && (
        <p className="small wl-note" role="note">
          <Icon name="info" size="sm" /> This goal has no target, so there is nothing to fill: the built-in one shows on stream until it has one.
        </p>
      )}
    </HowItLooks>
  );
}

export function lookParts({
  layout,
  widget,
  html,
  test,
  themeName,
  note,
  disabled,
}: {
  layout: string;
  widget: LookWidget;
  html: WidgetHtml;
  test: Test;
  themeName: string;
  /** Under the preview: which layout these settings are for. */
  note: ReactNode;
  disabled: boolean;
}): LookParts {
  return {
    card: <WidgetLooksCard {...{ widget, html, test, disabled }} />,
    preview: htmlDrawn(html) === "built-in" ? null : <OwnHtmlPreview {...{ layout, widget, html, test, themeName, note }} />,
  };
}

function OwnHtmlPreview({
  layout,
  widget,
  html,
  test,
  themeName,
  note,
}: {
  layout: string;
  widget: LookWidget;
  html: WidgetHtml;
  test: Test;
  themeName: string;
  note: ReactNode;
}): ReactElement {
  return (
    <div className="col ovs-live">
      <div className="row">
        <h2 className="ovs-cap">Live preview</h2>
        <Chip tone="accent">
          <>{themeName}</>
        </Chip>
        <OwnHtmlChip />
        <span className="spacer" />
        {test.button && test.press && <Button label={test.button.label} icon={test.button.icon} size="sm" onClick={test.press} />}
      </div>
      <LookStage
        layout={layout}
        widget={widget}
        look={htmlDrawn(html)}
        label={`${widgetHeading(widget).title}, as it looks in ${themeName}`}
        {...(test.test ? { test: test.test } : {})}
        fit={0.92}
        onItem={test.setItem}
      />
      <p className="small muted" role="status">
        {test.item?.sample ? LOOK_KIND_SCREENS[widget.type]?.note : "This is how it looks in your theme. Where it sits on stream is set in the layout."}
      </p>
      {note}
    </div>
  );
}
