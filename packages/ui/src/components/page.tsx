/**
 * The frame of a Studio page (decision 62: UX-005, UX-032, UX-035, UX-037). Use these instead of
 * writing a page's head, crumbs or an editor's footer by hand.
 *
 *   <PageHeader title="Ko-fi" lead="Donations from your Ko-fi page." crumbs={[{ label: "Connections" }, { label: "Integrations", href: "#integrations" }, { label: "Ko-fi" }]} actions={…} />
 *       The crumbs (only below a sidebar entry: the sidebar group, then the entry, then the page,
 *       one "›" between, words as the sidebar has them), then the title (the page's one h1, which
 *       takes the focus when the page opens and shows no ring for it) and one line about the page on
 *       the left; the page's actions and its own switch on the right, at the page box's edge. Tabs
 *       and banners go under it, never above the title.
 *
 *   <EditorFooter start={<Delete/>} status="All changes saved" secondary={<Cancel/>} primary={<Done/>} />
 *       The one footer every editor ends with: actions on this item on the left (Delete, Duplicate),
 *       then the save status, the second button and the main one on the right.
 *
 *   <SkipLink target={() => …} /> the first Tab stop of a window with a long sidebar: "Skip to the page".
 *   <SkipPast to="going-live" label="Skip past the parts" /> a way past a long list (UX-037), seen only while
 *       it has the focus; Enter puts the keyboard on what follows (an element with that id and tabIndex -1).
 *
 * Page widths (the page box) are tokens: --page-w for settings and list pages, --page-w-wide for a
 * page with a side column, and no limit for a canvas (`.page-box`, `.page-box.wide` in page.css).
 */
import type { ReactElement, ReactNode, Ref } from "react";
import { Icon } from "../icons/icons.js";
import { ownWords, spellNode } from "../spelling.js";

export interface Crumb {
  label: string;
  /** Where it goes; none for the sidebar group (not a page) and for the page itself. */
  href?: string;
  /** It is somebody's own name (a reward's, a wheel's): left as written (spelling.ts). */
  asWritten?: boolean;
}

/** The trail above a page's title: a nav named "You are here", the last crumb being this page. */
export function Crumbs({ trail }: { trail: readonly Crumb[] }): ReactElement {
  return (
    <nav className="crumbs" aria-label="You are here">
      {trail.map((crumb, i) => {
        const last = i === trail.length - 1;
        const words = ownWords(crumb.label, crumb.asWritten);
        return (
          <span key={`${i}-${crumb.label}`} className="crumb">
            {i > 0 && (
              <span className="crumb-sep" aria-hidden="true">
                ›
              </span>
            )}
            {last ? <b aria-current="page">{words}</b> : crumb.href ? <a href={crumb.href}>{words}</a> : <span>{words}</span>}
          </span>
        );
      })}
    </nav>
  );
}

export interface PageHeaderProps {
  /** The page's name: its one h1. Somebody's own name for a thing goes in as an element, so its spelling is left. */
  title: ReactNode;
  /** One line about the page, under the title. */
  lead?: ReactNode;
  /** The trail to this page, ending with it; leave out on a page the sidebar opens itself. */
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
  /** The second button: Cancel, Reset to built-in. */
  secondary?: ReactNode;
  /** The main button: Done, Save to Twitch. */
  primary: ReactNode;
  className?: string;
}

export function EditorFooter({ start, status, tone = "quiet", secondary, primary, className }: EditorFooterProps): ReactElement {
  return (
    <div className={className ? `foot editor-foot ${className}` : "foot editor-foot"} data-toasts-above="">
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
