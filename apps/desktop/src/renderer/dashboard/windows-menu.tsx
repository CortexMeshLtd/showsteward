/**
 * D-60 (decision 83): the dashboard's Windows button, beside Edit layout, and its menu: each of the streamer's extra
 * windows by name, with the panels in it and whether it is open, and New window. Pressing one opens it or brings it to
 * the front.
 */
import type { ReactElement } from "react";
import { MAX_EXTRA_WINDOWS, type ExtraWindow } from "@showsteward/protocol";
import { Icon, MenuButton, type MenuItem } from "@showsteward/ui";
import { roomForMore } from "./extra-windows-model.js";
import { panelsOn } from "./layout-model.js";
import { PANELS } from "./panels.js";
import type { ExtraWindowsModel } from "./use-extra-windows.js";

/** The menu's second line: the panels by name, in the order they are read. */
const panelsLine = (window: ExtraWindow): string =>
  panelsOn(window.layout)
    .map((id) => PANELS[id].title)
    .join(", ") || "No panels yet";

export function WindowsMenu({
  windows,
  model,
  connected,
}: {
  windows: readonly ExtraWindow[];
  model: ExtraWindowsModel;
  /** The background service answers: without it nothing new can be kept. */
  connected: boolean;
}): ReactElement {
  const items = (): MenuItem[] => [
    ...windows.map((w): MenuItem => ({
      id: w.id,
      label: w.name,
      title: w.name,
      second: panelsLine(w),
      icon: "monitor",
      hint: model.open.includes(w.id) ? "Open" : undefined,
      onSelect: () => model.show(w.id),
    })),
    {
      id: "new",
      label: "New window",
      icon: "plus",
      divider: windows.length > 0,
      second: windows.length > 0 ? "" : "Put panels on another monitor",
      later: !connected ? "Not connected" : roomForMore(windows) ? undefined : `${MAX_EXTRA_WINDOWS} at most`,
      onSelect: model.make,
    },
  ];
  return (
    <MenuButton
      label="Your windows"
      heading="Your windows"
      className="win-menu"
      items={items}
      trigger={
        <button type="button" id="windows-button" className="btn ghost icon sm" title="Windows" aria-label="Windows">
          <Icon name="monitor" size="sm" />
        </button>
      }
    />
  );
}
