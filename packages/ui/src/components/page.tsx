/**
 * The frame of a Studio page (decision 62: UX-005, UX-032, UX-035, UX-037). Use these instead of
 * writing a page's head, crumbs or an editor's footer by hand.
 *
 *   <PageHeader title="Ko-fi" lead="Donations from your Ko-fi page." crumbs={[{ label: "Integrations", href: "#integrations" }, { label: "Ko-fi" }]} actions={…} />
 *       The title (the page's one h1, which takes the focus when the page opens and shows no ring
 *       for it) and one line about the page on the left; the page's actions and its own switch on
 *       the right, at the page box's edge. Tabs and banners go under it, never above the title.
 *       The crumbs (only below a menu entry: the entry, then the page, words as the menu has them)
 *       are drawn by the window's frame in its Back bar (decision 94), never in the page: the frame
 *       gives the place for it with PageFrameContext. A page with a head of its own gives the same
 *       crumbs with <Crumbs trail={…} />.
 *
 *   <EditorFooter start={<Delete/>} status="All changes saved" secondary={<Undo/>} primary={<Save/>} />
 *       The one footer every editor ends with: actions on this item on the left (Delete, Duplicate),
 *       then the save status on the right. Only a page that waits for Save has buttons after it:
 *       the way out of every page is the Back bar.
 *
 *   <SkipLink target={() => …} /> the first Tab stop of a window with a long sidebar: "Skip to the page".
 *   <SkipPast to="going-live" label="Skip past the parts" /> a way past a long list (UX-037), seen only while
 *       it has the focus; Enter puts the keyboard on what follows (an element with that id and tabIndex -1).
 *
 *   <PageColumns><section className="sec">…</section>…</PageColumns> the groups of a page of settings, straight under its
 *       PageHeader (and tabs): one, two or three columns by the room the page has (decision 98; page-columns.tsx).
 *
 * Page widths (the page box) are tokens: --page-w for settings and list pages (--page-w-2 and --page-w-3 in two and three
 * columns), --page-w-wide for a page with a side column, and no limit for a canvas (page.css).
 */
import { createContext, useContext, type ReactElement, type ReactNode, type Ref } from "react";
import { createPortal } from "react-dom";
import { Icon } from "../icons/icons.js";
import { ownWords, spellNode } from "../spelling.js";
import { Button } from "./button.js";

export interface Crumb {
  label: string;
  /** Where it goes; none for the page itself. */
  href?: string;
  /** It is somebody's own name (a reward's, a wheel's): left as written (spelling.ts). */
  asWritten?: boolean;
}

/** What a window's frame gives the pages in it: where the Back bar goes, and where Back goes from a page with this trail. */
export interface PageFrame {
  /** The place above the page for the bar; null until it is drawn. */
  slot: HTMLElement | null;
  back(trail: readonly Crumb[]): { label: string; go: () => void };
}

export const PageFrameContext = createContext<PageFrame | null>(null);

/** The Back bar (decision 94): Back, then the path to this page as links, the last one being this page. */
export function BackBar({ trail, label, onBack }: { trail: readonly Crumb[]; label: string; onBack: () => void }): ReactElement {
  return (
    <div className="back-bar">
      <Button label={label} asWritten icon="left" size="sm" className="back" onClick={onBack} />
      <nav className="crumbs" aria-label="You are here">
        <ol>
          {trail.map((crumb, i) => {
            const last = i === trail.length - 1;
            const words = ownWords(crumb.label, crumb.asWritten);
            return (
              <li key={`${i}-${crumb.label}`} className="crumb">
                {i > 0 && (
                  <span className="crumb-sep" aria-hidden="true">
                    ›
                  </span>
                )}
                {last ? <b aria-current="page">{words}</b> : crumb.href ? <a href={crumb.href}>{words}</a> : <span>{words}</span>}
              </li>
            );
          })}
        </ol>
      </nav>
    </div>
  );
}

/** Gives the window's frame the trail to this page, for its Back bar. Draws nothing on a page the menu opens itself, or in a window without the bar. */
export function Crumbs({ trail }: { trail: readonly Crumb[] }): ReactElement | null {
  const frame = useContext(PageFrameContext);
  if (!frame?.slot || trail.length < 2) return null;
  const { label, go } = frame.back(trail);
  return createPortal(<BackBar trail={trail} label={label} onBack={go} />, frame.slot);
}

export interface PageHeaderProps {
  /** The page's name: its one h1. Somebody's own name for a thing goes in as an element, so its spelling is left. */
  title: ReactNode;
  /** One line about the page, under the title. */
  lead?: ReactNode;
  /** The trail to this page, from its menu entry and ending with it, for the Back bar; leave out on a page the menu opens itself. */
  crumbs?: readonly Crumb[];
  /** The page's actions and its own switch, at the right. */
  actions?: ReactNode;
  /** Before the title (a service's logo). */
  art?: ReactNode;
  /** The h1's id, for the page's aria-labelledby. */
  headingId?: string;
  headingRef?: Ref<HTMLHeadingElement>;
  /** More classes on the head row. */
  className?: string;
  /** Under the title and its line, in the same column (a chip, a short status). */
  children?: ReactNode;
}

export function PageHeader({ title, lead, crumbs, actions, art, headingId, headingRef, className, children }: PageHeaderProps): ReactElement {
  return (
    <>
      {crumbs && crumbs.length > 0 && <Crumbs trail={crumbs} />}
      <div className={className ? `content-head page-head ${className}` : "content-head page-head"}>
        {art}
        <div className="grow">
          <h1 id={headingId} ref={headingRef} tabIndex={-1}>
            {spellNode(title)}
          </h1>
          {lead && <p>{spellNode(lead)}</p>}
          {children}
        </div>
        {actions && <div className="page-actions">{actions}</div>}
      </div>
    </>
  );
}

export type EditorStatusTone = "quiet" | "saved" | "warn" | "bad";

export interface EditorFooterProps {
  /** Actions on this item, at the left: Delete, Duplicate. */
  start?: ReactNode;
  /** Whether the change is kept: "All changes saved", "Not saved to Twitch yet". Read out as it changes. */
  status?: ReactNode;
  /** "saved" adds a tick, "warn" and "bad" colour it. */
  tone?: EditorStatusTone;
  /** The second button, on a page that waits for Save: Undo changes. */
  secondary?: ReactNode;
  /** The main button, on a page that waits for it: Save, Save to Twitch. */
  primary?: ReactNode;
}

export function EditorFooter({ start, status, tone = "quiet", secondary, primary }: EditorFooterProps): ReactElement {
  return (
    <div className="foot editor-foot" data-toasts-above="">
      {start}
      <span className="spacer" />
      <span className={`editor-status small ${tone}`} role="status">
        {status && tone === "saved" && <Icon name="check" size="sm" />}
        {status && tone === "warn" && <Icon name="alert" size="sm" />}
        {spellNode(status)}
      </span>
      {secondary}
      {primary}
    </div>
  );
}

/**
 * "Skip to the page": the first Tab stop, seen only when it has the focus. Enter puts the keyboard on
 * the page's heading (or what `target` finds). A button, not a link: the windows route by the address's hash.
 */
export function SkipLink({ target, label = "Skip to the page" }: { target: () => HTMLElement | null; label?: string }): ReactElement {
  return (
    <button
      type="button"
      className="skip-link"
      onClick={() => {
        const to = target();
        to?.focus();
        to?.scrollIntoView({ block: "nearest" });
      }}
    >
      {label}
    </button>
  );
}

/** A way past a long list for the keyboard (UX-037): seen only while it has the focus. A button, as the windows route by the hash. */
export function SkipPast({ to, label }: { to: string; label: string }): ReactElement {
  return (
    <button
      type="button"
      className="btn sm skip-past"
      onClick={() => {
        const target = document.getElementById(to);
        target?.focus();
        target?.scrollIntoView({ block: "nearest" });
      }}
    >
      {label}
    </button>
  );
}
