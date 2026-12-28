/**
 * Alert variations: mock-up S-11 (docs/v2/mockups/studio.html, section "S-11 alert variations").
 * Crumbs, heading and the alert menu; the "first one that fits" note; the ordered lines (drag the
 * grip, or use the arrow keys on it, to move one), each with its amounts, animation, Change, Test
 * and Remove; the locked "Anything else" line; Add a variation and "Try an amount".
 * Each line says how it looks (S-O77, alert-looks/variation-look.tsx, decision 76). The whole list
 * saves by itself (`alerts.saveVariations`); the Core checks it and answers "Try an amount".
 *
 * Decision 62 (UX-066, mock-up docs/v2/audit/mockups/alerts-variations.html): the tabs are one menu,
 * "Alert: Cheer (10)", of every alert that can have amount variations with how many each has, the
 * same whichever alert you came from. Amounts show separators ("100,000") when not being typed in,
 * and the editor footer gives the save status and Done.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState, type DragEvent, type KeyboardEvent, type ReactElement, type ReactNode } from "react";
import type { Alert, AmountBasis, LookSummary } from "@showsteward/protocol";
import { Banner, Button, EditorFooter, Icon, MenuButton, PageHeader, useToaster } from "@showsteward/ui";
import { useBridge, useTopic } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { VariationLook } from "../alert-looks/variation-look.js";
import { AlertArt } from "./alert-art.js";
import { AnimationPicker } from "./alert-picker.js";
import { useLeaveGuard } from "../shell/leave-guard.js";
import { studioCrumbs } from "../studio/studio-routes.js";
import { useFormSaver } from "../shell/form-saver.js";
import { ChangedElsewhere, clashReason } from "../shell/newer-version.js";
import { openInStudio } from "./edit-in-studio.js";
import {
  amountShown,
  amountText,
  catchesEverything,
  moved,
  newVariation,
  overlapNote,
  readAmount,
  readDrafts,
  readSample,
  lineSample,
  missingAnimation,
  sampleAmount,
  secondsWords,
  tryChipText,
  unitWords,
  type VariationDraft,
} from "./alerts-format.js";
import { alertLabel, animationById } from "./alerts-list.js";
import type { AlertsData, AlertsMemory, AlertsReady } from "./alerts-view.js";

const AUTOSAVE_MS = 600;

const navigate = (hash: string): void => {
  location.hash = hash;
};

let nextKey = 1;
const draftsOf = (alert: Alert): VariationDraft[] =>
  alert.variations.map((v) => ({
    key: nextKey++,
    min: amountText(v.min),
    max: v.max === null ? null : amountText(v.max),
    animation: v.animation,
    number: v.number,
  }));

const NO_LOOKS: readonly LookSummary[] = [];

/** UX-066's menu order (mock-up alerts-variations): Cheer and Gift subs first, then the others with amounts. */
const MENU_ORDER: readonly string[] = ["cheer", "gift", "resub", "subscription", "donation", "membership", "shop-order", "chat-gift", "commission"];
const countWords = (n: number): string => (n > 0 ? String(n) : "None");
const menuRank = (type: string): number => {
  const at = MENU_ORDER.indexOf(type);
  return at === -1 ? MENU_ORDER.length : at;
};

/** The lines are the same in both, so neither changes the other. */
const sameLines = (a: Alert, b: Alert): boolean => a.editable === b.editable && JSON.stringify(a.variations) === JSON.stringify(b.variations);

export function AlertVariations({ id, alerts, memory }: { id: string; alerts: AlertsData; memory: AlertsMemory }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [alert, setAlert] = useState<Alert | null>(null);
  const [data, setData] = useState<AlertsReady | null>(alerts.data());
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    void (async () => {
      try {
        const [got] = await Promise.all([bridge.request("alerts.get", { id }), alerts.data() ? null : alerts.load()]);
        if (!current) return;
        setData(alerts.data());
        setAlert(got);
      } catch (err) {
        if (!current) return;
        const code = typeof err === "object" && err !== null && "code" in err ? String(err.code) : "";
        if (code === "bad_request" || code === "not_found") {
          toaster.show({ kind: "problem", title: "That alert no longer exists" });
          navigate("#alerts");
          return;
        }
        setFailed(failureText(err, "change"));
      }
    })();
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reads the alert once for each one opened: again would throw away what is being edited
  }, [id]);

  if (failed || !alert || !data) {
    return (
      <section className="alerts-page" aria-label="Variations">
        {failed ? (
          <>
            <PageHeader title="Variations" crumbs={studioCrumbs("alerts", { label: "Variations" })} />
            <Banner
              tone="warn"
              title="This alert's variations could not be loaded"
              text={failed}
              asWritten
              actions={
                <a className="btn sm" href="#alerts">
                  Back to Alerts
                </a>
              }
            />
          </>
        ) : (
          <div className="empty">
            <span className="spinner" aria-hidden="true" />
            <p>Loading the variations…</p>
          </div>
        )}
      </section>
    );
  }
  return <VariationsForm initial={alert} data={data} memory={memory} reload={alerts.load} />;
}

function VariationsForm({
  initial,
  data,
  memory,
  reload,
}: {
  initial: Alert;
  data: AlertsReady;
  memory: AlertsMemory;
  reload: () => Promise<void>;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const looks = useTopic("alertLooks.state");
  const allLooks = useTopic("widgetLooks.state")?.looks ?? NO_LOOKS;
  const uid = useId();
  const titleId = `alerts-var-title-${uid}`;
  const { catalogue } = data;
  const id = initial.id;
  const info = catalogue.types.find((t) => t.key === initial.type);
  const label = alertLabel(initial, info);
  const basis = info?.variationBy ?? null;

  const [drafts, setDraftsState] = useState<VariationDraft[]>(() => draftsOf(initial));
  const [doneBusy, setDoneBusy] = useState(false);
  const [picking, setPicking] = useState<number | null>(null);
  /** The amount box being typed in, which shows its amount as typed; the others show separators (UX-066). */
  const [typing, setTyping] = useState<string | null>(null);
  const [tryText, setTryTextState] = useState(
    () => memory.tryAmounts.get(id) ?? (basis && basis !== "per-reward" ? String(sampleAmount(basis, info?.sample ?? {})) : ""),
  );
  const tryRef = useRef(tryText);
  tryRef.current = tryText;
  const [tryAnswer, setTryAnswer] = useState<string | null>(null);
  const [focusAfter, setFocusAfter] = useState<{ key: number; part: "grip" | "min" } | "add" | null>(null);

  const draftsRef = useRef(drafts);
  draftsRef.current = drafts;
  /** The alert is the one it was opened as, or saved as last: what a save is made from. */
  const { saver } = useFormSaver<Alert>(bridge, {
    delayMs: AUTOSAVE_MS,
    opened: initial,
    clash: clashReason("alert"),
    stamp: (a) => a.updated,
    same: sameLines,
    readOnly: (a) => a?.editable === false,
    read: () => bridge.request("alerts.get", { id }),
    send: (from) => {
      const read = readDrafts(draftsRef.current);
      if (!read.ok) return { why: read.error };
      return bridge.request("alerts.saveVariations", { id, variations: read.variations, ...(from?.updated === undefined ? {} : { readAt: from.updated }) });
    },
    saved: (saved, { newest }) => {
      // The Core's normal form (an empty highest box becomes "or more"), where nothing changed since.
      if (newest && !saver.left) {
        const shown = draftsRef.current;
        setDrafts(
          saved.variations.map((v, i) => ({
            key: shown[i]?.key ?? nextKey++,
            min: shown[i] && readAmount(shown[i].min) === v.min ? shown[i].min : amountText(v.min),
            max: v.max === null ? null : shown[i]?.max && readAmount(shown[i].max) === v.max ? shown[i].max : amountText(v.max),
            animation: v.animation,
            number: v.number,
          })),
        );
      }
      void reload();
      if (!saver.left) void askTry(tryRef.current);
    },
    show: (version) => {
      setDrafts(draftsOf(version));
      void askTry(tryRef.current);
    },
  });
  const alert = saver.version ?? initial;
  const { state: saveState, problem, clash } = saver;
  const titleEl = useRef<HTMLHeadingElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const listEl = useRef<HTMLUListElement>(null);
  const dragFrom = useRef<number | null>(null);

  useLayoutEffect(() => {
    titleEl.current?.focus({ preventScroll: true });
  }, []);
  useLayoutEffect(() => {
    if (focusAfter === null) return;
    if (focusAfter === "add") addButton.current?.focus();
    else listEl.current?.querySelector<HTMLElement>(`[data-key="${focusAfter.key}"] [data-part="${focusAfter.part}"]`)?.focus();
  }, [focusAfter]);

  const setDrafts = (next: VariationDraft[]): void => {
    draftsRef.current = next;
    setDraftsState(next);
  };

  // ---------- "Try an amount" ----------
  async function askTry(text: string): Promise<void> {
    const amount = readAmount(text);
    if (amount === null || amount < 0) {
      setTryAnswer(null);
      return;
    }
    try {
      const answer = await bridge.request("alerts.tryAmount", { id, amount });
      if (!saver.left) setTryAnswer(tryChipText(answer.message));
    } catch {
      if (!saver.left) setTryAnswer(null);
    }
  }
  const tryTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    void askTry(tryText);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the first answer; typing asks for the next ones
  }, []);

  // ---------- saving ----------
  function changed(next: VariationDraft[], now = false): void {
    setDrafts(next);
    saver.changed(now);
  }

  // Leaving saves what is waiting, and asks only when that can't be done.
  useLeaveGuard({
    name: () => `the ${label} variations`,
    dirty: saver.dirty,
    quiet: true,
    save: async () => (await saver.save(false)) || saver.why,
  });

  useEffect(() => () => clearTimeout(tryTimer.current), []);

  const crumbs = studioCrumbs("alerts", { label, href: `#alerts/${encodeURIComponent(id)}`, asWritten: true }, { label: "Variations" });

  /** Done: what waits is saved, then back to the alert. Not saved: the note in red says why, and it stays. */
  async function finish(): Promise<void> {
    setDoneBusy(true);
    const ok = await saver.save(true);
    setDoneBusy(false);
    if (ok) navigate(`#alerts/${encodeURIComponent(id)}`);
  }

  if (!basis || basis === "per-reward" || !info) {
    return (
      <section className="alerts-page" aria-labelledby={titleId}>
        <PageHeader title="Variations" headingId={titleId} headingRef={titleEl} crumbs={crumbs} />
        <Banner
          tone="info"
          title={`${label} alerts have no variations`}
          text={
            basis === "per-reward"
              ? "Each reward can have its own animation, set on the Channel rewards screen."
              : `${label} alerts have no amount to choose by.`
          }
          asWritten
          actions={
            <>
              {basis === "per-reward" && (
                <Button label="Open Channel rewards" size="sm" onClick={() => void openInStudio(bridge, "#rewards").catch(() => undefined)} />
              )}
              <a className="btn sm" href={`#alerts/${encodeURIComponent(id)}`}>{`Back to the ${label} alert`}</a>
            </>
          }
        />
      </section>
    );
  }
  const amountBasis: AmountBasis = basis;

  // ---------- the alerts this screen switches between (UX-066: one menu, the same from every alert) ----------
  const menuRows = data.list.alerts
    .filter((row) => {
      const by = catalogue.types.find((t) => t.key === row.type)?.variationBy ?? null;
      return row.id === id || (by !== null && by !== "per-reward");
    })
    .sort((a, b) => menuRank(a.type) - menuRank(b.type));
  const rowLabel = (row: (typeof menuRows)[number]): string =>
    alertLabel(
      row,
      catalogue.types.find((t) => t.key === row.type),
    );
  const here = menuRows.find((row) => row.id === id);

  const mainOption = animationById(data, alert.animation);
  const parsed = readDrafts(drafts);
  const tryAmount = readAmount(tryText);
  const overlap =
    parsed.ok && tryAmount !== null
      ? overlapNote(
          alert.type,
          amountBasis,
          parsed.variations,
          tryAmount,
          alert.currency,
          readSample(memory.samples.get(id) ?? {}).user ?? String(info.sample.user ?? ""),
        )
      : null;

  const update = (index: number, change: Partial<VariationDraft>, now = false): void =>
    changed(
      drafts.map((d, i) => (i === index ? { ...d, ...change } : d)),
      now,
    );
  const move = (from: number, to: number): void => {
    const key = drafts[from]?.key;
    if (key === undefined || to < 0 || to >= drafts.length) return;
    changed(moved(drafts, from, to), true);
    setFocusAfter({ key, part: "grip" });
  };
  const remove = (index: number): void => {
    const rest = drafts.filter((_, i) => i !== index);
    changed(rest, true);
    const next = rest[Math.min(index, rest.length - 1)];
    setFocusAfter(next ? { key: next.key, part: "grip" } : "add");
  };
  const add = (): void => {
    const read = readDrafts(drafts);
    const v = newVariation(read.ok ? read.variations : [], alert.animation);
    const draft: VariationDraft = { key: nextKey++, min: amountText(v.min), max: v.max === null ? null : amountText(v.max), animation: v.animation };
    changed([...drafts, draft], true);
    setFocusAfter({ key: draft.key, part: "min" });
  };
  async function test(index: number): Promise<void> {
    const d = drafts[index];
    const min = d ? readAmount(d.min) : null;
    if (!d || min === null) return;
    if (!(await saver.save(true))) return;
    const sample = { ...readSample(memory.samples.get(id) ?? {}), ...lineSample(amountBasis, { min, max: d.max === null ? null : readAmount(d.max) }) };
    try {
      const result = await bridge.request("alerts.test", { id, sample });
      if (result.played.length) toaster.show({ kind: "done", title: `Test ${label.toLowerCase()} played`, text: result.message });
      else toaster.show({ kind: "warning", title: `The ${label} alert was not tested`, text: result.message });
    } catch (err) {
      toaster.show({ kind: "problem", title: `Could not test the ${label} alert`, text: failureText(err, "change") });
    }
  }

  const gripKeys = (index: number) => (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      move(index, index + (event.key === "ArrowUp" ? -1 : 1));
    }
  };
  const dropOn = (index: number) => ({
    onDragOver: (event: DragEvent<HTMLLIElement>) => {
      if (dragFrom.current !== null) event.preventDefault();
    },
    onDrop: (event: DragEvent<HTMLLIElement>) => {
      event.preventDefault();
      const from = dragFrom.current;
      dragFrom.current = null;
      if (from !== null && from !== index) move(from, index);
    },
  });

  const lines: ReactNode = drafts.map((d, i) => {
    const n = i + 1;
    const option = animationById(data, d.animation);
    const min = readAmount(d.min) ?? 0;
    const orMore = d.max === null;
    return (
      <li key={d.key} className="item alerts-var" data-key={d.key} {...dropOn(i)}>
        <button
          className="alerts-grip hit"
          type="button"
          data-part="grip"
          draggable
          aria-label={`Move line ${n}`}
          title="Drag to move, or use the up and down arrow keys"
          onKeyDown={gripKeys(i)}
          onDragStart={(event) => {
            dragFrom.current = i;
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("text/plain", String(n));
          }}
          onDragEnd={() => {
            dragFrom.current = null;
          }}
        >
          <Icon name="grip" size="sm" />
        </button>
        <span className="n num dim">{n}</span>
        <div className="row alerts-var-range">
          <input
            className="input num"
            type="text"
            inputMode={amountBasis === "money" ? "decimal" : "numeric"}
            autoComplete="off"
            data-part="min"
            aria-label={`Line ${n}: ${orMore ? "amount" : "lowest amount"}`}
            value={typing === `${d.key}-min` ? d.min : amountShown(d.min)}
            onFocus={() => setTyping(`${d.key}-min`)}
            onBlur={() => setTyping(null)}
            onChange={(event) => update(i, { min: event.currentTarget.value })}
          />
          {orMore ? (
            <span className="small muted">{unitWords(amountBasis, true, min, alert.currency)}</span>
          ) : (
            <>
              <span className="small muted">to</span>
              <input
                className="input num"
                type="text"
                inputMode={amountBasis === "money" ? "decimal" : "numeric"}
                autoComplete="off"
                aria-label={`Line ${n}: highest amount (leave empty for "or more")`}
                value={typing === `${d.key}-max` ? (d.max ?? "") : amountShown(d.max ?? "")}
                onFocus={() => setTyping(`${d.key}-max`)}
                onBlur={() => setTyping(null)}
                onChange={(event) => update(i, { max: event.currentTarget.value })}
              />
              <span className="small muted">{unitWords(amountBasis, false, min, alert.currency)}</span>
            </>
          )}
        </div>
        <AlertArt animation={option} alert={alert.type} icon={option?.forAlert === null ? "sparkle" : info.icon} />
        <div className="grow">
          <div className="t">{option?.name ?? missingAnimation(d.animation).name}</div>
          <div className="s">
            {option ? [secondsWords(option.durationMs), option.sound?.name].filter(Boolean).join(" · ") : missingAnimation(d.animation).facts}
          </div>
        </div>
        {looks && (
          <VariationLook
            state={looks}
            looks={allLooks}
            alert={{ id, type: alert.type }}
            line={{ n, number: d.number }}
            disabled={!alert.editable}
            before={() => saver.save(true)}
          />
        )}
        <Button label="Change" variant="ghost" size="sm" aria-label={`Change line ${n}'s animation`} onClick={() => setPicking(i)} />
        <Button label="Test" variant="ghost" size="sm" aria-label={`Test line ${n}`} onClick={() => void test(i)} />
        <Button label={`Remove line ${n}`} icon="trash" iconOnly variant="ghost" size="sm" title="Remove" onClick={() => remove(i)} />
      </li>
    );
  });

  return (
    <section className="cmd-editor alerts-variations" aria-labelledby={titleId}>
      <div className="cmd-ed-body">
        <PageHeader
          title="Variations"
          headingId={titleId}
          headingRef={titleEl}
          crumbs={crumbs}
          lead="Give bigger moments a bigger animation."
          actions={
            menuRows.length > 1 ? (
              <MenuButton
                label="Alert"
                align="right"
                heading="Alerts that can have variations"
                trigger={
                  <button className="btn" type="button">
                    <Icon name={info.icon} size="sm" />
                    <span>{`Alert: ${here ? rowLabel(here) : alertLabel(alert, info)}${drafts.length > 0 ? ` (${drafts.length})` : ""}`}</span>
                    <Icon name="down" size="sm" />
                  </button>
                }
                items={() =>
                  menuRows.map((row) => ({
                    label: rowLabel(row),
                    checked: row.id === id,
                    hint: countWords(row.id === id ? drafts.length : row.variations.count),
                    onSelect: () => navigate(`#alerts/${encodeURIComponent(row.id)}/variations`),
                  }))
                }
              />
            ) : undefined
          }
        />
        <Banner
          tone="info"
          title="The first one that fits is used"
          text="ShowSteward reads the list from the top and stops at the first line the amount fits. Keep the biggest at the top. If nothing fits, the main alert plays."
          className="alerts-banner"
        />
        {!alert.editable && (
          <Banner
            tone="warn"
            title="Changed in the rule editor"
            text="This alert was changed in the rule editor in a way this screen cannot show, so its variations cannot be changed here."
            className="alerts-banner"
          />
        )}
        {clash && <ChangedElsewhere what="alert" onShow={() => saver.take(clash)} onKeep={clash.editable ? () => void saver.keepMine() : null} />}
        <div className="cmd-problem" role="alert">
          {problem && <p className="error">{problem}</p>}
        </div>
        <fieldset className="alerts-form" disabled={!alert.editable}>
          <legend className="sr-only">{`${label} variations`}</legend>
          <div className="panel">
            <ul className="list" ref={listEl}>
              {lines}
              {!(parsed.ok && catchesEverything(amountBasis, parsed.variations)) && (
                <li className="item alerts-var alerts-var-else">
                  <span className="alerts-grip" aria-hidden="true">
                    <Icon name="lock" size="sm" />
                  </span>
                  <span className="n" />
                  <div className="small muted alerts-var-range">Anything else</div>
                  <AlertArt animation={mainOption} alert={alert.type} icon={info.icon} faded />
                  <div className="grow">
                    <div className="t muted">{`The main ${label} alert`}</div>
                    <div className="s">{mainOption?.name ?? missingAnimation(alert.animation).name}</div>
                  </div>
                  <a className="btn ghost sm" href={`#alerts/${encodeURIComponent(id)}`} aria-label={`Edit the main ${label} alert`}>
                    Edit
                  </a>
                </li>
              )}
            </ul>
          </div>
          <div className="row alerts-var-foot">
            <Button ref={addButton} label="Add a variation" icon="plus" size="sm" disabled={drafts.length >= catalogue.limits.maxVariations} onClick={add} />
            <span className="spacer" />
            <label className="small muted" htmlFor={`${uid}-try`}>
              Try an amount
            </label>
            <input
              className="input num alerts-try"
              id={`${uid}-try`}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              aria-describedby={`${uid}-try-answer`}
              value={tryText}
              onChange={(event) => {
                const text = event.currentTarget.value;
                setTryTextState(text);
                memory.tryAmounts.set(id, text);
                clearTimeout(tryTimer.current);
                tryTimer.current = setTimeout(() => void askTry(text), 250);
              }}
            />
            <span id={`${uid}-try-answer`} role="status" className="alerts-try-answer">
              {tryAnswer && (
                <span className="chip accent">
                  <Icon name="right" size="sm" /> {tryAnswer}
                </span>
              )}
            </span>
          </div>
        </fieldset>
        {(overlap || alert.type === "gift") && (
          <p className="small dim alerts-note">
            {[overlap, alert.type === "gift" ? "When someone gifts several subs, one alert plays for the whole gift, not one for each person." : null]
              .filter(Boolean)
              .join(" ")}
          </p>
        )}
        <p className="small dim alerts-note">
          Variations can also be split by sub tier (Subscription) and by money (Donation, Membership, Shop order and Commission, in your currency).
        </p>
      </div>
      <EditorFooter
        status={
          saveState === "pending" || saveState === "saving" ? "Saving…" : saveState === "failed" ? "Not saved: see the note in red above" : "All changes saved"
        }
        tone={saveState === "failed" ? "bad" : saveState === "pending" || saveState === "saving" ? "quiet" : "saved"}
        primary={<Button label="Done" variant="primary" busy={doneBusy} onClick={() => void finish()} />}
      />
      {picking !== null && drafts[picking] && (
        <AnimationPicker
          catalogue={catalogue}
          type={alert.type}
          current={drafts[picking].animation}
          onClose={() => setPicking(null)}
          onPick={(next) => update(picking, { animation: next }, true)}
        />
      )}
    </section>
  );
}
