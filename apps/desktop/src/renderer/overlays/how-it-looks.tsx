/**
 * S-O77: "How it looks" on a widget's page and an alert's, in place of choosing a look there: whose HTML it has, and the one
 * button that opens the theme editor on it. And, at the top of the page, why the built-in one is showing instead.
 */
import { useId, type ReactElement, type ReactNode } from "react";
import type { LookSummary } from "@showsteward/protocol";
import { Banner, Button, Icon } from "@showsteward/ui";
import { useNow } from "../connections/use-now.js";
import { useEditTheme, type ThemeToEdit } from "./edit-theme.js";
import type { EditorAt } from "./look-routes.js";
import { offWords } from "./widget-html.js";

export function HowItLooks({
  theme,
  at,
  text,
  disabled = false,
  before,
  picture,
  children,
}: {
  /** The theme in use. A built-in one asks first: a copy of it is what is edited. */
  theme: ThemeToEdit;
  /** What the theme editor opens on; null when there is nothing in it to edit, and then there is no button. */
  at: EditorAt | null;
  /** "From your theme, My Marquee, which has its own HTML for goal bars." */
  text: string;
  disabled?: boolean;
  /** Saves what waits in the page's form first. */
  before?: () => Promise<unknown>;
  picture?: ReactNode;
  /** What else there is to say, under the line. */
  children?: ReactNode;
}): ReactElement {
  const id = useId();
  const [edit, dialog] = useEditTheme();
  const press = async (): Promise<void> => {
    await before?.();
    edit(theme, at);
  };
  return (
    <section className="card hl-card" aria-labelledby={id}>
      {picture ?? <Icon name="palette" size="lg" className="hl-icon" />}
      <div className="grow">
        <h2 id={id} className="hl-title">
          How it looks
        </h2>
        <div className="small muted">{text}</div>
        {children}
      </div>
      {at !== null && <Button label={`Edit in ${theme.name}`} asWritten icon="edit" disabled={disabled} onClick={() => void press()} />}
      {dialog}
    </section>
  );
}

/** The HTML a widget has and that isn't showing, with the way to it. Nothing while it is showing. */
export function HtmlOff({ look }: { look: Pick<LookSummary, "home" | "held" | "passes" | "fault"> | null }): ReactElement | null {
  const now = useNow(look?.fault?.kind === "undrawn" ? 5_000 : null);
  const [edit] = useEditTheme();
  const words = look && offWords(look, now);
  if (!look || !words) return null;
  const { theme, place } = look.home;
  return (
    <div role="alert" data-html-off={look.held ? "held" : (look.fault?.kind ?? "problems")}>
      <Banner
        tone="warn"
        className="ovs-banner"
        title={words.title}
        text={words.text}
        asWritten
        actions={<Button label={look.held ? "Look at it" : "Edit its HTML"} size="sm" onClick={() => edit({ id: theme, name: "" }, place, "html")} />}
      />
    </div>
  );
}
