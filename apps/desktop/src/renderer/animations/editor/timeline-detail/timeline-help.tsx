/**
 * "How the timeline works" (UX-023): the four explanations S-A06 showed as cards, folded. The ? in
 * the timeline bar opens them in a pop-over; in the bigger timeline one line says what they are
 * about, with Show to open them in place. They are open the first time the bigger timeline is shown
 * and folded after that (timeline-layout.ts).
 */
import { useEffect, useState, type ReactElement } from "react";
import { Icon, Popover } from "@showsteward/ui";
import { getLayout, setLayout } from "./timeline-layout.js";

const CARDS: readonly { title: string; text: ReactElement | string }[] = [
  {
    title: "Keyframes",
    text: "A diamond remembers a layer's position, size, rotation or opacity at one moment. ShowSteward fills in the movement between two diamonds.",
  },
  { title: "Scrubbing", text: "Drag the pink line to move through time. The stage shows that exact frame, and sounds play a short snippet as you pass them." },
  {
    title: "Snapping",
    text: (
      <>
        Things you drag click into place on markers, other keyframes and the start or end of a layer. Hold <span className="kbd">Alt</span> to move freely.
      </>
    ),
  },
  { title: "Markers", text: 'Name a moment, such as "hit", and line sounds and movement up with it. Double-click the ruler to add one.' },
];

/** `focusable` in the ? pop-over: it has no buttons, so the cards take the focus and Esc closes it. */
function Cards({ focusable = false }: { focusable?: boolean }): ReactElement {
  return (
    <div className="tld-cards" tabIndex={focusable ? 0 : undefined}>
      {CARDS.map((c) => (
        <div key={c.title} className="tld-card">
          <b>{c.title}</b>
          <p className="small muted">{c.text}</p>
        </div>
      ))}
    </div>
  );
}

/** The ? in the timeline bar. */
export function TimelineHelpButton(): ReactElement {
  return (
    <Popover
      id="tld-help"
      trigger={<Icon name="help" size="sm" />}
      triggerClass="btn ghost icon sm"
      triggerLabel="How the timeline works"
      label="How the timeline works"
      className="tld-help-pop"
    >
      {() => <Cards focusable />}
    </Popover>
  );
}

/** The bigger timeline's line: what the explanations are about, and Show or Hide. */
export function TimelineHelpLine(): ReactElement {
  const [open, setOpen] = useState(() => !getLayout().helpSeen);
  useEffect(() => setLayout({ helpSeen: true }), []);
  return (
    <div className="tld-help">
      <div className="row tld-help-line">
        <Icon name="help" size="sm" />
        <span className="small muted grow">How the timeline works: keyframes, scrubbing, snapping and markers.</span>
        <button type="button" className="btn ghost sm" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Hide" : "Show"}
        </button>
      </div>
      {open && <Cards />}
    </div>
  );
}

/** The keys along the bottom of the bigger timeline (S-A06). */
export function TimelineKeys(): ReactElement {
  return (
    <div className="transport small muted tld-keys">
      <span>
        <span className="kbd">Space</span> play or stop
      </span>
      <span>
        <span className="kbd">←</span> <span className="kbd">→</span> one frame
      </span>
      <span>
        <span className="kbd">K</span> add a keyframe
      </span>
      <span>
        <span className="kbd">Ctrl</span> + scroll to zoom
      </span>
      <span>
        <span className="kbd">Ctrl Z</span> undo
      </span>
      <span className="spacer" />
      <span>Times are kept in thousandths of a second, so nothing shifts if you change between 30 and 60.</span>
    </div>
  );
}
