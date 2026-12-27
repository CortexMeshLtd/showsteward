/**
 * The Studio rail: S-01's sidebar folded to icons, the one rail every folded Studio page uses
 * (the editors, Make your own voice, the importer, and the Look group's overlay pages). Show the
 * sidebar at the top, the sidebar's groups in its order, Your show among them (the group you are in
 * keeps its own icon, marked as current, and goes back to that page's list), and Back to the dashboard at the
 * bottom, where Animation Studio has it (decision records 41 and 58).
 */
import { useMemo, type MouseEvent, type ReactElement } from "react";
import { navKeyDown, RailItem, type IconName } from "@showsteward/ui";
import { useBridge, useTopic } from "../bridge.js";
import { studioMenu, type StudioMenu } from "./features-format.js";
import { studioGroupOf, type StudioGroup, type StudioRoute } from "./studio-routes.js";

/**
 * Each group's icon on the rail. Every group has one, so a new group can't be left off the rail. None is a page's icon
 * in the sidebar, so an icon means one thing on every page (UX-148, as docs/v2/audit/mockups/app-pages-sidebar.html draws
 * them; studio-rail.unit.test.ts).
 */
export const GROUP_ICONS: Readonly<Record<StudioGroup, IconName>> = {
  Stream: "megaphone",
  "Your show": "video",
  Look: "image",
  Sound: "headphones",
  Connections: "link",
  App: "power",
};

/** Where each group goes from the rail: its first page in the menu (decision 85). */
export const railGroups = (menu: StudioMenu): { group: StudioGroup; icon: IconName; href: string }[] =>
  menu.map(({ group, entries }) => {
    const first = entries.find((e) => e.route !== null);
    return { group, icon: GROUP_ICONS[group], href: first?.href ?? `#${first?.route ?? "home"}` };
  });

export function StudioRail({
  route,
  onShowSidebar,
  onClickCapture,
}: {
  route: StudioRoute;
  onShowSidebar: () => void;
  /** A page chosen here (the Studio puts the keyboard on its heading). */
  onClickCapture?: (event: MouseEvent<HTMLElement>) => void;
}): ReactElement {
  const bridge = useBridge();
  const here = studioGroupOf(route);
  const shown = useTopic("features.state")?.shown ?? null;
  const groups = useMemo(() => railGroups(studioMenu(shown)), [shown]);
  return (
    <nav className="rail" id="rail" aria-label="Studio groups" onKeyDown={navKeyDown} onClickCapture={onClickCapture}>
      <RailItem label="Show the sidebar" icon="right" onSelect={onShowSidebar} />
      {groups.map(({ group, icon, href }) =>
        here?.group === group ? (
          <RailItem key={group} label={group} icon={icon} href={`#${route}`} current />
        ) : (
          <RailItem key={group} label={group} icon={icon} href={href} />
        ),
      )}
      <span className="spacer" />
      <RailItem label="Back to the dashboard" icon="home" onSelect={() => void bridge.windows.open("dashboard")} />
    </nav>
  );
}
