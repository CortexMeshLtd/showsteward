/**
 * Wheels in the Studio (mock-up S-44; decision record 58): #wheels lists your wheels, #wheels/<id> is
 * one of them. A wheel shows on the overlay only while it spins (O-25); the Core picks the result
 * first, so every copy of the overlay shows the same.
 *
 * Every change saves by itself through the wheel's keeper (wheel-keeper.ts). The keepers live here,
 * so what is being typed is sent before this page is left, and a wheel changed in another window
 * shows here at once.
 */
import { useEffect, useLayoutEffect, useReducer, useRef, useState, type ReactElement } from "react";
import {
  WHEEL_LIMITS,
  type AppContract,
  type MethodParamsInput,
  type Wheel,
  type WheelChoice,
  type WheelEntry,
  type WheelsResult,
  type WheelsState,
} from "@showsteward/protocol";
import { Button, Crumbs, EmptyState, Icon, MenuButton, PageHeader, SettingRow, Switch, useToaster, type MenuItem } from "@showsteward/ui";
import type { BridgeMethod, ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { ruleRoute } from "../rules/rule-routes.js";
import { useLeaveGuard } from "../shell/leave-guard.js";
import { createPlaces, placeBack, type Places } from "../shell/put-back.js";
import { isTextBox, useHalfTyped, useKeepersLeft } from "../shell/typing.js";
import { studioCrumbs } from "../studio/studio-routes.js";
import { CommandDialog, PasteDialog, RewardDialog, SayDialog } from "./wheel-dialogs.js";
import { createWheelKeeper, type WheelKeeper } from "./wheel-keeper.js";
import { WheelPreview } from "./wheel-preview.js";
import {
  addChoices,
  chanceText,
  choiceColour,
  commandText,
  newChoiceId,
  newChoiceLabel,
  putChoiceBack,
  readWheelsRoute,
  removeChoice,
  rewardText,
  setChoice,
  setWheel,
  sharesText,
  waitingWhy,
  wheelLine,
  wheelRoute,
  WHEELS_ROUTE,
} from "./wheels-format.js";

/** Undo is offered this long. */
const UNDO_MS = 10_000;
/** For Undo: the wheels' places, and each wheel's choices'. Outside the page, as the message with Undo stays when the page is left. */
const wheelPlaces = createPlaces();
const choicePlaces = new Map<string, Places>();
const placesOf = (wheel: string): Places => {
  const places = choicePlaces.get(wheel) ?? createPlaces();
  choicePlaces.set(wheel, places);
  return places;
};

const go = (route: string): void => void (window.location.hash = route);

type WheelCall = Exclude<Extract<BridgeMethod, `wheels.${string}`>, "wheels.get" | "wheels.spin" | "wheels.try">;
type AskWheels = <M extends WheelCall>(
  method: M,
  params: MethodParamsInput<AppContract, M>,
  failed: string,
) => Promise<Extract<WheelsResult, { ok: true }> | null>;

/** The Core's answer, or null once it has been said why not. Never throws. */
function useAskWheels(): AskWheels {
  const bridge = useBridge();
  const toaster = useToaster();
  return async (method, params, failed) => {
    try {
      const result = (await bridge.request(method, params)) as WheelsResult;
      if (result.ok) return result;
      toaster.show({ kind: "problem", title: failed, text: result.reason });
    } catch (err) {
      toaster.show({ kind: "problem", title: failed, text: failureText(err, "change") });
    }
    return null;
  };
}

export function WheelsScreen({ hash, connection }: { hash: string; connection: ConnectionState | null }): ReactElement | null {
  const bridge = useBridge();
  const online = connection === "connected";
  const state = useTopic("wheels.state");

  // ---------- a keeper for each wheel ----------
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const keepers = useRef(new Map<string, WheelKeeper>());
  const keeperOf = (entry: WheelEntry): WheelKeeper => {
    const { id } = entry.wheel;
    let keeper = keepers.current.get(id);
    if (!keeper) {
      keeper = createWheelKeeper(entry, {
        send: (rev, wheel) => bridge.request("wheels.save", { rev, wheel }),
        changed: redraw,
        typing: () => isTextBox(document.activeElement),
      });
      keepers.current.set(id, keeper);
    }
    return keeper;
  };
  useLayoutEffect(() => {
    if (!state) return;
    for (const entry of state.wheels) keepers.current.get(entry.wheel.id)?.follow(entry);
    for (const [id, keeper] of keepers.current)
      if (!state.wheels.some((e) => e.wheel.id === id)) {
        keepers.current.delete(id);
        keeper.stop();
      }
  }, [state]);
  useEffect(() => {
    for (const keeper of keepers.current.values()) keeper.connected(online);
  }, [online, state]);
  useKeepersLeft(keepers);
  useEffect(() => {
    const all = keepers.current;
    // The page goes: what was typed a moment ago is sent, not dropped.
    return () => {
      for (const keeper of all.values()) {
        keeper.stop();
        if (keeper.dirty()) void keeper.settle();
      }
    };
  }, []);
  useLeaveGuard({
    name: () => [...keepers.current.values()].find((k) => k.dirty())?.now().name ?? "your wheel",
    dirty: () => [...keepers.current.values()].some((k) => k.dirty()),
    save: async () => {
      for (const keeper of keepers.current.values()) {
        const saved = await keeper.settle();
        if (saved !== true) return saved;
      }
      return true;
    },
    discard: () => keepers.current.forEach((keeper) => keeper.discard()),
    quiet: true,
    within: (route) => route === WHEELS_ROUTE || route.startsWith(`${WHEELS_ROUTE}/`),
  });

  const wanted = readWheelsRoute(hash).wheel;
  if (!state)
    return (
      <section className="whl-page" aria-labelledby="wheels-title">
        {wanted && <Crumbs trail={studioCrumbs("wheels", { label: "One wheel" })} />}
        <ListHead online={false} full={false} />
        <p className="muted">{online ? "Loading…" : "Your wheels show here once ShowSteward's background service is running."}</p>
      </section>
    );
  const entry = wanted ? state.wheels.find((e) => e.wheel.id === wanted) : undefined;
  if (entry) return <WheelPage key={entry.wheel.id} state={state} keeper={keeperOf(entry)} online={online} />;
  return <WheelsList state={state} online={online} gone={wanted !== null} />;
}

// ---------------------------------------------------------------- #wheels

function ListHead({ online, full, onNew }: { online: boolean; full: boolean; onNew?: () => void }): ReactElement {
  return (
    <PageHeader
      title="Wheels"
      headingId="wheels-title"
      lead="Make a wheel of your own choices. It shows on the overlay only while it spins."
      actions={
        onNew && (
          <Button
            label="New wheel"
            icon="plus"
            variant="primary"
            disabled={!online || full}
            title={full ? `You can have ${WHEEL_LIMITS.wheels} wheels. Delete one first.` : undefined}
            onClick={onNew}
          />
        )
      }
    />
  );
}

function WheelsList({ state, online, gone }: { state: WheelsState; online: boolean; gone: boolean }): ReactElement {
  const ask = useAskWheels();
  const [busy, setBusy] = useState(false);
  const full = state.wheels.length >= WHEEL_LIMITS.wheels;
  const create = (): void => {
    if (busy) return;
    setBusy(true);
    void ask("wheels.create", {}, "The wheel wasn't made")
      .then((result) => result?.id && go(wheelRoute(result.id)))
      .finally(() => setBusy(false));
  };
  return (
    <section className="whl-page" aria-labelledby="wheels-title">
      <ListHead online={online && !busy} full={full} onNew={state.wheels.length > 0 ? create : undefined} />
      {gone && <p className="small muted">That wheel has been deleted. Here are the others.</p>}
      {state.wheels.length === 0 ? (
        <div className="card">
          <EmptyState
            icon="repeat"
            title="No wheels yet"
            text="A wheel spins on stream and lands on one of your choices, such as a forfeit or the next game. You, chat or a channel point reward can spin it."
            action={<Button label="New wheel" icon="plus" variant="primary" size="sm" disabled={!online || busy} onClick={create} />}
          />
        </div>
      ) : (
        <section className="sec whl-all" aria-labelledby="whl-all">
          <h2 id="whl-all">All your wheels</h2>
          <ul className="card whl-list" aria-labelledby="whl-all">
            {state.wheels.map(({ wheel }) => (
              <li key={wheel.id} className="item hover">
                <Icon name="repeat" />
                <a className="grow whl-link" href={wheelRoute(wheel.id)}>
                  <b className="truncate">{wheel.name}</b>
                  <span className="s">{wheelLine(wheel)}</span>
                </a>
                {state.spinning?.wheel === wheel.id && <span className="chip good">Spinning</span>}
                <WheelOn wheel={wheel} online={online} />
              </li>
            ))}
          </ul>
          <p className="small dim">Switched off, nothing spins it and it isn't in the dashboard's Run menu.</p>
        </section>
      )}
    </section>
  );
}

function WheelOn({ wheel, online }: { wheel: Wheel; online: boolean }): ReactElement {
  const ask = useAskWheels();
  const [busy, setBusy] = useState(false);
  return (
    <Switch
      label={wheel.name}
      on={wheel.on}
      disabled={!online || busy}
      onChange={(on) => {
        setBusy(true);
        void ask("wheels.setOn", { id: wheel.id, on }, wheel.on ? "It wasn't switched off" : "It wasn't switched on").finally(() => setBusy(false));
      }}
    />
  );
}

// ---------------------------------------------------------------- #wheels/<id>

type Asking = "command" | "reward" | "say" | "paste" | null;

function WheelPage({ state, keeper, online }: { state: WheelsState; keeper: WheelKeeper; online: boolean }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ask = useAskWheels();
  const wheel = keeper.now();
  const [asking, setAsking] = useState<Asking>(null);
  const [spinning, setSpinning] = useState(false);
  const [fresh, setFresh] = useState<string | null>(null);

  const count = wheel.choices.length;
  const full = count >= WHEEL_LIMITS.maxChoices;
  const anyOff = wheel.choices.some((c) => c.off);
  const waiting = state.waiting.filter((t) => t.wheel === wheel.id).length;
  const onNow = state.spinning?.wheel === wheel.id;
  // Why its spins wait, when the Alerts lane is held or paused (WHEEL4-4).
  const queues = useTopic("queues.state");
  const why = waiting > 0 ? waitingWhy(queues?.lanes.find((l) => l.id === "alerts")) : null;

  const choice = (label: string): WheelChoice => ({ id: newChoiceId(), label, shares: 1, off: false });
  const addOne = (): void => {
    const next = choice(newChoiceLabel(wheel));
    keeper.change(addChoices([next]));
    setFresh(next.id);
  };
  const removeOne = (c: WheelChoice): void => {
    const order = placesOf(wheel.id).order(keeper.now().choices.map((x) => x.id));
    keeper.change(removeChoice(c.id));
    toaster.show({
      kind: "done",
      title: `${c.label} taken off the wheel`,
      lifetimeMs: UNDO_MS,
      action: {
        label: "Undo",
        run: () => keeper.change(putChoiceBack(c, order)),
      },
    });
  };
  /** What the Core does with the wheel goes after what was just typed. */
  const settled = async (): Promise<boolean> => {
    const saved = await keeper.settle();
    if (saved === true) return true;
    toaster.show({ kind: "problem", title: "A change isn't saved", text: saved });
    return false;
  };
  const spin = async (): Promise<void> => {
    if (spinning) return;
    setSpinning(true);
    try {
      if (!(await settled())) return;
      const result = await bridge.request("wheels.spin", { id: wheel.id, from: "studio" });
      toaster.show(result.ok ? { kind: "done", title: result.message } : { kind: "problem", title: "It didn't spin", text: result.message });
    } catch (err) {
      toaster.show({ kind: "problem", title: "It didn't spin", text: failureText(err, "change") });
    } finally {
      setSpinning(false);
    }
  };
  const reset = async (): Promise<void> => {
    if (!(await settled())) return;
    if (await ask("wheels.reset", { id: wheel.id }, "The choices weren't put back"))
      toaster.show({ kind: "done", title: `Every choice is back on ${wheel.name}` });
  };
  const remove = async (): Promise<void> => {
    await keeper.settle();
    const before = keeper.now();
    const order = wheelPlaces.order(state.wheels.map((e) => e.wheel.id));
    if (!(await ask("wheels.remove", { id: wheel.id }, "The wheel wasn't deleted"))) return;
    go(WHEELS_ROUTE);
    const putBack = async (): Promise<void> => {
      const failed = "The wheel didn't come back";
      try {
        // The wheels there are now, not when it was deleted: others may have gone or come back since.
        const { wheels } = await bridge.request("wheels.get", {});
        const at = placeBack(
          wheels.map((e) => e.wheel.id),
          before.id,
          order,
        );
        if (await ask("wheels.restore", { wheel: before, at }, failed)) go(wheelRoute(before.id));
      } catch (err) {
        toaster.show({ kind: "problem", title: failed, text: failureText(err, "change") });
      }
    };
    toaster.show({
      kind: "done",
      title: `${before.name} deleted`,
      lifetimeMs: UNDO_MS,
      action: {
        label: "Undo",
        run: () => void putBack(),
      },
    });
  };
  const more = (): MenuItem[] => [
    {
      label: "Reset",
      icon: "repeat",
      description: "Puts back the choices taken off",
      later: anyOff ? (online ? undefined : "ShowSteward's background service isn't running") : "No choice is taken off",
      onSelect: () => void reset(),
    },
    {
      label: "Delete",
      icon: "trash",
      danger: true,
      divider: true,
      later: online ? undefined : "ShowSteward's background service isn't running",
      onSelect: () => void remove(),
    },
  ];

  return (
    <section className="whl-page" aria-label={wheel.name}>
      {/* UX-069: the wheel's name is its title, the box that changes it, as the part editor's (S-38). */}
      <PageHeader
        title={
          <WordsBox
            label="Name of this wheel"
            className="whl-title"
            empty="Give it a name."
            max={WHEEL_LIMITS.name}
            value={wheel.name}
            onChange={(name) => keeper.change(setWheel({ name }), { key: "name", typing: true })}
          />
        }
        headingId="wheel-title"
        crumbs={studioCrumbs("wheels", { label: wheel.name, asWritten: true })}
        lead="Viewers see it spin and land. ShowSteward picks first, so every copy of the overlay shows the same."
        actions={
          <>
            {(onNow || waiting > 0) && (
              <span className={why ? "chip warn" : "chip good"} role="status">
                {onNow ? "Spinning" : ""}
                {onNow && waiting > 0 ? ", " : ""}
                {waiting > 0 ? `${waiting} waiting` : ""}
                {why ? `: ${why}` : ""}
              </span>
            )}
            <MenuButton
              label={`More for ${wheel.name}`}
              trigger={
                <button type="button" className="btn ghost icon" aria-label="More" title="Reset or delete">
                  <Icon name="more" />
                </button>
              }
              items={more}
            />
            <Button
              label="Spin on stream"
              icon="play"
              variant="primary"
              busy={spinning}
              disabled={!online}
              title={!wheel.on ? "It is switched off. Switch it on in All your wheels." : undefined}
              onClick={() => void spin()}
            />
          </>
        }
      />
      {!wheel.on && (
        <p className="card small whl-off">
          <Icon name="info" size="sm" /> This wheel is switched off, so nothing spins it. Switch it on in <a href={WHEELS_ROUTE}>All your wheels</a>.
        </p>
      )}
      {/* The side column comes first: the keyboard reaches how it is spun before the long list of choices (UX-037). */}
      <div className="whl-split page-beside">
        <div className="col whl-side">
          <WheelPreview wheel={wheel} online={online} />
          <section className="sec" aria-labelledby="whl-who">
            <h2 id="whl-who">Who can spin it</h2>
            <div className="card setting-list">
              <SettingRow
                title="You"
                text="The dashboard's Run menu, a hotkey, a deck button"
                control={
                  <span className="chip good">
                    <Icon name="check" size="sm" /> Always
                  </span>
                }
              />
              <ChangeRow
                title="A command"
                editLabel="Change the command"
                text={<code>{commandText(wheel.command)}</code>}
                on={wheel.command.on}
                onChange={(on) => keeper.change(setWheel({ command: { ...wheel.command, on } }), { key: "command" })}
                onEdit={() => setAsking("command")}
              />
              <ChangeRow
                title="A channel point reward"
                editLabel="Change the reward"
                text={<>{rewardText(wheel.reward)}</>}
                on={wheel.reward.on && wheel.reward.id !== null}
                editDisabled={!online}
                onChange={(on) =>
                  on && !wheel.reward.id ? setAsking("reward") : keeper.change(setWheel({ reward: { ...wheel.reward, on } }), { key: "reward" })
                }
                onEdit={() => setAsking("reward")}
              />
            </div>
          </section>
          <section className="sec" aria-labelledby="whl-lands">
            <h2 id="whl-lands">When it lands</h2>
            <div className="card setting-list">
              <ChangeRow
                title="Say it in chat"
                editLabel="Change what it says in chat"
                text={<>{`"${wheel.say.text}"`}</>}
                on={wheel.say.on}
                onChange={(on) => keeper.change(setWheel({ say: { ...wheel.say, on } }), { key: "say" })}
                onEdit={() => setAsking("say")}
              />
              <SettingRow
                toggles
                title="Take that choice off until you reset it"
                text="So nothing comes up twice"
                control={(names) => <Switch {...names} on={wheel.takeOff} onChange={(takeOff) => keeper.change(setWheel({ takeOff }), { key: "takeOff" })} />}
              />
              <SettingRow
                title="Do something else"
                text={'"The wheel lands" is a trigger for rules, with the result'}
                control={
                  <a className="btn sm" href={ruleRoute(null, "trigger")}>
                    Make a rule
                  </a>
                }
              />
            </div>
          </section>
        </div>
        <div className="col whl-main">
          <section className="sec" aria-labelledby="whl-choices">
            <h2 id="whl-choices">On the wheel</h2>
            <ul className="card whl-choices" aria-labelledby="whl-choices">
              {wheel.choices.map((c, at) => (
                <li key={c.id} className={c.off ? "chc off" : "chc"}>
                  <span className="d" style={{ background: choiceColour(at) }} aria-hidden="true" />
                  <WordsBox
                    label={`Choice ${at + 1}${c.off ? ", taken off" : ""}`}
                    className=""
                    empty="A choice needs words."
                    max={WHEEL_LIMITS.choice}
                    value={c.label}
                    select={fresh === c.id}
                    onChange={(label) => keeper.change(setChoice(c.id, { label }), { key: `label:${c.id}`, typing: true })}
                  />
                  <div className="row whl-shares">
                    <Button
                      icon="min"
                      iconOnly
                      variant="ghost"
                      size="sm"
                      label={`Less likely: ${c.label}`}
                      asWritten
                      title="Less likely"
                      disabled={c.shares <= 1}
                      onClick={() => keeper.change(setChoice(c.id, { shares: c.shares - 1 }), { key: `shares:${c.id}` })}
                    />
                    <span className="num small" aria-live="polite">
                      {sharesText(c.shares)}
                    </span>
                    <Button
                      icon="plus"
                      iconOnly
                      variant="ghost"
                      size="sm"
                      label={`More likely: ${c.label}`}
                      asWritten
                      title="More likely"
                      disabled={c.shares >= WHEEL_LIMITS.maxShares}
                      onClick={() => keeper.change(setChoice(c.id, { shares: c.shares + 1 }), { key: `shares:${c.id}` })}
                    />
                  </div>
                  <span className="num small muted whl-chance" title={c.off ? "Taken off. Reset puts it back." : "Its chance"}>
                    {chanceText(wheel, c)}
                  </span>
                  <Button
                    icon="x"
                    iconOnly
                    variant="ghost"
                    size="sm"
                    label={`Remove ${c.label}`}
                    asWritten
                    disabled={count <= WHEEL_LIMITS.minChoices}
                    title={count <= WHEEL_LIMITS.minChoices ? `A wheel needs at least ${WHEEL_LIMITS.minChoices} choices` : undefined}
                    onClick={() => removeOne(c)}
                  />
                </li>
              ))}
            </ul>
            <div className="row wrap">
              <Button
                label="Add a choice"
                icon="plus"
                size="sm"
                disabled={full}
                title={full ? `A wheel can have ${WHEEL_LIMITS.maxChoices} choices` : undefined}
                onClick={addOne}
              />
              <Button label="Paste a list" variant="ghost" size="sm" disabled={full} onClick={() => setAsking("paste")} />
              <span className="small dim">More shares, more likely. Changes save by themselves.</span>
            </div>
          </section>
          <SaveLine keeper={keeper} online={online} />
        </div>
      </div>
      {asking === "command" && (
        <CommandDialog
          command={wheel.command}
          onDone={(command) => {
            setAsking(null);
            if (command) keeper.change(setWheel({ command }), { key: "command" });
          }}
        />
      )}
      {asking === "reward" && (
        <RewardDialog
          reward={wheel.reward}
          onDone={(reward) => {
            setAsking(null);
            if (reward) keeper.change(setWheel({ reward }), { key: "reward" });
          }}
        />
      )}
      {asking === "say" && (
        <SayDialog
          say={wheel.say}
          wheel={wheel}
          onDone={(say) => {
            setAsking(null);
            if (say) keeper.change(setWheel({ say }), { key: "say" });
          }}
        />
      )}
      {asking === "paste" && (
        <PasteDialog
          room={WHEEL_LIMITS.maxChoices - count}
          newChoice={choice}
          onDone={(choices) => {
            setAsking(null);
            if (choices && choices.length > 0) keeper.change(addChoices(choices));
          }}
        />
      )}
    </section>
  );
}

/** A setting with a Change button beside its switch (S-44): the shared row, with both controls. */
function ChangeRow({
  title,
  text,
  on,
  onChange,
  onEdit,
  editLabel,
  editDisabled = false,
}: {
  title: string;
  editLabel: string;
  text: ReactElement | string;
  on: boolean;
  onChange: (on: boolean) => void;
  onEdit: () => void;
  editDisabled?: boolean;
}): ReactElement {
  return (
    <SettingRow
      title={title}
      text={text}
      control={(names) => (
        <span className="row whl-change">
          <Button label="Change" variant="ghost" size="sm" aria-label={editLabel} disabled={editDisabled} onClick={onEdit} />
          <Switch {...names} on={on} onChange={onChange} />
        </span>
      )}
    />
  );
}

/** Words that save as they are typed. Left empty, they go back to what they were. */
function WordsBox({
  label,
  value,
  onChange,
  className,
  empty,
  max,
  select = false,
}: {
  label: string;
  value: string;
  onChange: (words: string) => void;
  className: string;
  empty: string;
  max: number;
  /** Starts in the box with the words selected: a choice just added. */
  select?: boolean;
}): ReactElement {
  const [typed, setTyped] = useState<string | null>(null);
  const half = useHalfTyped(value, onChange);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (select) box.current?.select();
  }, [select]);
  const blank = typed !== null && typed.trim() === "";
  return (
    <span className={`whl-box ${className}`}>
      <input
        ref={box}
        className="input"
        type="text"
        autoComplete="off"
        maxLength={max}
        aria-label={label}
        aria-invalid={blank ? "true" : undefined}
        value={typed ?? value}
        onChange={(event) => {
          const raw = event.currentTarget.value;
          setTyped(raw);
          if (raw.trim()) half.usable(raw.trim());
          else half.unusable();
        }}
        onBlur={() => {
          half.left();
          setTyped(null);
        }}
      />
      {blank && (
        <span className="error" role="status">
          {empty}
        </span>
      )}
    </span>
  );
}

/** Says when something isn't saved, and why. Nothing while all is well. */
function SaveLine({ keeper, online }: { keeper: WheelKeeper; online: boolean }): ReactElement {
  const problem = keeper.problem();
  return (
    <div role="status" className="whl-save">
      {problem !== null ? (
        <div className="row wrap">
          <span className="error">
            <Icon name="alert" size="sm" /> A change isn't saved. {problem}
          </span>
          <Button label="Try again" size="sm" onClick={() => void keeper.settle()} />
          <Button label="Undo it" variant="ghost" size="sm" onClick={() => keeper.undo()} />
        </div>
      ) : !online && keeper.dirty() ? (
        <span className="small muted">ShowSteward's background service isn't running. Your changes are saved when it is back.</span>
      ) : null}
    </div>
  );
}
