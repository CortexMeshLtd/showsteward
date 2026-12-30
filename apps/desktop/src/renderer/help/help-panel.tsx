/**
 * X-10, the troubleshooting guide (decision 61's words; built for the usability audit, UX-030): the
 * Help panel, a side sheet opened by the question mark in the Studio's title bar and the dashboard's
 * top bar, by F1 in either window, and by a "Troubleshooting" link (X-18). Its rows are the problems
 * streamers hit most (help-format.ts); each opens to its steps and "Run the check for me", which runs
 * the Diagnostics checks for it (diagnostics.getHealth, the Core's health checks) and says what each
 * found: working, needs a look or not set up. Where Diagnostics has a Fix for one, the result offers
 * it (useHealthFixRunner, the same action and messages); otherwise it opens Diagnostics.
 *
 * The steps are in the app, so the guide works without the internet, and without the background
 * service, which only the check needs.
 *
 * The sheet is the shared Drawer (lesson 33): focus goes to its title, Escape closes it and gives the
 * focus back. On the dashboard it starts under the top bar, so Panic stays in reach (decision 45);
 * under 900 px it takes the whole width (help.css).
 */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactElement } from "react";
import { createPortal } from "react-dom";
import { Button, Chip, Dialog, Drawer, Icon, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { errorText } from "../app-pages/app-pages-data.js";
import { healthFix } from "../app-pages/app-pages-format.js";
import { useHealthFixRunner } from "../app-pages/health-fix-runner.js";
import { checkChip } from "../app-pages/app-pages-format.js";
import { checkLines, HELP_LOOK, matchTopics, musicSourceLine, resultSummary, REWARDS_ROW, webDeckLine, type HelpLine, type HelpTopic } from "./help-format.js";

/** Asks the Help panel of this window to open (X-18's "Troubleshooting"). */
const OPEN_EVENT = "showsteward:open-help";
export const openHelp = (): void => void window.dispatchEvent(new Event(OPEN_EVENT));

/** Goes to a Studio page. From the dashboard the route opens in the Studio (app.tsx sends it there). */
const goTo = (route: string): void => {
  location.hash = route;
};

/**
 * Where the sheet starts, from the top of the window: under the dashboard's top bar, or under the
 * Studio's title bar (and the rehearsal stripes, when they are there).
 */
function sheetTop(place: "dashboard" | "studio"): number {
  const under = place === "dashboard" ? document.getElementById("topbar") : null;
  if (under) return Math.round(under.getBoundingClientRect().bottom);
  return Math.round(document.querySelector(".window-body")?.getBoundingClientRect().top ?? 0);
}

/** The question mark, F1, and the panel they open. */
export function HelpButton({ connection, place }: { connection: ConnectionState | null; place: "dashboard" | "studio" }): ReactElement {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const show = (): void => {
      setOpen(true);
      // Already open: F1 takes the focus back to it.
      document.getElementById("help-panel-title")?.focus();
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== "F1" || event.ctrlKey || event.altKey || event.metaKey) return;
      event.preventDefault();
      // A question on screen makes the rest of the window inert: it is answered first.
      if (document.querySelector("dialog[open]")) return;
      show();
    };
    document.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_EVENT, show);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_EVENT, show);
    };
  }, []);

  return (
    <>
      <button
        ref={button}
        type="button"
        id="help-button"
        className={open ? "btn ghost icon sm on" : "btn ghost icon sm"}
        aria-label="Help"
        aria-keyshortcuts="F1"
        aria-expanded={open}
        title="Help (F1)"
        onClick={() => setOpen((was) => !was)}
      >
        <Icon name="help" size="sm" />
      </button>
      {open && <HelpSheet connection={connection} place={place} onClose={() => setOpen(false)} fallbackFocus={() => button.current} />}
    </>
  );
}

function HelpSheet({
  connection,
  place,
  onClose,
  fallbackFocus,
}: {
  connection: ConnectionState | null;
  place: "dashboard" | "studio";
  onClose: () => void;
  fallbackFocus: () => HTMLElement | null;
}): ReactElement {
  const ids = useId();
  const toaster = useToaster();
  const [top, setTop] = useState(() => sheetTop(place));
  const [search, setSearch] = useState("");
  // The drawing opens on the first row.
  const [opened, setOpened] = useState<ReadonlySet<HelpTopic["id"]>>(() => new Set(["alerts"]));
  const [checking, setChecking] = useState<HelpTopic | null>(null);
  const stuck = useRef<HTMLButtonElement>(null);

  // The top bar can wrap to two lines, and the rehearsal stripes come and go.
  useLayoutEffect(() => {
    const measure = (): void => setTop(sheetTop(place));
    measure();
    const watch = new ResizeObserver(measure);
    for (const el of [document.getElementById("topbar"), document.querySelector(".window-body")]) if (el) watch.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      watch.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [place]);

  const { topics, rewards } = matchTopics(search);
  const searching = search.trim() !== "";
  const toggle = (id: HelpTopic["id"]): void =>
    setOpened((was) => {
      const next = new Set(was);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const follow = (route: string): void => {
    onClose();
    goTo(route);
  };

  return createPortal(
    <div className="help-layer" style={{ top }}>
      <Drawer id="help-panel" title="Help" onClose={onClose} fallbackFocus={fallbackFocus}>
        <div className="help-intro">
          <h4 id={`${ids}-q`}>What's not working?</h4>
          <p className="muted">Pick the closest match. Most fixes take under a minute, and ShowSteward can do many of them for you.</p>
        </div>
        <div className="search">
          <Icon name="search" size="sm" />
          <input
            className="input"
            type="search"
            placeholder="Describe the problem, e.g. no sound on stream"
            aria-label="Describe the problem"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              // Escape in a search with words in it clears them; the next one closes the panel.
              if (e.key !== "Escape" || search === "") return;
              e.preventDefault();
              e.stopPropagation();
              setSearch("");
            }}
          />
        </div>

        {topics.length === 0 && !rewards ? (
          <div className="row wrap help-none" role="status">
            <span className="muted grow">Nothing matches that. Try other words, or show every problem.</span>
            <Button label="Show every problem" variant="ghost" size="sm" onClick={() => setSearch("")} />
          </div>
        ) : (
          <ul className="panel list help-list" aria-labelledby={`${ids}-q`}>
            {topics.map((topic) => (
              <HelpRow
                key={topic.id}
                topic={topic}
                // A search opens what it found.
                open={searching ? topics[0] === topic || opened.has(topic.id) : opened.has(topic.id)}
                connected={connection === "connected"}
                onToggle={() => toggle(topic.id)}
                onCheck={() => setChecking(topic)}
                onLink={follow}
                onHelped={() => toaster.show({ kind: "done", title: "Thanks. Glad it's sorted" })}
                onNotHelped={() => {
                  stuck.current?.scrollIntoView({ block: "nearest" });
                  stuck.current?.focus();
                }}
              />
            ))}
            {rewards && (
              <li className="item help-q-plain">
                <Icon name="award" className="lead" />
                <span className="grow t">{REWARDS_ROW.title}</span>
                <button type="button" className="btn ghost sm" onClick={() => follow(REWARDS_ROW.route)}>
                  {REWARDS_ROW.link}
                </button>
              </li>
            )}
          </ul>
        )}

        <section className="card row help-stuck" aria-labelledby={`${ids}-stuck`}>
          <Icon name="package" size="lg" className="help-stuck-icon" />
          <div className="grow">
            <b id={`${ids}-stuck`}>Still stuck?</b>
            <div className="muted small">
              A support bundle gathers recent logs and settings into one file you can read before you send it. Passwords and sign-ins are never included.
            </div>
          </div>
          <button ref={stuck} type="button" className="btn" onClick={() => follow("#diagnostics")}>
            Create a support bundle
          </button>
        </section>
      </Drawer>
      {checking && <CheckDialog topic={checking} connection={connection} onClose={() => setChecking(null)} onLink={follow} />}
    </div>,
    document.body,
  );
}

function HelpRow({
  topic,
  open,
  connected,
  onToggle,
  onCheck,
  onLink,
  onHelped,
  onNotHelped,
}: {
  topic: HelpTopic;
  open: boolean;
  connected: boolean;
  onToggle: () => void;
  onCheck: () => void;
  onLink: (route: string) => void;
  onHelped: () => void;
  onNotHelped: () => void;
}): ReactElement {
  const ids = useId();
  return (
    <li className={open ? "help-faq open" : "help-faq"} data-topic={topic.id}>
      <button type="button" className="item hover help-q" aria-expanded={open} aria-controls={`${ids}-a`} onClick={onToggle}>
        <Icon name={topic.icon} className="lead" />
        <span className="grow t">{topic.title}</span>
        <Icon name={open ? "up" : "down"} size="sm" className="help-chev" />
      </button>
      <div className="help-a" id={`${ids}-a`} hidden={!open}>
        <ol className="help-steps">
          {topic.steps.map((step) => (
            <li key={step.lead}>
              <b>{step.lead}</b> {step.text}
            </li>
          ))}
        </ol>
        <div className="row wrap help-actions">
          <Button
            label="Run the check for me"
            icon="wand"
            variant="primary"
            disabled={!connected}
            title={connected ? undefined : "The checks run in ShowSteward's background service, which isn't running."}
            onClick={onCheck}
          />
          {topic.link && (
            <button type="button" className="btn ghost" onClick={() => onLink(topic.link!.route)}>
              {topic.link.label}
            </button>
          )}
          <span className="spacer" />
          <span className="small dim">Did this help?</span>
          <Button label="Yes" variant="ghost" size="sm" onClick={onHelped} />
          <Button label="No" variant="ghost" size="sm" onClick={onNotHelped} />
        </div>
        {!connected && <p className="small muted">The check needs ShowSteward's background service, which isn't running. The steps work without it.</p>}
      </div>
    </li>
  );
}

type Checked = { kind: "checking" } | { kind: "done"; lines: HelpLine[] } | { kind: "failed"; reason: string };

/** X-10's result: the topic's checks run now, a line each, what was found, and what to do about it. */
function CheckDialog({
  topic,
  connection,
  onClose,
  onLink,
}: {
  topic: HelpTopic;
  connection: ConnectionState | null;
  onClose: () => void;
  onLink: (route: string) => void;
}): ReactElement {
  const bridge = useBridge();
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const obs = useTopic("obs.state");
  const auth = useTopic("twitch.auth");
  const { fixing, run: fix, dialog: fixDialog } = useHealthFixRunner();
  const [checked, setChecked] = useState<Checked>({ kind: "checking" });
  // Only the newest run's answer is shown.
  const runs = useRef(0);

  const run = useCallback(async (): Promise<void> => {
    const at = ++runs.current;
    setChecked({ kind: "checking" });
    try {
      const [report, extra] = await Promise.all([
        bridge.request("diagnostics.getHealth", {}),
        topic.extra === "music-source"
          ? bridge.request("music.getRouting", {}).then(musicSourceLine)
          : topic.extra === "web-deck"
            ? bridge.request("remote.get", {}).then(webDeckLine)
            : Promise.resolve(null),
      ]);
      if (at !== runs.current) return;
      const lines = checkLines(topic, report);
      // The deck's switch comes before the service behind it; ShowSteward Music after OBS.
      setChecked({ kind: "done", lines: extra ? (topic.extra === "web-deck" ? [extra, ...lines] : [...lines, extra]) : lines });
    } catch (err) {
      if (at === runs.current) setChecked({ kind: "failed", reason: errorText(err) });
    }
  }, [bridge, topic]);

  useEffect(() => {
    void run();
    const counter = runs;
    // A run still on its way when the dialog closes is not wanted.
    return () => void counter.current++;
  }, [run]);

  const lines = checked.kind === "done" ? checked.lines : [];
  // Diagnostics' own Fix, where it has one. Adding the one shared overlay source is not what a layout needs (decision 61): Diagnostics says what is.
  const offline = connection !== "connected";
  const fixable = offline
    ? null
    : (lines.flatMap((line) => {
        const what = line.check && line.look === "look" ? healthFix(line.check, obs, auth) : null;
        return what && what.kind !== "add-overlay" ? [{ name: line.check!.name, what }] : [];
      })[0] ?? null);
  const needsLook = lines.some((l) => l.look === "look");

  return (
    <Dialog ref={dialog} className="dialog help-check" labelledBy={`${ids}-t`} describedBy={`${ids}-d`} onClose={onClose}>
      <h2 id={`${ids}-t`}>{topic.checking}</h2>
      {checked.kind === "checking" ? (
        <p className="muted" role="status">
          <span className="spinner sm" aria-hidden="true" /> Checking…
        </p>
      ) : checked.kind === "failed" ? (
        <p id={`${ids}-d`} role="status">
          ShowSteward could not run the checks. {checked.reason}
        </p>
      ) : (
        <>
          <ul className="help-lines" aria-label="What was checked">
            {lines.map((line) => {
              const look = HELP_LOOK[line.look];
              return (
                <li key={line.title} data-look={line.look}>
                  <Icon name={look.icon} size="sm" className={`help-line-icon ${line.look}`} />
                  <div className="grow">
                    <b>{line.title}</b>
                    {line.reason && <div className="small muted">{line.reason}</div>}
                  </div>
                  <Chip tone={look.tone}>{line.check?.state === "off" ? checkChip(line.check) : look.word}</Chip>
                </li>
              );
            })}
          </ul>
          <p id={`${ids}-d`} role="status">
            {resultSummary(lines)}
          </p>
        </>
      )}
      <div className="row end wrap">
        <button type="button" className="btn ghost" onClick={() => dialog.current?.close()}>
          Close
        </button>
        <Button label="Check again" icon="refresh" variant="ghost" busy={checked.kind === "checking"} disabled={offline} onClick={() => void run()} />
        {fixable ? (
          <Button
            label={fixable.what.says}
            asWritten
            variant="primary"
            busy={fixing === fixable.name}
            onClick={() => void fix(fixable.name, fixable.what).then(() => run())}
          />
        ) : (
          needsLook && (
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                dialog.current?.close();
                onLink("#diagnostics");
              }}
            >
              Open Diagnostics
            </button>
          )
        )}
      </div>
      {fixDialog}
    </Dialog>
  );
}
