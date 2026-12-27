/**
 * S-A11 "Use this animation for…" (docs/v2/mockups/animation.html #S-A11), at #animations/<id>/use:
 * every alert (with its variations folded under it), chat command and channel point reward (also
 * the ones made on Twitch or by another app, `rules.channelRewards`, marked with what ShowSteward
 * cannot do with them), what
 * each plays now, and a box to tick for each that should play this animation. Ticking replaces what
 * it plays now; unticking one that plays it now takes it off (an alert goes back to the animation
 * ShowSteward gave it). The footer says what would change; "Test first" plays it on the overlay as
 * the first ticked thing would (`rules.testAnimation`); "Save changes" writes each change through
 * the Core: alerts with `alerts.useAnimation`, commands with `commands.save`, rewards and other
 * rules with `rules.useAnimation` (a reward on Twitch with no rule yet gets one). A test of an
 * animation that stays until hidden holds, and "Hide it" shows beside "Test first" until it is hidden.
 *
 * Opened from the library's "Use" (S-A01), the preview drawer's "Use for…" and the editor's "Used
 * by" chip (S-A05). Cancel and Save go back to where it was opened from.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactElement } from "react";
import type { Alert, AnimationEntry, AnimationUsage, ChannelRewards, ChatCommandMessage } from "@showsteward/protocol";
import { Banner, Chip, Icon, useToaster, type IconName } from "@showsteward/ui";
import type { ConnectionState } from "../../../../bridge/api.js";
import { useBridge } from "../../../bridge.js";
import type { AnimationsData } from "../../animations-view.js";
import { seconds } from "../../animations-format.js";
import { HideHeldButton, markHeldTest } from "../../held-test.js";
import { fetchDocument, LibraryThumb, useDocument } from "../../library-stage.js";
import {
  blankNote,
  changesSummary,
  isChange,
  notShownBanner,
  rowChip,
  rowLine,
  savedText,
  rowsFor,
  assignRoute,
  type UseRow,
  type UseSection,
} from "./triggers-format.js";

/** Where Cancel and Save go: the screen that opened S-A11, or the library. */
let returnTo: string | null = null;

/** Opens S-A11 for an animation, remembering where to come back to. */
export function openUse(id: string, from: string = location.hash): void {
  returnTo = from && !from.endsWith("/use") ? from : null;
  location.hash = assignRoute(id);
}

/** Where S-A11 goes back to now, or null once it has gone back. */
export const s11ReturnRoute = (): string | null => returnTo;

type Load =
  | { kind: "loading" }
  | { kind: "error"; reason: string }
  | { kind: "ready"; usage: AnimationUsage; alerts: Alert[]; commands: ChatCommandMessage[]; rewards: ChannelRewards };

/** What S-A11 needs from the Core, loaded again when rules change anywhere. */
function useUseData(id: string, connection: ConnectionState | null): { load: Load; reload: () => Promise<void> } {
  const bridge = useBridge();
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const reload = useCallback(async () => {
    try {
      // Rewards on Twitch: a problem asking Twitch is a note in the rewards panel, not a failed screen.
      const twitch = bridge
        .request("rules.channelRewards", {})
        .catch((err: unknown): ChannelRewards => ({ rewards: [], unavailable: err instanceof Error ? err.message : String(err) }));
      const [usage, list, commands, rewards] = await Promise.all([
        bridge.request("rules.animationUsage", { animation: id }),
        bridge.request("alerts.list", {}),
        bridge.request("commands.list", {}),
        twitch,
      ]);
      const alerts = await Promise.all(list.alerts.map((a) => bridge.request("alerts.get", { id: a.id })));
      setLoad({ kind: "ready", usage, alerts, commands: commands.commands, rewards });
    } catch (err) {
      setLoad((was) => (was.kind === "ready" ? was : { kind: "error", reason: err instanceof Error ? err.message : String(err) }));
    }
  }, [bridge, id]);
  useEffect(() => {
    if (connection === "connected") void reload();
  }, [connection, reload]);
  useEffect(
    () =>
      bridge.subscribe("settings.changed", ({ area }) => {
        if (area === "rules" || area === "commands") void reload();
      }),
    [bridge, reload],
  );
  return { load, reload };
}

const SECTIONS: readonly { section: UseSection; title: string; icon: IconName }[] = [
  { section: "alerts", title: "Alerts", icon: "bell" },
  { section: "commands", title: "Commands", icon: "command" },
  { section: "rewards", title: "Channel point rewards", icon: "award" },
  { section: "other", title: "Your other rules", icon: "zap" },
];

export interface UseScreenProps {
  id: string;
  library: AnimationsData;
  connection: ConnectionState | null;
}

export function UseScreen({ id, library, connection }: UseScreenProps): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const list = library.state.kind === "ready" ? library.state.list : null;
  const entry = list?.animations.find((e) => e.id === id);
  const { load, reload } = useUseData(id, connection);
  const [choices, setChoices] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState<"saving" | "testing" | "copying" | null>(null);
  const [shows, setShows] = useState<ReadonlyMap<string, readonly string[]>>(new Map());
  const head = useRef<HTMLHeadingElement>(null);
  const back = (): void => {
    location.hash = returnTo ?? "#animations";
    returnTo = null;
  };

  const names = useMemo(() => new Map((list?.animations ?? []).map((a) => [a.id, a.name])), [list]);
  const nameOf = useCallback((animation: string) => names.get(animation) ?? animation, [names]);
  const rows = useMemo(() => (load.kind === "ready" ? rowsFor(id, load) : []), [id, load]);
  const ticked = useCallback((row: UseRow) => (row.locked ? row.usesThis : (choices.get(row.key) ?? row.usesThis)), [choices]);
  const name = entry?.name ?? id;

  useEffect(() => head.current?.focus({ preventScroll: true }), []);

  // A variation that plays this animation shows unfolded.
  useEffect(() => {
    const parents = rows.filter((r) => r.parent && r.usesThis).map((r) => r.parent as string);
    if (parents.length > 0) setOpen((was) => new Set([...was, ...parents]));
  }, [rows]);

  // "Now uses: Gold rain, which shows the amount and message": what the current animation shows, for ticked rows it would hide.
  const warned = rows.filter((r) => ticked(r) && !r.usesThis && r.fit && r.fit.notShown.length > 0);
  const wanted = [...new Set(warned.flatMap((r) => r.now))].filter((a) => !shows.has(a)).join("|");
  useEffect(() => {
    if (!wanted) return;
    let current = true;
    for (const other of wanted.split("|")) {
      void bridge.request("rules.animationUsage", { animation: other }).then(
        (usage) => {
          if (!current) return;
          const byRule = new Map(usage.fits.map((f) => [f.id, f.fit?.notShown ?? []]));
          setShows((was) =>
            new Map(was).set(
              other,
              rows.filter((r) => r.now.includes(other)).flatMap((r) => (r.fit?.notShown ?? []).filter((v) => !(byRule.get(r.target.id) ?? [v]).includes(v))),
            ),
          );
        },
        () => undefined,
      );
    }
    return () => {
      current = false;
    };
  }, [bridge, wanted, rows]);

  const summary = changesSummary(rows, ticked, nameOf);
  const banner = notShownBanner(name, entry ? !entry.builtIn : false, rows, ticked, nameOf);

  const save = async (): Promise<void> => {
    if (busy) return;
    const changes = rows.filter((r) => isChange(r, ticked(r)));
    if (changes.length === 0) {
      back();
      return;
    }
    setBusy("saving");
    const failed: string[] = [];
    for (const row of changes) {
      const animation = ticked(row) ? id : null;
      const t = row.target;
      try {
        if (t.kind === "alert") await bridge.request("alerts.useAnimation", { id: t.id, animation, ...(t.variation ? { variation: t.variation } : {}) });
        else if (t.kind === "command") await bridge.request("commands.save", { command: { id: t.id, name: t.name, animation } });
        else if (t.kind === "twitch-reward") await bridge.request("rules.useAnimation", { reward: { id: t.id, title: t.title }, animation });
        else await bridge.request("rules.useAnimation", { id: t.id, animation });
      } catch (err) {
        failed.push(`${row.title}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    void library.load();
    setBusy(null);
    if (failed.length > 0) {
      await reload();
      setChoices(new Map());
      toaster.show({
        kind: "problem",
        title: failed.length === changes.length ? "Nothing was changed" : "Some changes were not saved",
        text: failed.join(" "),
      });
      return;
    }
    toaster.show({ kind: "done", title: savedText(name, rows, ticked) });
    back();
  };

  const test = async (): Promise<void> => {
    if (busy) return;
    const first = rows.find((r) => isChange(r, ticked(r)) && ticked(r)) ?? rows.find((r) => ticked(r));
    setBusy("testing");
    try {
      const variation = first?.target.kind === "alert" ? first.target.variation : undefined;
      const rule = first && first.target.kind !== "twitch-reward" ? first.target.id : undefined;
      const result = await bridge.request("rules.testAnimation", { animation: id, ...(rule ? { id: rule } : {}), ...(variation ? { variation } : {}) });
      if (result.holds) markHeldTest(id);
      toaster.show({ kind: "info", title: result.message });
    } catch (err) {
      toaster.show({ kind: "problem", title: "The test was not sent", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(null);
    }
  };

  /** "Add the amount": opens the text screen (S-A10) of this animation, or of a copy of a built-in. */
  const addText = async (): Promise<void> => {
    if (!entry || busy) return;
    if (!entry.builtIn) {
      location.hash = `#animations/${encodeURIComponent(entry.id)}/text`;
      return;
    }
    setBusy("copying");
    try {
      const source = await fetchDocument(bridge, entry);
      if (!source) throw new Error("This animation cannot be copied in this copy of ShowSteward.");
      const copy = await bridge.request("animations.duplicate", { id: entry.id, source });
      await library.load();
      toaster.show({ kind: "done", title: `Copied to Mine as "${copy.name}"` });
      location.hash = `#animations/${encodeURIComponent(copy.id)}/text`;
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not copied", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(null);
    }
  };

  let body: ReactElement;
  if (list && !entry) {
    body = (
      <Banner
        tone="bad"
        icon="alert"
        title="This animation is not in your library"
        text="It may have been removed. Go back to the library to choose another."
      />
    );
  } else if (load.kind === "error") {
    body = (
      <Banner
        tone="bad"
        icon="alert"
        title="What plays this animation could not be loaded"
        text={`${load.reason} ShowSteward will try again when it is connected.`}
        asWritten
      />
    );
  } else if (load.kind === "loading" || !list) {
    body = <p className="muted">{connection === "connected" ? "Loading what plays it…" : "Waiting for ShowSteward…"}</p>;
  } else {
    const unavailable = load.rewards.unavailable;
    const panel = (section: UseSection): ReactElement | null => {
      const info = SECTIONS.find((s) => s.section === section);
      const inSection = rows.filter((r) => r.section === section);
      if (!info || (section === "other" && inSection.length === 0)) return null;
      return (
        <section className="panel use-panel" aria-labelledby={`use-${section}`}>
          <div className="panel-head">
            <Icon name={info.icon} size="sm" />
            <h3 aria-level={2} id={`use-${section}`}>
              {info.title}
            </h3>
          </div>
          {inSection.length === 0 ? (
            <EmptySection section={section} note={section === "rewards" ? unavailable : null} />
          ) : (
            <div className="list">
              {inSection
                .filter((r) => !r.parent || open.has(r.parent))
                .map((row) => {
                  const children = rows.filter((r) => r.parent === row.key);
                  return (
                    <UseItem
                      key={row.key}
                      row={row}
                      ticked={ticked(row)}
                      nameOf={nameOf}
                      shows={row.now[0] ? (shows.get(row.now[0]) ?? []) : []}
                      onTick={(on) => setChoices((was) => new Map(was).set(row.key, on))}
                      variations={children.length}
                      unfolded={open.has(row.key)}
                      onFold={() =>
                        setOpen((was) => {
                          const next = new Set(was);
                          if (next.has(row.key)) next.delete(row.key);
                          else next.add(row.key);
                          return next;
                        })
                      }
                    />
                  );
                })}
              {section === "rewards" && unavailable && <RewardsNote text={unavailable} />}
            </div>
          )}
        </section>
      );
    };
    body = (
      <div className="col use-cols">
        {panel("alerts")}
        {banner && (
          <div role="status">
            <Banner
              tone="warn"
              icon="alert"
              title={banner.title}
              text={banner.text}
              asWritten
              actions={
                <button type="button" className="btn sm" aria-busy={busy === "copying" ? "true" : undefined} onClick={() => void addText()}>
                  {banner.action}
                </button>
              }
            />
          </div>
        )}
        <div className="grid g2 use-grid">
          {panel("commands")}
          {panel("rewards")}
        </div>
        {panel("other")}
      </div>
    );
  }

  const ready = load.kind === "ready" && !!entry;
  return (
    <div className="as use-screen">
      <header className="as-bar">
        <div className="crumbs truncate">
          Studio / Look / <a href="#animations">Animations</a> / <b>Use "{name}"</b>
        </div>
      </header>
      <div className="as-body">
        <main className="content use-content" id="content" tabIndex={-1}>
          <div className="content-head">
            <UseThumb entry={entry} />
            <div className="grow">
              <h1 ref={head} tabIndex={-1}>
                Use this animation for…
              </h1>
              <p>Tick anything that should play "{name}". Each alert, command or reward plays one animation, so ticking one replaces what it uses now.</p>
            </div>
          </div>
          {body}
        </main>
      </div>
      <div className="wizard-foot use-foot">
        <span className="muted use-summary" role="status">
          <b>{summary.lead}</b> {summary.text}
        </span>
        <span className="spacer" />
        <button type="button" className="btn ghost" onClick={back}>
          Cancel
        </button>
        <HideHeldButton animation={id} />
        <button type="button" className="btn" disabled={!ready} aria-busy={busy === "testing" ? "true" : undefined} onClick={() => void test()}>
          Test first
        </button>
        <button type="button" className="btn primary" disabled={!ready} aria-busy={busy === "saving" ? "true" : undefined} onClick={() => void save()}>
          Save changes
        </button>
      </div>
    </div>
  );
}

function UseThumb({ entry }: { entry: AnimationEntry | undefined }): ReactElement {
  const doc = useDocument(entry ?? null);
  const [active, setActive] = useState(false);
  if (!entry) return <div className="thumb use-thumb" aria-hidden="true" />;
  const look = entry.set === "marquee" || entry.basedOn?.startsWith("marquee-") ? "th-mq use-thumb" : "use-thumb";
  return (
    <div onPointerEnter={() => setActive(true)} onPointerLeave={() => setActive(false)} className="use-thumb-wrap">
      <LibraryThumb doc={doc} active={active} look={look} length={seconds(entry.durationMs)} label={`${entry.name}, ${seconds(entry.durationMs)}`} />
    </div>
  );
}

/** Why the rewards on Twitch are not listed (not signed in, not an Affiliate, Twitch unreachable). */
function RewardsNote({ text }: { text: string }): ReactElement {
  return (
    <div className="item use-note">
      <Icon name="info" size="sm" />
      <div className="grow">
        <div className="s">{text}</div>
      </div>
    </div>
  );
}

function EmptySection({ section, note }: { section: UseSection; note?: string | null }): ReactElement {
  if (section === "rewards") {
    return (
      <div className="list">
        <div className="item">
          <div className="grow">
            <div className="t">No channel point rewards yet</div>
            <div className="s">
              A reward plays something when you make a rule for it in <a href="#automation">Automation</a>.
            </div>
          </div>
        </div>
        {note && <RewardsNote text={note} />}
      </div>
    );
  }
  return (
    <div className="list">
      <div className="item">
        <div className="grow">
          <div className="t">{section === "commands" ? "No commands yet" : "None yet"}</div>
          {section === "commands" && (
            <div className="s">
              Add one in <a href="#commands">Commands</a>.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

interface UseItemProps {
  row: UseRow;
  ticked: boolean;
  nameOf: (id: string) => string;
  shows: readonly string[];
  onTick: (on: boolean) => void;
  variations: number;
  unfolded: boolean;
  onFold: () => void;
}

function UseItem({ row, ticked, nameOf, shows, onTick, variations, unfolded, onFold }: UseItemProps): ReactElement {
  const ids = useId();
  const chip = rowChip(row, ticked, nameOf);
  const blank = blankNote(row, ticked);
  const line = rowLine(row, ticked, nameOf, shows);
  const describedBy = [`${ids}-s`, row.outside ? `${ids}-o` : "", chip ? `${ids}-c` : "", row.keep && ticked ? `${ids}-k` : ""].filter(Boolean).join(" ");
  const className = ["item", "use-item", row.parent ? "sub" : "", row.locked ? "is-locked" : ""].filter(Boolean).join(" ");
  return (
    <div className={className} data-key={row.key}>
      {row.locked ? (
        <Icon name="lock" size="sm" />
      ) : (
        <input
          id={`${ids}-box`}
          type="checkbox"
          className="box"
          checked={ticked}
          disabled={!!row.keep && ticked}
          aria-describedby={describedBy}
          onChange={(e) => onTick(e.target.checked)}
        />
      )}
      <div className="grow">
        {row.locked ? (
          <div className="t">{row.title}</div>
        ) : (
          <label className="t" htmlFor={`${ids}-box`}>
            {row.title}
          </label>
        )}
        <div className="s" id={`${ids}-s`}>
          {line}
          {blank && <span className="use-blank"> · {blank}</span>}
        </div>
        {row.outside && (
          <div className="s dim use-outside" id={`${ids}-o`}>
            {row.outside}
          </div>
        )}
        {row.keep && ticked && (
          <div className="s dim" id={`${ids}-k`}>
            {row.keep}
          </div>
        )}
      </div>
      {variations > 0 && (
        <button type="button" className="btn ghost sm use-fold" aria-expanded={unfolded} onClick={onFold}>
          <Icon name={unfolded ? "up" : "down"} size="sm" /> {variations} {variations === 1 ? "variation" : "variations"}
        </button>
      )}
      {chip && (
        <span id={`${ids}-c`}>
          <Chip tone={chip.tone} {...(chip.icon ? { icon: chip.icon } : {})}>
            <>{chip.text}</>
          </Chip>
        </span>
      )}
      {row.locked && (
        <a className="btn sm ghost" href={row.locked.href}>
          {row.locked.label}
        </a>
      )}
    </div>
  );
}
