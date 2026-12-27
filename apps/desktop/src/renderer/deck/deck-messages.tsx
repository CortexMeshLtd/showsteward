/**
 * The deck's full-screen messages (`.dk-msg`): the frame K-01's steps use, and K-05's two
 * states, "Can't reach ShowSteward" and "This device was removed". The deck never shows buttons
 * that will not work: these take the whole screen instead.
 */
import { useEffect, useRef, type ReactElement, type ReactNode } from "react";
import { Icon, type IconName } from "@showsteward/ui";
import type { DeckForm } from "@showsteward/protocol";

export interface MessageProps {
  /** A stable hook for tests: `data-screen` on the frame. */
  screen: string;
  icon?: { name: IconName; tone: "info" | "good" | "warn" | "dim" | "bad" };
  brand?: boolean;
  title: string;
  children?: ReactNode;
  className?: string;
}

/** One screen: icon, title, then its own parts. The title takes focus, so a screen reader reads the new screen. */
export function MessageScreen({ screen, icon, brand, title, children, className }: MessageProps): ReactElement {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, [screen]);
  return (
    <main className={["dk-msg", className].filter(Boolean).join(" ")} data-screen={screen}>
      {brand && <span className="brand">ShowSteward</span>}
      {icon && <Icon name={icon.name} size="xl" className={`tone-${icon.tone}`} />}
      <h2 ref={heading} tabIndex={-1}>
        {title}
      </h2>
      {children}
    </main>
  );
}

/** A list of things to check, each with its icon (`.checks`). */
export function Checks({ items }: { items: readonly { icon: IconName; text: ReactNode }[] }): ReactElement {
  return (
    <ul className="checks">
      {items.map((item, i) => (
        <li key={i}>
          <Icon name={item.icon} />
          <span>{item.text}</span>
        </li>
      ))}
    </ul>
  );
}

/** K-05: the PC can't be reached. Tries again by itself every few seconds. */
export function Disconnected({ form, onRetry, retrying }: { form: DeckForm; onRetry: () => void; retrying: boolean }): ReactElement {
  return (
    <MessageScreen screen="disconnected" icon={{ name: "wifi", tone: "warn" }} title="Can't reach ShowSteward">
      <p>This {form} lost its link to your PC. Your stream carries on as normal.</p>
      <Checks
        items={[
          { icon: "monitor", text: "Is your PC awake, and is ShowSteward open?" },
          { icon: "wifi", text: `Is this ${form} on the same Wi-Fi as the PC, and not on mobile data or a guest network?` },
          { icon: "qr", text: "If the PC's address has changed, scan the code again in Studio → Connections → Decks." },
        ]}
      />
      <button type="button" className="btn primary lg" onClick={onRetry} aria-busy={retrying || undefined}>
        Try again
      </button>
      <div className="small dim">Trying by itself every few seconds.</div>
    </MessageScreen>
  );
}

/** K-05: the key was revoked in Studio → Connections → Decks. */
export function Removed({ form, name, onHowPairing }: { form: DeckForm; name: string | null; onHowPairing: () => void }): ReactElement {
  return (
    <MessageScreen screen="removed" icon={{ name: "lock", tone: "dim" }} title="This device was removed">
      <p>{name ? `"${name}"` : "This device"} was taken off the list of decks in ShowSteward, so it can no longer control the stream.</p>
      <Checks
        items={[
          {
            icon: "qr",
            text: (
              <>
                To use it again, open <b>Studio → Connections → Decks</b> on your PC and scan the code with this {form}.
              </>
            ),
          },
          { icon: "info", text: "If you did not remove it, pairing again is all you need to do." },
        ]}
      />
      <button type="button" className="btn lg" onClick={onHowPairing}>
        How pairing works
      </button>
    </MessageScreen>
  );
}

/** While the deck first reaches the PC (before K-05 would show). */
export function Connecting(): ReactElement {
  return (
    <MessageScreen screen="connecting" brand title="Connecting to ShowSteward">
      <div className="progress dk-indeterminate" aria-hidden="true">
        <i />
      </div>
    </MessageScreen>
  );
}
