/**
 * "Use this animation for…", from an animation's menu (S-O86): every alert in a theme, every command and channel point reward,
 * and the streamer's other rules that play it, each with a box. An alert's pick is kept in that theme only. Nothing changes until
 * Save; "Test first" plays it on the overlay as the first ticked one would, with its words.
 */
import { useCallback, useEffect, useId, useRef, useState, type ReactElement } from "react";
import { BASE_FOLDER, type AnimationEntry, type ChannelRewards } from "@showsteward/protocol";
import { autofocus, Chip, Dialog, Icon, useToaster, type IconName } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { useAnimations } from "./animations-data.js";
import { foldersOf } from "./animations-format.js";
import { HideHeldButton, markHeldTest } from "./held-test.js";
import { changesOf, changesText, missingLine, OUTSIDE_REWARD, rowLine, rowsFor, type UseInput, type UseRow, type UseSection } from "./use-for-format.js";

const SECTIONS: readonly { readonly id: UseSection; readonly title: string; readonly icon: IconName; readonly none?: string }[] = [
  { id: "alerts", title: "Alerts", icon: "bell" },
  { id: "commands", title: "Commands", icon: "command", none: "No commands yet." },
  { id: "rewards", title: "Channel point rewards", icon: "award", none: "No rewards that play something yet." },
  { id: "other", title: "Your other rules", icon: "zap" },
];

export function UseForDialog({
  entry,
  fallbackFocus,
  onClose,
}: {
  entry: AnimationEntry;
  fallbackFocus?: () => HTMLElement | null;
  onClose: () => void;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const { entries, settings, own } = useAnimations();
  const folders = foldersOf(entries ?? [], own, settings?.theme ?? "");
  // One kept with a theme is for that theme's alerts. One from Base is for those on stream.
  const theme = folders.find((f) => f.id === entry.folder && f.id !== BASE_FOLDER) ?? folders.find((f) => f.live);
  const themeId = theme?.id;
  const [input, setInput] = useState<UseInput | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [ticks, setTicks] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [busy, setBusy] = useState<"save" | "test" | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();

  const load = useCallback(async (): Promise<void> => {
    if (!themeId) return;
    try {
      const [usage, { alerts }, { commands }, rewards] = await Promise.all([
        bridge.request("rules.animationUsage", { animation: entry.id }),
        bridge.request("themeAlerts.list", { theme: themeId }),
        bridge.request("commands.list", {}),
        // Twitch not answering leaves its rewards out, and says so.
        bridge.request("rules.channelRewards", {}).catch((err: unknown): ChannelRewards => ({ rewards: [], unavailable: failureText(err, "change") })),
      ]);
      setInput({ usage, alerts, commands, rewards });
    } catch (err) {
      setProblem(failureText(err, "change"));
    }
  }, [bridge, entry.id, themeId]);
  useEffect(() => void load(), [load]);

  const nameOf = (animation: string): string => entries?.find((e) => e.id === animation)?.name ?? "one that has gone";
  const rows = input ? rowsFor(entry.id, input) : [];
  const ticked = (row: UseRow): boolean => (row.locked ? row.usesThis : (ticks.get(row.key) ?? row.usesThis));
  const changes = changesOf(rows, ticked);

  const put = (row: UseRow): Promise<unknown> => {
    const animation = ticked(row) ? entry.id : null;
    const to = row.target;
    switch (to.kind) {
      case "alert":
        return bridge.request("themeAlerts.pick", { theme: themeId!, key: to.key, animation });
      case "command":
        return bridge.request("commands.save", { command: { id: to.id, name: to.name, animation } });
      case "twitch-reward":
        return bridge.request("rules.useAnimation", { reward: { id: to.id, title: to.title }, animation });
      case "rule":
        return bridge.request("rules.useAnimation", { id: to.id, animation });
    }
  };
  const save = async (): Promise<void> => {
    if (busy) return;
    setBusy("save");
    const failed: string[] = [];
    // One after another: commands and rewards are kept in the same file.
    for (const row of changes) await put(row).catch((err: unknown) => failed.push(`${row.title}: ${failureText(err, "save")}`));
    setBusy(null);
    if (failed.length === 0) {
      toaster.show({
        kind: "done",
        title: "Saved",
        text: changes.some(ticked) ? `${entry.name} plays where you ticked it.` : `${entry.name} doesn't play there any more.`,
      });
      dialog.current?.close("done");
      return;
    }
    toaster.show({ kind: "problem", title: failed.length === changes.length ? "Nothing was changed" : "Some changes were not saved", text: failed.join(" ") });
    setTicks(new Map());
    await load();
  };
  const test = async (): Promise<void> => {
    if (busy) return;
    setBusy("test");
    const as = (changes.find(ticked) ?? rows.find(ticked))?.target;
    try {
      const { holds, message } = await bridge.request("rules.testAnimation", {
        animation: entry.id,
        ...(as && as.kind !== "twitch-reward" ? { id: as.id } : {}),
        ...(as?.kind === "alert" && as.variation !== null ? { variation: as.variation } : {}),
      });
      if (holds) markHeldTest(entry.id);
      toaster.show({ kind: "info", title: message });
    } catch (err) {
      toaster.show({ kind: "problem", title: "The test was not sent", text: failureText(err, "change") });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Dialog ref={dialog} size="wide" labelledBy={`${id}-title`} describedBy={`${id}-lead`} fallbackFocus={fallbackFocus} onClose={onClose}>
      <div className="col af-use">
        <h2 id={`${id}-title`} translate="no">{`Use "${entry.name}" for…`}</h2>
        <p id={`${id}-lead`} className="small muted">
          Tick what plays it. Each plays one animation, so this one takes the place of what it plays now.
        </p>
        <div role="status" aria-busy={input || problem ? undefined : true}>
          {problem ? <p>{problem}</p> : !input ? <p className="muted">Looking up what plays it…</p> : null}
        </div>
        <div className="af-use-rows">
          {input &&
            SECTIONS.map(({ id: section, title, icon, none }) => {
              const inside = rows.filter((r) => r.section === section);
              const unavailable = section === "rewards" ? input.rewards?.unavailable : null;
              if (inside.length === 0 && !none) return null;
              return (
                <section key={section} aria-labelledby={`${id}-${section}`}>
                  <h3 id={`${id}-${section}`}>
                    <Icon name={icon} size="sm" /> {section === "alerts" && theme ? `Alerts in ${theme.name}` : title}
                  </h3>
                  {inside.length === 0 && !unavailable && <p className="small muted">{none}</p>}
                  {inside.length > 0 && (
                    <ul className="list">
                      {inside.map((row) => (
                        <UseItem
                          key={row.key}
                          row={row}
                          ticked={ticked(row)}
                          nameOf={nameOf}
                          onTick={(on) => setTicks((was) => new Map(was).set(row.key, on))}
                        />
                      ))}
                    </ul>
                  )}
                  {unavailable && <p className="small muted">{unavailable}</p>}
                </section>
              );
            })}
        </div>
        <div className="row end af-use-foot">
          <span className="small muted grow" role="status">
            {input && changesText(rows, ticked)}
          </span>
          <button type="button" className="btn ghost" ref={autofocus} onClick={() => dialog.current?.close("cancel")}>
            Cancel
          </button>
          <HideHeldButton animation={entry.id} />
          <button type="button" className="btn" disabled={!input} aria-busy={busy === "test" || undefined} onClick={() => void test()}>
            Test first
          </button>
          <button type="button" className="btn primary" disabled={changes.length === 0} aria-busy={busy === "save" || undefined} onClick={() => void save()}>
            Save
          </button>
        </div>
      </div>
    </Dialog>
  );
}

function UseItem({
  row,
  ticked,
  nameOf,
  onTick,
}: {
  row: UseRow;
  ticked: boolean;
  nameOf: (id: string) => string;
  onTick: (on: boolean) => void;
}): ReactElement {
  const id = useId();
  const missing = missingLine(row, ticked);
  return (
    <li className="item">
      <input
        id={id}
        type="checkbox"
        className="box"
        checked={ticked}
        disabled={row.locked !== null}
        aria-describedby={`${id}-about`}
        onChange={(e) => onTick(e.target.checked)}
      />
      <div className="grow">
        <label className="t" htmlFor={id} translate="no">
          {row.title}
        </label>
        <div className="s" id={`${id}-about`}>
          <div>{rowLine(row, ticked, nameOf)}</div>
          {row.locked && (
            <div>
              {row.locked.why} {row.locked.href && <a href={row.locked.href}>Open it</a>}
            </div>
          )}
          {row.outside && <div>{OUTSIDE_REWARD}</div>}
        </div>
      </div>
      {missing && (
        <Chip tone="warn" icon="alert">
          {missing}
        </Chip>
      )}
    </li>
  );
}
