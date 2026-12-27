import type { CSSProperties, HTMLAttributes, ReactElement, ReactNode } from "react";
import { Icon, type IconName } from "../icons/icons.js";
import { ownWords, spellNode } from "../spelling.js";

export type Tone = "neutral" | "good" | "warn" | "bad" | "info" | "accent";

/** The Core's health states (same values as the protocol's HealthState). "off": not set up or switched off, shown grey. */
export type HealthState = "ok" | "off" | "degraded" | "failed";

/** How each health state looks and reads. Words as in the Diagnostics mock-up (S-23). */
export const HEALTH_LOOK: Readonly<Record<HealthState, { tone: Tone; icon: IconName; check: string; overall: string }>> = {
  ok: { tone: "good", icon: "check", check: "Pass", overall: "All good" },
  off: { tone: "neutral", icon: "minus", check: "Not set up", overall: "Not set up" },
  degraded: { tone: "warn", icon: "alert", check: "Warning", overall: "Needs a look" },
  failed: { tone: "bad", icon: "alert", check: "Problem", overall: "Not working" },
};

/** The class for a tone (none for neutral). */
export const toneClass = (tone: Tone | undefined): string | false => tone !== undefined && tone !== "neutral" && tone;

const classes = (...names: (string | false | null | undefined)[]): string => names.filter(Boolean).join(" ");

export interface ChipProps {
  tone?: Tone;
  icon?: IconName;
  /** A coloured dot before the text (in place of an icon). */
  dot?: boolean;
  className?: string;
  children?: ReactNode;
}

/** A small status pill. A plain string is ShowSteward's own word; somebody's name goes in as an element. */
export function Chip({ tone, icon, dot, className, children }: ChipProps): ReactElement {
  return (
    <span className={classes("chip", toneClass(tone), className)}>
      {icon && <Icon name={icon} size="sm" />}
      {dot && <span className={classes("dot", toneClass(tone))} />}
      {spellNode(children)}
    </span>
  );
}

/** The pill for one health check ("Pass", "Not set up", "Warning", "Problem"). `label` words an "off" check more exactly ("Closed"). */
export function HealthChip({ state, label }: { state: HealthState; label?: string }): ReactElement {
  const look = HEALTH_LOOK[state];
  return (
    <Chip tone={look.tone} icon={look.icon}>
      {label ?? look.check}
    </Chip>
  );
}

/** The top-bar health pill for `state`. */
export function HealthPill({ state, ...rest }: { state: HealthState } & HTMLAttributes<HTMLSpanElement>): ReactElement {
  const look = HEALTH_LOOK[state];
  return (
    <span {...rest} className={`health ${String(look.tone)}`} data-state={state}>
      <Icon name={look.icon} size="sm" />
      {look.overall}
    </span>
  );
}

export type BadgeKind = "plain" | "mod" | "vip" | "sub" | "host" | "new";

export function Badge({ kind = "plain", title, children }: { kind?: BadgeKind; title?: string; children: ReactNode }): ReactElement {
  return (
    <span className={classes("badge", kind !== "plain" && kind)} title={title}>
      {children}
    </span>
  );
}

export interface BannerProps {
  tone?: Exclude<Tone, "accent">;
  title: string;
  text?: string | null;
  /** The title or text hold a name or a sentence from the Core: left as written (spelling.ts). */
  asWritten?: boolean;
  icon?: IconName;
  actions?: ReactNode;
  /** Extra classes, e.g. "strip" for the form that sits under a top bar. */
  className?: string;
}

const BANNER_ICON: Record<Exclude<Tone, "accent">, IconName> = { neutral: "info", info: "info", good: "check", warn: "alert", bad: "alert" };

/**
 * A banner. Its words carry the meaning (the icon is decorative). Put it in a live region, or
 * give it role="status" / "alert", if it appears while the user is looking.
 */
export function Banner({ tone = "info", title, text, asWritten, icon, actions, className }: BannerProps): ReactElement {
  return (
    <div className={classes("banner", toneClass(tone), className)}>
      <Icon name={icon ?? BANNER_ICON[tone]} />
      <div className="grow">
        <b>{ownWords(title, asWritten)}</b>
        {text && <span>{ownWords(text, asWritten)}</span>}
      </div>
      {actions ? <div className="actions">{actions}</div> : null}
    </div>
  );
}

/** A progress bar, 0 to 1. Labelled for screen readers. */
export function Progress({ value, label }: { value: number; label: string }): ReactElement {
  const pct = Math.round(Math.min(1, Math.max(0, value)) * 100);
  return (
    <div className="progress" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
      <i style={{ "--v": `${pct}%` } as CSSProperties} />
    </div>
  );
}

export interface EmptyStateProps {
  icon: IconName;
  title: string;
  text?: string;
  /** The title or text hold a name or a sentence from the Core: left as written (spelling.ts). */
  asWritten?: boolean;
  action?: ReactNode;
}

export function EmptyState({ icon, title, text, asWritten, action }: EmptyStateProps): ReactElement {
  return (
    <div className="empty">
      <Icon name={icon} size="xl" />
      <b>{ownWords(title, asWritten)}</b>
      {text && <p>{ownWords(text, asWritten)}</p>}
      {action}
    </div>
  );
}
