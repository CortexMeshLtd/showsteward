/**
 * S-01's sidebar (decision 62, UX-028): six groups whose headings fold, so every heading is in view at
 * 1366 x 768. The current page's group opens by itself; a folded group shows how many pages it has and carries any
 * badge of its pages (Connections carries OBS's). Open and folded groups are remembered per group.
 * It has the pages chosen on Features (S-65, decision 85), which Add features opens, always in view at its foot.
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type MouseEvent, type ReactElement } from "react";
import { Chip, Icon, NavItem } from "@showsteward/ui";
import { obsAttention } from "../connections/connections-format.js";
import { useTopic } from "../bridge.js";
import { studioMenu } from "./features-format.js";
import { allOpenHeight, groupOpen, readGroups, SIDEBAR_GROUPS_KEY, type RememberedGroups } from "./sidebar-groups.js";
import { LATER, STUDIO_SIDEBAR, type StudioGroup, type StudioRoute } from "./studio-routes.js";

const slug = (group: string): string => group.toLowerCase().replace(/\s+/g, "-");

const remembered = (): RememberedGroups => {
  try {
    return readGroups(localStorage.getItem(SIDEBAR_GROUPS_KEY));
  } catch {
    return {};
  }
};

const subscribeHeight = (changed: () => void): (() => void) => {
  window.addEventListener("resize", changed);
  return () => window.removeEventListener("resize", changed);
};

/** Up and Down move between the group headings and the pages in view; Home and End jump to the ends. */
function sidebarKeys(event: KeyboardEvent<HTMLElement>): void {
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>(".nav-group, ul:not([hidden]) .nav-item, .sb-foot > .nav-item")];
  const at = items.findIndex((el) => el === document.activeElement);
  if (at < 0) return;
  const to =
    event.key === "ArrowDown"
      ? Math.min(items.length - 1, at + 1)
      : event.key === "ArrowUp"
        ? Math.max(0, at - 1)
        : event.key === "Home"
          ? 0
          : event.key === "End"
            ? items.length - 1
            : null;
  if (to === null) return;
  event.preventDefault();
  items[to]?.focus();
}

export function StudioSidebar({ route, onClickCapture }: { route: StudioRoute; onClickCapture?: (event: MouseEvent<HTMLElement>) => void }): ReactElement {
  // S-05's count beside OBS: scenes missing ShowSteward's source, and a source that needs repair.
  const attention = obsAttention(useTopic("obs.sources"));
  const shown = useTopic("features.state")?.shown ?? null;
  const menu = useMemo(() => studioMenu(shown), [shown]);
  const pages = useMemo(() => menu.flatMap(({ entries }) => entries.map((e) => e.label)), [menu]);
  // A page just put in the menu shows itself for a moment; none does when the menu is first drawn.
  const before = useRef<readonly string[] | null>(null);
  const [fresh, setFresh] = useState<readonly string[]>([]);
  useEffect(() => {
    if (shown === null) return;
    const was = before.current;
    before.current = pages;
    if (was) setFresh(pages.filter((p) => !was.includes(p)));
  }, [shown, pages]);
  const [groups, setGroups] = useState<RememberedGroups>(remembered);
  const windowHeight = useSyncExternalStore(subscribeHeight, () => window.innerHeight);
  const current: StudioGroup | null = STUDIO_SIDEBAR.find(({ entries }) => entries.some((e) => e.route === route))?.group ?? null;
  const roomForAll = route === "features" || windowHeight >= allOpenHeight(pages.length);
  // The current group, folded by hand on this page; it opens again on the next page.
  const [foldedHere, setFoldedHere] = useState(false);
  useEffect(() => setFoldedHere(false), [route]);

  const toggle = (group: StudioGroup, open: boolean): void => {
    if (group === current) setFoldedHere(open);
    const next = { ...groups, [group]: !open };
    setGroups(next);
    try {
      localStorage.setItem(SIDEBAR_GROUPS_KEY, JSON.stringify(next));
    } catch {
      // Not kept; it still folds for now.
    }
  };

  return (
    <nav className="sidebar sb-folds" id="sidebar" aria-label="Studio" onKeyDown={sidebarKeys} onClickCapture={onClickCapture}>
      {menu.map(({ group, entries }) => {
        const open = groupOpen(group, { remembered: groups, current, foldedHere, roomForAll });
        const id = slug(group);
        // A folded group carries its pages' badges.
        const badge = entries.some((e) => e.route === "obs") && attention > 0 ? String(attention) : null;
        return (
          <div className="nav-group-box" key={group} data-group={group}>
            <button
              type="button"
              className="nav-group"
              aria-expanded={open}
              aria-controls={`nav-list-${id}`}
              onClick={() => toggle(group, open)}
              aria-label={[
                group,
                !open && badge ? `${badge} ${badge === "1" ? "needs" : "need"} a look` : "",
                !open ? `${entries.length} ${entries.length === 1 ? "page" : "pages"}` : "",
              ]
                .filter(Boolean)
                .join(", ")}
            >
              <Icon name={open ? "down" : "right"} size="sm" />
              {/* Names its list; not a heading, so the page's h1 is the first heading (UX-032, SYS-12). */}
              <span className="nav-group-name" id={`nav-${id}`}>
                {group}
              </span>
              {!open && badge && <Chip tone="warn">{badge}</Chip>}
              {!open && <span className="nav-group-n">{entries.length}</span>}
            </button>
            <ul id={`nav-list-${id}`} aria-labelledby={`nav-${id}`} hidden={!open}>
              {entries.map((entry) => (
                <li key={entry.label} className={fresh.includes(entry.label) ? "sb-new" : undefined}>
                  <NavItem
                    label={entry.label}
                    icon={entry.icon}
                    href={entry.href ?? (entry.route ? `#${entry.route}` : undefined)}
                    current={entry.route === route}
                    disabledReason={entry.route ? undefined : `${entry.label} ${LATER}.`}
                    external={entry.opens}
                    chip={entry.route === "obs" && attention > 0 ? { text: String(attention), tone: "warn" } : undefined}
                  />
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      <div className="sb-foot">
        <NavItem label="Add features" icon="plus" href="#features" current={route === "features"} />
      </div>
    </nav>
  );
}
