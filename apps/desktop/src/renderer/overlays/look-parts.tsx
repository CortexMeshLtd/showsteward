/**
 * S-O77 in a widget's settings: the button to how it looks in its theme, with whose HTML it has, and the preview that "Look
 * closer" shows while its theme has HTML for it. That preview is drawn by the overlay's page with people made up, so it takes
 * the place of the kind's own, which may show what happened on stream.
 */
import type { ReactElement, ReactNode } from "react";
import type { LookType } from "@showsteward/protocol";
import { Button, Chip, Icon } from "@showsteward/ui";
import { useEditTheme } from "./edit-theme.js";
import { LOOK_KIND_SCREENS } from "./look-kind-screens.js";
import { LookStage } from "./look-preview.js";
import { hasNoTarget } from "./looks-format.js";
import { widgetHeading } from "./overlays-format.js";
import { htmlDrawn, widgetHtmlWords, type WidgetHtml } from "./widget-html.js";
import type { LookWidget, useLookTest } from "./widget-looks.js";

/** The chip beside the theme's name on a preview that is drawn with the theme's own HTML. */
export const OwnHtmlChip = (): ReactElement => <Chip>Its own HTML</Chip>;

/** "Edit its look in Marquee": the theme's Look, on this kind of widget (or on this one, when it has HTML of its own). */
export function EditLook({ html, disabled }: { html: WidgetHtml; disabled: boolean }): ReactElement {
  const [edit, dialog] = useEditTheme();
  return (
    <>
      <Button
        label={`Edit its look in ${html.theme.name}`}
        asWritten
        icon="palette"
        size="sm"
        variant="primary"
        disabled={disabled}
        onClick={() => edit(html.theme, html.place)}
      />
      {dialog}
    </>
  );
}

/** Whose HTML it has. `props`: what the widget is drawn with now, or null until that is known. */
export function LookWords({ type, html, props }: { type: LookType; html: WidgetHtml; props: Readonly<Record<string, unknown>> | null }): ReactElement {
  return (
    <>
      <p className="small muted">
        <b>How it looks</b> {widgetHtmlWords(html, type)}
      </p>
      {html.look && props && hasNoTarget(type, props) && (
        <p className="small wl-note" role="note">
          <Icon name="info" size="sm" /> This goal has no target, so there is nothing to fill: the built-in one shows on stream until it has one.
        </p>
      )}
    </>
  );
}

/** A widget drawn by the overlay's own page, with the one test it has. */
export function LookPreview({
  layout,
  widget,
  html,
  test,
  themeName,
  more,
}: {
  layout: string;
  widget: LookWidget;
  html: WidgetHtml;
  test: ReturnType<typeof useLookTest>;
  themeName: string;
  /** Under it. */
  more?: ReactNode;
}): ReactElement {
  return (
    <div className="col ovs-live">
      <div className="row">
        <h3 className="ovs-cap">Live preview</h3>
        <Chip tone="accent">
          <>{themeName}</>
        </Chip>
        {htmlDrawn(html) !== "built-in" && <OwnHtmlChip />}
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
      {more}
    </div>
  );
}
