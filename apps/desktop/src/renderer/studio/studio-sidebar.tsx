/**
 * The Studio's menu (S-01; decisions 62, 85 and 94): the same on every page and at every window size, its groups folding
 * under their headings. Groups stay as the streamer left them, kept between starts; arriving at a page opens its group and
 * closes none. Home is a page by itself above them (decision 97). A folded group shows how many pages it has and carries any badge of its pages (Connections carries OBS's).
 * It has the pages chosen on Features (S-65), which Add features opens, always in view at its foot.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactElement } from "react";
import { Chip, Icon, NavItem } from "@showsteward/ui";
import { obsAttention } from "../connections/connections-format.js";
import { useTopic } from "../bridge.js";
import { studioMenu } from "./features-format.js";
import { allOpenHeight, readGroups, SIDEBAR_GROUPS_KEY, startingGroups, withOpen, type OpenGroups } from "./sidebar-groups.js";
import { LATER, STUDIO_SIDEBAR, type StudioGroup, type StudioRoute } from "./studio-routes.js";

const slug = (group: string): string => group.toLowerCase().replace(/\s+/g, "-");

const remembered = (): OpenGroups => {
  try {
    return readGroups(localStorage.getItem(SIDEBAR_GROUPS_KEY));
  } catch {
    return {};
  }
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
  const attention = obsAttention(useTopic("obs.sources"), useTopic("overlayLayouts.state"));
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
    if (!was) return;
    const added = pages.filter((p) => !was.includes(p));
    setFresh(added);
    // Its group opens, so a page switched on in Features is seen to arrive.
    const theirs = menu.filter(({ entries }) => entries.some((e) => added.includes(e.label))).map(({ group }) => group);
    if (theirs.length > 0) setGroups((now) => withOpen(now, ...theirs));
  }, [shown, pages, menu]);
  const [groups, setGroups] = useState<OpenGroups>(remembered);
  const current: StudioGroup | null = STUDIO_SIDEBAR.find(({ entries }) => entries.some((e) => e.route === route))?.group ?? null;
  // The first time, once it is known which pages there are.
  useLayoutEffect(() => {
    if (shown !== null) setGroups((now) => startingGroups(now, window.innerHeight >= allOpenHeight(pages.length)));
    // Only then: a window made taller later opens nothing by itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown !== null]);
  useLayoutEffect(() => {
    if (current) setGroups((now) => withOpen(now, current));
  }, [route, current]);
  // In a short window the page's entry may be further down than there is room for: it is brought into view, and kept there as the window is made smaller.
  const inView = current !== null && groups[current] === true;
  useLayoutEffect(() => {
    if (!inView || shown === null) return;
    const show = (): void => document.querySelector('#sidebar ul [aria-current="page"]')?.scrollIntoView({ block: "nearest" });
    show();
    window.addEventListener("resize", show);
    return () => window.removeEventListener("resize", show);
    // Only as a page is reached or its group opens, not whenever the menu's pages change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route, inView, shown !== null]);
  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_GROUPS_KEY, JSON.stringify(groups));
    } catch {
      // Not kept; it still folds for now.
    }
  }, [groups]);

  return (
    <nav className="sidebar sb-folds" id="sidebar" aria-label="Studio" onKeyDown={sidebarKeys} onClickCapture={onClickCapture}>
      {menu.map(({ group, entries }) => {
        const alone = group === "Home";
        const open = alone || (groups[group] ?? false);
        const id = slug(group);
        // A folded group carries its pages' badges.
        const badge = entries.some((e) => e.route === "obs") && attention > 0 ? String(attention) : null;
        return (
          <div className="nav-group-box" key={group} data-group={group}>
            {!alone && (
              <button
                type="button"
                className="nav-group"
                aria-expanded={open}
                aria-controls={`nav-list-${id}`}
                onClick={() => setGroups({ ...groups, [group]: !open })}
                aria-label={[
                  group,
                  !open && badge ? `${badge} ${badge === "1" ? "needs" : "need"} a look` : "",
                  !open ? `${entries.length} ${entries.length === 1 ? "page" : "pages"}` : "",
                ]
                  .filter(Boolean)
                  .join(", ")}
              >
                {/* Names its list; not a heading, so the page's h1 is the first heading (UX-032, SYS-12). */}
                <span className="nav-group-name" id={`nav-${id}`}>
                  {group}
                </span>
                {!open && badge && <Chip tone="warn">{badge}</Chip>}
                {!open && <span className="nav-group-n">{entries.length}</span>}
                <Icon name="down" size="sm" />
              </button>
            )}
            <ul id={`nav-list-${id}`} aria-labelledby={alone ? undefined : `nav-${id}`} hidden={!open}>
              {entries.map((entry) => (
                <li key={entry.label} className={fresh.includes(entry.label) ? "sb-new" : undefined}>
                  <NavItem
                    label={entry.label}
                    icon={entry.icon}
                    href={entry.route ? `#${entry.route}` : undefined}
                    current={entry.route === route}
                    disabledReason={entry.route ? undefined : `${entry.label} ${LATER}.`}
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
