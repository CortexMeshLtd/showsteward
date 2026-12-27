/**
 * What the plugin and its property inspector (the settings pane the Stream Deck app shows beside a
 * key) say to each other, through the Stream Deck app's sendToPlugin and sendToPropertyInspector.
 *
 * The inspector never talks to ShowSteward itself: it is a web page, and the Remote API refuses
 * every web page's Origin. It asks the plugin, which asks ShowSteward.
 * Shared by both sides; no imports, so the inspector's bundle stays small.
 */

/** Inspector to plugin. */
export type InspectorRequest =
  /** Sent when the inspector opens, and after a setting changes: "send me the view". */
  { type: "view" };

export interface InspectorChoice {
  value: string;
  label: string;
}

/** A layout a widget key can be kept to, and the widgets in it. */
export interface InspectorLayout extends InspectorChoice {
  widgets: string[];
}

/** "update": ShowSteward and the plugin are too far apart to work together; the message says which to update. */
export type ConnectionKind = "connecting" | "connected" | "offline" | "refused" | "update";

/** Plugin to inspector: everything the inspector shows for one button. */
export interface InspectorView {
  type: "view";
  action: {
    id: string;
    label: string;
    kind: "press" | "toggle" | "slider" | "hold";
    /** What it points at, in words ("scene", "counter"), and how it is chosen. */
    target: null | {
      kind: string;
      words: string;
      optional: boolean;
      /** "pick": choose from `choices`; "text": type a name (a filter); "poll" or "prediction": the form. */
      how: "pick" | "text" | "poll" | "prediction";
    };
    /** A number the button sends (an ad's length, slow mode's seconds, a slider's level, a counter's value). */
    value: null | { label: string; min: number; max: number; default: number | null; blank: string | null; required: boolean };
    /** Runs an ad: the key asks for a second press before it runs. */
    askFirst: boolean;
    /** On a Stream Deck + dial: turning it changes the level by this much a click. */
    dial: boolean;
    /** The overlay's keys: what a press does, show, hide or switch; "widget" also chooses a layout. */
    shows: "widget" | "overlay" | null;
  };
  connection: {
    kind: ConnectionKind;
    /** Plain words for the status line. */
    message: string;
  };
  /** The things to choose from (target "pick"); null until ShowSteward has said, or when nothing is picked. */
  choices: InspectorChoice[] | null;
  /** For a filter: the OBS scenes and sources it can be on. */
  sources: InspectorChoice[] | null;
  /** For a widget: the layouts it can be kept to. */
  layouts: InspectorLayout[] | null;
  /** What went wrong the last time this button was pressed, in ShowSteward's words; null when it worked. */
  lastProblem: string | null;
}
