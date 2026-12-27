/**
 * The Timeline view (mock-ups S-A05 and S-A06; UX-022 and UX-023), at #animations/<id>/timeline and,
 * with the bigger timeline, #animations/<id>/timeline-detail. One timeline (detail-timeline.tsx)
 * draws both heights, so a layer opened, the zoom and the chosen keyframes stay as they were when
 * the height changes.
 *
 *   Normal   the stage and the inspector on top, a handle, then the timeline. The handle's place is
 *            kept (timeline-layout.ts); untouched, the timeline gets about nine rows. In a portrait
 *            window the stage takes the full width with the inspector as a strip under it; below
 *            1,100 px wide the inspector folds to a 40 px strip that opens over the stage (app.css).
 *   Bigger   the frame at the playhead (400 px wide), the inspector beside it as a strip and "How the
 *            timeline works", then the timeline with the rest of the height and the keys along the
 *            bottom. In a low window the frame and the strip give way to the timeline.
 */
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactElement, type RefObject } from "react";
import { Icon } from "@showsteward/ui";
import { clock } from "../editor-format.js";
import { Inspector } from "../editor-inspector.js";
import { EditorStage, type StageTool } from "../editor-stage.js";
import { useEditorState, type EditorApi } from "../use-editor.js";
import { DetailTimeline, MARKER_ROW_H, RULER_H } from "./detail-timeline.js";
import { TimelineHelpLine, TimelineKeys } from "./timeline-help.js";
import { defaultSplit, NAMES_W, setLayout, SPLIT, useTimelineLayout } from "./timeline-layout.js";

/** The handle between the stage and the timeline, px (app.css .ed-split). */
const SPLIT_H = 8;
/** What the timeline needs for nine rows: its bar, the ruler, two marker rows, nine rows and a scroll bar. */
const TIMELINE_NEEDS = 40 + RULER_H + 2 * MARKER_ROW_H + 9 * 28 + 10;
/** In a portrait window: the inspector's strip under the stage, at most (app.css). */
const STRIP_H = 260;

function useSize(ref: RefObject<HTMLElement | null>): { width: number; height: number } {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = (): void =>
      setSize((s) => (s.width === el.clientWidth && s.height === el.clientHeight ? s : { width: el.clientWidth, height: el.clientHeight }));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

export interface TimelineScreenProps {
  editor: EditorApi;
  big: boolean;
  tool: StageTool;
  onPlace: (at: readonly [number, number]) => void;
}

export function TimelineScreen({ editor, big, tool, onPlace }: TimelineScreenProps): ReactElement {
  const playhead = useEditorState(editor.store, (s) => s.playhead);
  const layout = useTimelineLayout();
  const box = useRef<HTMLDivElement>(null);
  const { width, height } = useSize(box);
  const [inspector, setInspector] = useState(false);
  const drag = useRef<{ pointer: number } | null>(null);
  const room = Math.max(0, height - SPLIT_H);
  const portrait = height > width;
  // Untouched: in portrait the stage at full width and the inspector's strip; otherwise about nine rows of timeline.
  const fallback = portrait && room > 0 ? Math.min(0.6, Math.max(0.3, (width * 0.5625 + 8 + STRIP_H) / room)) : defaultSplit(room, TIMELINE_NEEDS);
  const split = layout.split ?? fallback;
  const top = Math.round(split * room);
  const toggleBig = (): void => editor.openScreen(big ? "timeline" : "timeline-detail");

  const onSplitDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { pointer: event.pointerId };
  };
  const onSplitMove = (event: PointerEvent<HTMLDivElement>): void => {
    const el = box.current;
    if (drag.current?.pointer !== event.pointerId || !el || room <= 0) return;
    setLayout({ split: (event.clientY - el.getBoundingClientRect().top - SPLIT_H / 2) / room });
  };
  const onSplitKey = (event: KeyboardEvent<HTMLDivElement>): void => {
    const step = event.key === "ArrowUp" ? -0.04 : event.key === "ArrowDown" ? 0.04 : 0;
    if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      event.stopPropagation();
      setLayout({ split: event.key === "Home" ? SPLIT.min : SPLIT.max });
      return;
    }
    if (step === 0) return;
    event.preventDefault();
    event.stopPropagation();
    setLayout({ split: split + step });
  };

  return (
    <div className={big ? "ed-tlv is-big" : "ed-tlv"} ref={box}>
      {big ? (
        <div className="ed-big-top">
          <div className="tld-stage">
            <EditorStage editor={editor} variant="simple" maxWidth={400} />
            <span className="chip tld-frame-chip">Frame at {clock(playhead)} s</span>
          </div>
          <div className="ed-insp is-strip">
            <Inspector editor={editor} />
          </div>
        </div>
      ) : (
        <div className="ed-top" style={{ height: top }}>
          <div className="centre">
            <EditorStage editor={editor} variant="edit" tool={tool} onPlace={onPlace} />
          </div>
          <div className={inspector ? "ed-insp is-open" : "ed-insp"}>
            <button
              type="button"
              className="btn ghost icon ed-insp-tab"
              aria-expanded={inspector}
              aria-label={inspector ? "Close the layer's settings" : "Open the layer's settings"}
              title={inspector ? "Close the layer's settings" : "The chosen layer's settings"}
              onClick={() => setInspector(!inspector)}
            >
              <Icon name={inspector ? "right" : "sliders"} size="sm" />
            </button>
            <Inspector editor={editor} />
          </div>
        </div>
      )}
      {!big && (
        <div
          className="ed-split"
          role="separator"
          aria-orientation="horizontal"
          aria-label="Share the height between the stage and the timeline"
          aria-valuemin={Math.round(SPLIT.min * 100)}
          aria-valuemax={Math.round(SPLIT.max * 100)}
          aria-valuenow={Math.round(split * 100)}
          tabIndex={0}
          title="Drag to share the height between the stage and the timeline. Double-click to put it back."
          onPointerDown={onSplitDown}
          onPointerMove={onSplitMove}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
          onDoubleClick={() => setLayout({ split: null })}
          onKeyDown={onSplitKey}
        />
      )}
      {big && <TimelineHelpLine />}
      <div className="ed-tl">
        <DetailTimeline editor={editor} big={big} onBig={toggleBig} namesMax={width > 0 ? Math.max(NAMES_W.min, Math.round(width / 4)) : undefined} />
      </div>
      {big && <TimelineKeys />}
    </div>
  );
}
