/**
 * The layouts across the top of Overlay layouts (S-O02, decision records 47, 61 and 93), on one line: a tab for each, with a
 * green dot on the one viewers see now, New layout and Layout options; then the scenes the open one shows on, and "Scenes and
 * address…" (S-O27, layout-source.tsx). Under it, only while something needs putting right: its In OBS line, and the scenes
 * that hold too many overlay sources. Tab reaches the tabs once; the arrow keys, Home and End move between layouts.
 *
 * The tabs scroll sideways when there isn't room for them all, with the open one in view (UX-021), and then "All layouts (8)"
 * lists every layout by its whole name and scenes, and opens one.
 */
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactElement, type Ref } from "react";
import { OVERLAY_LAYOUT_LIMITS } from "@showsteward/protocol";
import { Button, Chip, Icon, nextIndex } from "@showsteward/ui";
import { MenuButton, type MenuItem } from "../commands/commands-ui.js";
import { swapOffered } from "./layout-obs-format.js";
import { InObsLine } from "./layout-source.js";
import { alsoShowsOn, atMostLayouts, layoutInfo, MOST_LAYOUTS, sceneKey, sceneChips, showingNow, tabWords, type GroupLayoutsState } from "./layouts-format.js";
import type { LayoutsData } from "./overlay-frame.js";

export type LayoutDialogKind = "new" | "scenes" | "rename" | "delete" | "source" | "swap" | "copy";

export function LayoutBar({
  state,
  open,
  offline,
  tabId,
  panelId,
  optionsRef,
  crowded,
  settle,
  onOpen,
  onDialog,
  onDuplicate,
  onDefault,
}: {
  settle: LayoutsData["settle"];
  state: GroupLayoutsState;
  /** The layout being edited. */
  open: string;
  offline: boolean;
  tabId: (layout: string) => string;
  panelId: string;
  optionsRef: Ref<HTMLButtonElement>;
  /** Decision 77: its scenes that hold more than three overlay sources, in words; null when none does. */
  crowded: string | null;
  onOpen: (layout: string) => void;
  onDialog: (kind: LayoutDialogKind) => void;
  onDuplicate: () => void;
  onDefault: () => void;
}): ReactElement {
  const tabs = useRef(new Map<string, HTMLButtonElement>());
  const row = useRef<HTMLDivElement>(null);
  // Whether there are tabs past the row's edges, and past its right one, where it fades.
  const [crammed, setCrammed] = useState(false);
  const [more, setMore] = useState(false);
  const look = useCallback((): void => {
    const el = row.current;
    if (!el) return;
    setCrammed(el.scrollWidth > el.clientWidth + 1);
    setMore(el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
  }, []);
  // The open tab in view, also when it was chosen from All layouts or the row was narrowed.
  useEffect(() => {
    const el = row.current;
    const tab = tabs.current.get(open);
    if (el && tab) {
      // The row is the tabs' offset parent (app.css .ol-tablist).
      const from = tab.offsetLeft;
      const to = from + tab.offsetWidth;
      if (from < el.scrollLeft) el.scrollLeft = Math.max(0, from - 4);
      // Past the fade at the right edge.
      else if (to > el.scrollLeft + el.clientWidth) el.scrollLeft = to - el.clientWidth + 40;
    }
    look();
  }, [open, state.layouts.length, look]);
  useEffect(() => {
    const el = row.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(look);
    watch.observe(el);
    return () => watch.disconnect();
  }, [look]);
  // Not known while ShowSteward's own service is away.
  const on = offline ? null : showingNow(state);
  const full = atMostLayouts(state);
  const isDefault = open === state.defaultLayout;
  const also = alsoShowsOn(state, open);
  const { shown, rest } = sceneChips(state, open);

  const onTabKey = (event: KeyboardEvent<HTMLElement>): void => {
    const at = state.layouts.findIndex((l) => l.id === open);
    const next = nextIndex(
      at,
      event.key,
      state.layouts.map(() => true),
    );
    if (next === null) return;
    event.preventDefault();
    const id = state.layouts[next]!.id;
    onOpen(id);
    tabs.current.get(id)?.focus();
  };

  const options = (): MenuItem[] => [
    { label: "Rename…", icon: "edit", onSelect: () => onDialog("rename") },
    { label: "Duplicate", icon: "copy", onSelect: onDuplicate, ...(full ? { later: `${OVERLAY_LAYOUT_LIMITS.layouts} is the most` } : {}) },
    { label: "Make this the default", icon: "star", onSelect: onDefault, ...(isDefault ? { later: "it is already" } : {}) },
    ...(swapOffered(state) ? [{ label: "Give each layout its own source…", icon: "obs" as const, onSelect: () => onDialog("swap") }] : []),
    {
      label: "Delete…",
      icon: "trash",
      danger: true,
      divider: true,
      onSelect: () => onDialog("delete"),
      ...(isDefault ? { later: "it is the default" } : {}),
    },
  ];

  return (
    <div className="ol-bar">
      <div className="ol-tabs">
        <div ref={row} className={more ? "ol-tablist more" : "ol-tablist"} role="tablist" aria-label="Layouts" onKeyDown={onTabKey} onScroll={look}>
          {state.layouts.map((l) => {
            const chosen = l.id === open;
            return (
              <button
                key={l.id}
                ref={(el) => {
                  if (el) tabs.current.set(l.id, el);
                  else tabs.current.delete(l.id);
                }}
                type="button"
                role="tab"
                id={tabId(l.id)}
                className={chosen ? "ol-tab on" : "ol-tab"}
                title={`${l.name}: ${tabWords(state, l.id)}`}
                aria-selected={chosen}
                aria-controls={panelId}
                tabIndex={chosen ? 0 : -1}
                onClick={() => onOpen(l.id)}
              >
                <span className="truncate">{l.name}</span>
                {l.id === on && (
                  <span className="dot good" title="Showing in OBS now">
                    <span className="sr-only">Showing in OBS now</span>
                  </span>
                )}
              </button>
            );
          })}
        </div>
        {crammed && (
          <MenuButton
            label="All layouts"
            heading={`All layouts (${state.layouts.length})`}
            align="left"
            className="ol-all-menu"
            items={() =>
              state.layouts.map<MenuItem>((l) => ({
                label: l.name,
                title: l.name,
                checked: l.id === open,
                hint: tabWords(state, l.id).replace(/^Default · /, ""),
                onSelect: () => onOpen(l.id),
              }))
            }
            trigger={
              <button type="button" className="btn sm ol-tabs-btn">
                <Icon name="list" size="sm" />
                <span>{`All layouts (${state.layouts.length})`}</span>
                <Icon name="down" size="sm" />
              </button>
            }
          />
        )}
        <button
          type="button"
          className="btn ghost sm ol-tabs-btn"
          aria-label="New layout"
          disabled={offline || full}
          title={full ? MOST_LAYOUTS : "New layout"}
          onClick={() => onDialog("new")}
        >
          <Icon name="plus" size="sm" /> <span className="ol-bar-word">New layout</span>
        </button>
        <MenuButton
          label="Layout options"
          items={options}
          trigger={
            <button
              ref={optionsRef}
              type="button"
              className="btn ghost icon sm ol-tabs-btn"
              aria-label="Layout options"
              title="Layout options"
              disabled={offline}
            >
              <Icon name="more" size="sm" />
            </button>
          }
        />
        <span className="spacer" />
        <div className="ol-scenes" role="group" aria-label={`Where ${layoutInfo(state, open)?.name ?? "this layout"} shows`}>
          <span className="small muted">Shows on</span>
          {shown.map((s) =>
            s.inObs ? (
              <Chip key={sceneKey(s)} icon="tv">
                <>{s.name}</>
              </Chip>
            ) : (
              <Chip key={sceneKey(s)} tone="warn" icon="alert">
                {s.name}, not in OBS now
              </Chip>
            ),
          )}
          {rest.length > 0 && (
            <span className="small muted" title={rest.join(", ")}>
              and {rest.length} more
            </span>
          )}
          {also && <span className="small muted">{also}</span>}
        </div>
        <Button label="Scenes and address…" size="sm" className="ol-tabs-btn" disabled={offline} onClick={() => onDialog("source")} />
      </div>
      <InObsLine state={state} layout={open} offline={offline} settle={settle} />
      {crowded && <p className="small muted ol-crowded">{crowded}</p>}
    </div>
  );
}
