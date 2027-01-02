/**
 * Everything one widget has to set, beside the picture in Overlay layouts (S-O03, decisions 97 and 99). From the top: whether it
 * shows in this layout, its kind's own settings (widget-settings.tsx), "Place and size" folded (widget-place.tsx), and at the
 * foot its look in the theme, "Look closer" (its live preview, large, with its tests) and Copy to other layouts. In a middling
 * window it takes the list's place, with "All widgets" to go back; where there is room both are in view (overlay-layouts.css).
 *
 * A link may name a widget that the open layout doesn't have: MissingWidget says so, with the button that adds it.
 */
import { useMemo, useState, type ReactElement, type ReactNode, type Ref } from "react";
import {
  drawnProps,
  NOW_PLAYING_WIDGET,
  ownProps,
  resolveOverlayTheme,
  widgetTypeOf,
  type AddableWidgetType,
  type CounterView,
  type LayoutDrawing,
  type LookListState,
  type LookType,
  type PlayerLayout,
  type PlayerWidget,
} from "@showsteward/protocol";
import { Button, Icon, Switch } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useTopic } from "../bridge.js";
import { LookSuggestionNotices } from "../widget-looks/look-suggestion-notice.js";
import { suggestionRoute } from "../widget-looks/suggestion-format.js";
import { isAlertsStage } from "./alerts-widget-format.js";
import { HtmlOff } from "./how-it-looks.js";
import { isEffects, othersWithWords, sharedGoalWords, type GroupLayoutsState } from "./layouts-format.js";
import { EditLook, LookWords } from "./look-parts.js";
import { NowPlayingCardSettings } from "./now-playing-widget.js";
import { themeInfo, widgetHeading } from "./overlays-format.js";
import type { ThemeData } from "./own-themes-data.js";
import { themeNameOf } from "./own-themes-format.js";
import { SoundsWidgetTry, type TriedVideo } from "./sounds-widget.js";
import type { WidgetChanges } from "./use-widget-settings.js";
import { htmlOf } from "./widget-html.js";
import { useUnusedByLook } from "./widget-looks.js";
import { PlaceAndSize, type PlaceAndSizeProps } from "./widget-place.js";
import { LookUses } from "./widget-rows.js";
import { isLookWidget, WidgetSettings } from "./widget-settings.js";
import { CloserContext } from "./widget-split.js";

type Contents = ReadonlyMap<string, readonly PlayerWidget[]> | null;

function AllWidgets({ onAll }: { onAll: () => void }): ReactElement {
  return (
    <div className="ol-all">
      <Button label="All widgets" icon="left" size="sm" variant="ghost" onClick={onAll} />
    </div>
  );
}

/** Which HTML there is, as seen from another theme than the one in use. */
const inThisTheme = (looks: LookListState, theme: string | undefined, { own }: ThemeData): LookListState =>
  theme === undefined || theme === looks.theme.id
    ? looks
    : { ...looks, theme: { id: theme, name: themeNameOf(theme, own ?? []) ?? looks.theme.name, own: own?.some((t) => t.id === theme) ?? false } };

export interface WidgetPanelProps extends Omit<PlaceAndSizeProps, "layout"> {
  connection: ConnectionState | null;
  state: GroupLayoutsState;
  layoutId: string;
  /** With what is being saved, and without its counters' names, which are only for show. */
  layout: PlayerLayout;
  contents: Contents;
  counters: readonly CounterView[] | null;
  themes: ThemeData;
  drawing: LayoutDrawing | null;
  changes: WidgetChanges;
  headingRef: Ref<HTMLHeadingElement>;
  onAll: () => void;
  onShow: () => void;
  onCopy: () => void;
  /** Null for one that every layout has. */
  onRemove: (() => void) | null;
  onTry: (video: TriedVideo) => void;
  /** It has more words than there is room for in its box. */
  tooLong: boolean;
}

export function WidgetPanel(props: WidgetPanelProps): ReactElement {
  const { connection, state, layoutId, layout, contents, counters, themes, drawing, changes, name, onAll } = props;
  const [closer, setCloser] = useState(false);
  const saved = layout.widgets.find((w) => w.id === props.widget.id) ?? props.widget;
  const widget = useMemo(() => ({ ...saved, props: ownProps(saved.type, saved.props) }), [saved]);
  const effects = isEffects(widget);
  // S-O77 (decisions 72 and 76): the HTML it has in the theme in use, and which of its settings that takes no notice of.
  const looks = useTopic("widgetLooks.state");
  const lookType: LookType | null = isLookWidget(widget) ? widget.type : isAlertsStage(widget) ? "alert" : null;
  /** The theme this layout has on stream: for a group that isn't in use, its own game's. */
  const inTheme = drawing?.onStream ?? themes.settings?.theme;
  const html = looks && lookType ? htmlOf({ id: widget.id, type: lookType }, inThisTheme(looks, inTheme, themes)) : null;
  const unused = useUnusedByLook(widget.type, html);
  const own = themes.own ?? [];
  const { settings } = themes;
  const theme = useMemo(
    () => settings && resolveOverlayTheme({ ...settings, theme: inTheme ?? settings.theme }, themes.own ?? []),
    [settings, inTheme, themes.own],
  );
  const disabled = connection !== "connected";
  const several = state.layouts.length > 1;
  const drawn = drawing?.state.layout.widgets.find((w) => w.id === widget.id);
  const heading = widgetHeading(widget);
  const view = useMemo(() => ({ name, open: closer, onClose: () => setCloser(false) }), [name, closer]);
  if (!settings || !theme || inTheme === undefined) return <AllWidgets onAll={onAll} />;
  const themeName = themeNameOf(inTheme, own) ?? themeInfo(theme.look).name;
  const others = several && contents ? othersWithWords(state, layoutId, props.widget, contents) : "";

  return (
    <LookUses.Provider value={unused}>
      <CloserContext.Provider value={view}>
        <AllWidgets onAll={onAll} />
        <div>
          <div className="row">
            <h2 ref={props.headingRef} className="grow truncate ol-wname" title={name} tabIndex={-1}>
              {name}
            </h2>
            <Switch label="Show in this layout" title="Show in this layout" on={widget.visible} disabled={disabled} onChange={props.onShow} />
          </div>
          <p className="small muted">{heading.text}</p>
        </div>
        {isLookWidget(widget) && <LookSuggestionNotices type={widget.type} onLook={(s) => void (location.hash = suggestionRoute(s.id))} />}
        {html?.instead && lookType !== "alert" && <HtmlOff key={html.look?.id} look={html.look} />}
        <WidgetSettings
          {...{ connection, layout, layoutId, widget, several, theme, themeName, counters, disabled }}
          themeId={inTheme}
          alertSet={own.find((t) => t.id === inTheme)?.alertSet}
          html={lookType === "alert" ? null : html}
          tooLong={props.tooLong}
          shared={contents && widget.type === "goal" ? sharedGoalWords(state, layoutId, widget, contents) : ""}
          save={changes.save(widget.id)}
          onCountdown={(seconds) => void changes.setCountdown(widget.id, seconds)}
        />
        {widget.type === "sounds" && <SoundsWidgetTry widget={widget} onTry={props.onTry} />}
        {!effects && <PlaceAndSize {...props} />}
        <div className="col ol-props-foot">
          {html && lookType && <LookWords type={lookType} html={html} props={drawn ? drawnProps(drawn) : null} />}
          <div className="row wrap">
            {html && <EditLook html={html} disabled={disabled} />}
            <Button label="Look closer" icon="expand" size="sm" onClick={() => setCloser(true)} />
            {several && <Button label="Copy to other layouts…" icon="copy" size="sm" disabled={disabled} onClick={props.onCopy} />}
            {props.onRemove && (
              <Button label="Remove" icon="trash" size="sm" variant="ghost" className="danger ol-remove" disabled={disabled} onClick={props.onRemove} />
            )}
          </div>
          {others && <p className="small muted">{others}</p>}
        </div>
      </CloserContext.Provider>
    </LookUses.Provider>
  );
}

export function MissingWidget({
  type,
  layoutName,
  connection,
  several,
  headingRef,
  onAll,
  onAdd,
}: {
  type: AddableWidgetType;
  layoutName: string;
  connection: ConnectionState | null;
  several: boolean;
  headingRef: Ref<HTMLHeadingElement>;
  onAll: () => void;
  onAdd: () => void;
}): ReactNode {
  const name = widgetTypeOf(type)?.name ?? type;
  return (
    <>
      <AllWidgets onAll={onAll} />
      <h2 ref={headingRef} className="ol-wname" tabIndex={-1}>
        {name}
      </h2>
      <div className="card ol-missing" role="status">
        <b>
          <Icon name="info" size="sm" /> {`Not in ${layoutName} yet`}
        </b>
        <p className="small muted">It shows on stream once it is in a layout.</p>
        <Button label={`Add it to ${layoutName}`} asWritten icon="plus" size="sm" variant="primary" disabled={connection !== "connected"} onClick={onAdd} />
      </div>
      {type === NOW_PLAYING_WIDGET && <NowPlayingCardSettings connection={connection} several={several} />}
    </>
  );
}
