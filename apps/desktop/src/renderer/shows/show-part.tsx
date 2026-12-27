/**
 * One part of a running order (mock-up S-38): what it does when it starts, in order, how long it
 * lasts, and Try this part. The rows are thing-row.tsx; what opens under one is the rule editor's own
 * settings (rules/rule-steps.tsx), which work on the part's things as if they were one rule's steps.
 */
import { useLayoutEffect, useRef, useState, type ReactElement } from "react";
import { RULE_LIMITS, SHOW_LIMITS, type ActionNode, type AlertsCatalogue, type RulesCatalogue, type ShowPart, type ShowThing } from "@showsteward/protocol";
import { EmptyState, Icon, PageHeader, SettingRow, Switch, useToaster, type IconName } from "@showsteward/ui";
import { AnimationPicker } from "../alerts/alert-picker.js";
import { useAllowOnTwitch } from "../chat/chat-tools.js";
import { MenuButton, type MenuItem } from "../commands/commands-ui.js";
import { useTopic } from "../bridge.js";
import { useReadAloud } from "../read-aloud/read-aloud-step.js";
import { actionGroups } from "../rules/rule-steps.js";
import { EditorContext, NumberBox, RuleMenu, type EditorApi } from "../rules/rule-inputs.js";
import { newAction, newDraft, runnable } from "../rules/rule-form.js";
import type { RuleNames } from "../rules/rule-names.js";
import { actionMenu } from "../rules/rule-words.js";
import { studioCrumbs } from "../studio/studio-routes.js";
import { NameBox, SaveLine, UNDO_MS } from "./show-fields.js";
import { useRows } from "./show-rows.js";
import { newThingId, readTitleThing, setPart, titleThing } from "./show-things.js";
import { partRoute, showRoute, thingName } from "./shows-format.js";
import type { ShowKeeper } from "./shows-keeper.js";
import { MESSAGE_ACTION, SCENE_ACTION, ThingRow } from "./thing-row.js";
import { TryPart } from "./try-part.js";

const EVERYTHING = "everything";

export function PartScreen({
  keeper,
  part,
  missing,
  online,
  names,
  installed: catalogue,
  animations,
  setUnreadable,
}: {
  keeper: ShowKeeper;
  part: ShowPart;
  /** Scenes of this part that are not in OBS now, as the Core sees it. */
  missing: readonly string[];
  online: boolean;
  names: RuleNames;
  installed: RulesCatalogue | null;
  animations: AlertsCatalogue | null;
  setUnreadable: (box: string, text: string | null) => void;
}): ReactElement {
  const toaster = useToaster();
  const obs = useTopic("obs.state");
  const auth = useTopic("twitch.auth");
  const allow = useAllowOnTwitch();
  const usualSpeed = useReadAloud()?.settings.usualSpeed ?? 1;
  const show = keeper.now();
  const at = show.parts.findIndex((p) => p.id === part.id);
  const next = show.parts[at + 1] ?? null;
  const { things } = part;
  const ids = things.map((t) => t.id);
  const rows = useRows(ids, (id, after) => keeper.move(part.id, id, after));
  const page = useRef<HTMLElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  const [focus, setFocus] = useState<{ target: string } | null>(null);
  const [picking, setPicking] = useState<{ current: string; onPick: (id: string) => void } | null>(null);
  /** It moved on by itself until the length was emptied, and does again once there is one. */
  const movedOn = useRef(false);
  const [justMade] = useState(() => part.name.startsWith("New part") && things.length === 0);

  useLayoutEffect(() => {
    if (focus) page.current?.querySelector<HTMLElement>(focus.target)?.focus();
  }, [focus]);

  const scenes = online && obs?.status === "connected" ? obs.scenes.map((s) => s.name) : null;
  // A part can't start, move or end the running order it is in: saving one is refused.
  const installed = new Set((catalogue?.actions ?? []).map((a) => a.name).filter((name) => !name.startsWith("show.")));

  // ---------- the part's things, as the rule editor's blocks know them ----------
  const put = (thing: ShowThing, typing = true): void => keeper.put(part.id, thing, null, typing);
  /** "s:steps.2.branches.0" goes by the thing's place; what is open goes by its id, as it can move. */
  const openKey = (key: string): string => key.replace(/^s:steps\.(\d+)/, (_, i: string) => things[Number(i)]?.id ?? "gone");
  const flip = (key: string, on: boolean): void =>
    setOpen((now) => {
      const keys = new Set(now);
      if (on) keys.add(key);
      else keys.delete(key);
      return keys;
    });
  const draft = { ...newDraft(), actions: { type: "sequence" as const, stopOnError: false, steps: things.map((t) => t.action) } };
  const api: EditorApi = {
    draft,
    labels: names.labels,
    catalogue: animations,
    installed,
    events: catalogue?.events ?? [],
    limits: { maxTriggers: 0, maxConditions: catalogue?.limits.maxConditions ?? RULE_LIMITS.maxConditions },
    scenes: scenes ?? [],
    rewards: [],
    rewardsNote: null,
    otherRules: runnable(names.rules, null),
    overlay: names.overlay,
    playlists: names.playlists,
    variables: [],
    change: (make) => {
      const made = make(draft).actions;
      const steps = made.type === "sequence" ? made.steps : [];
      steps.forEach((action, i) => {
        const thing = things[i];
        if (thing && action !== thing.action) put({ ...thing, action });
      });
    },
    isOpen: (key) => open.has(openKey(key)),
    setOpen: (key, on) => flip(openKey(key), on),
    focusLater: (target) => setFocus({ target: `[data-re-focus="${CSS.escape(target)}"]` }),
    announce: setSaid,
    noteFor: () => null,
    setUnreadable,
    pickAnimation: (current, onPick) => setPicking({ current, onPick }),
    twitchGranted: auth?.broadcaster.status === "signed-in" ? new Set(auth.broadcaster.granted) : null,
    allowOnTwitch: (feature) => void allow(feature),
    openMenu,
    setOpenMenu,
  };

  // ---------- adding and taking out ----------
  const start = {
    speed: usualSpeed,
    chat: false,
    viewer: false,
    animation: animations?.groups.flatMap((g) => g.animations)[0]?.id ?? null,
    scene: null,
    sound: animations?.sounds[0]?.id ?? null,
  };
  const full = things.length >= SHOW_LIMITS.things;
  const add = (action: ActionNode): void => {
    const thing = { id: newThingId(), action };
    keeper.put(part.id, thing, ids.at(-1) ?? null);
    flip(thing.id, true);
    setSaid(`${thingName(action, names.labels)} added.`);
    const setting = "select, input, textarea, button:not(.re-grip)";
    setFocus({ target: `[data-row="${thing.id}"] .doit-more :is(${setting}), [data-row="${thing.id}"] .doit-set :is(select, input)` });
  };
  const remove = (thing: ShowThing, i: number): void => {
    const near = things[i + 1] ?? things[i - 1];
    if (near) rows.focusRow(near.id, '[data-keep="out"]');
    else addButton.current?.focus();
    keeper.remove(part.id, thing.id);
    toaster.show({
      kind: "done",
      title: `${thingName(thing.action, names.labels)} taken out`,
      lifetimeMs: UNDO_MS,
      action: { label: "Undo", run: () => keeper.put(part.id, thing, ids[i - 1] ?? null) },
    });
  };

  const menu = actionMenu(installed, false, null, false);
  const has = (test: (action: ActionNode) => boolean): boolean => things.some((t) => test(t.action));
  const isAction =
    (...actions: string[]) =>
    (a: ActionNode): boolean =>
      a.type === "action" && actions.includes(a.action);
  const entry = (action: string, label: string, icon: IconName, make = () => newAction(action, start)): MenuItem[] =>
    installed.has(action) ? [{ label, icon, onSelect: () => add(make()) }] : [];
  /** "Something else in OBS": the rule editor's own entries, without the ones this menu has itself. */
  const others = (headings: readonly string[], not: readonly string[], icon: IconName) => (): MenuItem[] =>
    menu
      .filter((g) => headings.includes(g.heading))
      .flatMap((g) => g.items)
      .filter((i) => !not.includes(i.action) && !i.unavailable)
      .map((i) => ({ label: i.label, icon, description: i.note, onSelect: () => add(newAction(i.action, start)) }));
  const obsOthers = others(["OBS", "OBS recording"], [SCENE_ACTION], "obs");
  const twitchOthers = others(["Twitch", "Chat safety", "Polls and predictions"], ["twitch.set-title", "twitch.set-category", "twitch.reward-done"], "tv");
  const addMenu = (): MenuItem[] => {
    // The four most parts do, while this one doesn't have them yet.
    const usual = [
      ...(has(isAction(SCENE_ACTION)) ? [] : entry(SCENE_ACTION, "Switch scene", "tv")),
      ...(has(isAction("music.play", "music.control")) ? [] : entry("music.play", "Music", "music")),
      ...(has(isAction(MESSAGE_ACTION)) ? [] : entry(MESSAGE_ACTION, "Send a message in chat", "chat")),
      ...(has((a) => readTitleThing(a) !== null) ? [] : entry("twitch.set-title", "Title and category", "edit", () => titleThing({ title: "", category: "" }))),
    ];
    const more = [
      ...entry("overlay.widget.show", "Show or hide something on the overlay", "eye"),
      ...entry("overlay.animation", "Play an animation", "film"),
      ...entry("rule.run", "Run a command or a rule", "command"),
      { label: "Wait a moment", icon: "clock" as const, onSelect: () => add({ type: "wait", ms: 5_000 }) },
      ...(obsOthers().length > 0 ? [{ label: "Something else in OBS", icon: "obs" as const, submenu: obsOthers }] : []),
      ...(twitchOthers().length > 0 ? [{ label: "Something else on Twitch", icon: "tv" as const, submenu: twitchOthers }] : []),
    ];
    return [
      ...usual,
      ...more.map((item, i) => (i === 0 && usual.length > 0 ? { ...item, divider: true } : item)),
      { label: "Everything a rule can do…", icon: "more", divider: true, onSelect: () => setOpenMenu(EVERYTHING) },
    ];
  };

  return (
    <EditorContext.Provider value={api}>
      <section className="sw-page" aria-label={part.name} ref={page}>
        {/* The part's name is its title: the box that changes it is the page's one heading, as the mock-up draws it. */}
        <PageHeader
          crumbs={studioCrumbs("running-order", { label: show.name, href: showRoute(show.id), asWritten: true }, { label: part.name, asWritten: true })}
          title={
            <NameBox
              label="Name of this part"
              className="sw-part-name"
              value={part.name}
              select={justMade}
              onChange={(name) => keeper.change(setPart(part.id, { name }), { key: `name:${part.id}`, typing: true })}
            />
          }
          actions={
            next && (
              <a className="btn ghost sm sw-next" href={partRoute(show.id, next.id)} title="Open the part after this one">
                <span className="truncate">
                  {at + 2} · {next.name}
                </span>
                <Icon name="right" size="sm" />
              </a>
            )
          }
        />
        <SaveLine keeper={keeper} online={online} />
        <div className="ed">
          <div>
            <section className="sec sw-starts" aria-labelledby="sw-starts">
              <h2 id="sw-starts">When this part starts</h2>
              {things.length === 0 ? (
                <div className="panel">
                  <EmptyState icon="list" title="It does nothing yet" text="Add a scene, some music or a message." />
                </div>
              ) : (
                <ol className="panel sw-things" aria-labelledby="sw-starts" ref={rows.list}>
                  {things.map((thing, i) => (
                    <li key={thing.id} className="doit" {...rows.row(thing.id, i)}>
                      <button {...rows.grip(thing.id, i, thingName(thing.action, names.labels))}>
                        <Icon name="grip" size="sm" />
                      </button>
                      <ThingRow
                        thing={thing}
                        index={i}
                        scenes={scenes}
                        missing={missing}
                        put={put}
                        open={open.has(thing.id)}
                        setOpen={(on) => flip(thing.id, on)}
                        api={api}
                      />
                      <button
                        type="button"
                        className="btn ghost icon sm doit-out"
                        aria-label={`Take out ${thingName(thing.action, names.labels)}`}
                        title="Take it out"
                        data-keep="out"
                        onClick={() => remove(thing, i)}
                      >
                        <Icon name="x" size="sm" />
                      </button>
                    </li>
                  ))}
                </ol>
              )}
              <span className="sr-only" role="status">
                {rows.said}
              </span>
              <span className="sr-only" role="status">
                {said}
              </span>
              <div className="sw-add">
                <MenuButton
                  label="Add something"
                  heading="Add something"
                  align="left"
                  trigger={
                    <button
                      type="button"
                      className="btn sm"
                      ref={addButton}
                      disabled={full}
                      title={full ? `A part can do ${SHOW_LIMITS.things} things` : undefined}
                    >
                      <Icon name="plus" size="sm" /> Add something
                    </button>
                  }
                  items={addMenu}
                />
                <RuleMenu
                  id={EVERYTHING}
                  label="Everything a rule can do"
                  buttonLabel=""
                  focusKey={EVERYTHING}
                  groups={actionGroups(menu, start, (node) => add(node))}
                  opener={() => addButton.current}
                />
                <span className="small dim">These are the same actions your rules use.</span>
              </div>
              <span className="sr-only" id="re-grip-help">
                Drag by the dots to move it, or focus the dots and use the up and down arrow keys.
              </span>
            </section>
            <section className="sec sw-sec" aria-labelledby="sw-how-long">
              <h2 id="sw-how-long">How long</h2>
              <div className="card setting-list">
                <SettingRow
                  title="Planned length"
                  text="Counts down on your dashboard. Leave it empty for no clock."
                  control={
                    <span
                      className="sw-length"
                      onBlur={() => {
                        if (part.minutes !== null) movedOn.current = false;
                      }}
                    >
                      <NumberBox
                        label="Planned length, in minutes"
                        unit="minutes"
                        min={1}
                        max={SHOW_LIMITS.minutes}
                        allowEmpty
                        value={part.minutes}
                        onCommit={(minutes) => {
                          if (minutes === null && part.movesOn) movedOn.current = true;
                          const movesOn = minutes === null ? { movesOn: false } : movedOn.current ? { movesOn: true } : {};
                          keeper.change(setPart(part.id, { minutes, ...movesOn }), { key: `minutes:${part.id}`, typing: true });
                        }}
                      />
                    </span>
                  }
                />
                <SettingRow
                  toggles
                  title="Move on by itself when the time is up"
                  text={
                    next === null ? (
                      "This is the last part: it waits for End show."
                    ) : part.minutes === null ? (
                      <>{`To ${next.name}. Give it a length first.`}</>
                    ) : (
                      <>{`To ${next.name}. The dashboard offers "Stay here" for the last minute.`}</>
                    )
                  }
                  control={(names) => (
                    <Switch
                      {...names}
                      on={part.movesOn && next !== null}
                      disabled={next === null || part.minutes === null}
                      onChange={(movesOn) => {
                        movedOn.current = false;
                        keeper.change(setPart(part.id, { movesOn }), { key: `movesOn:${part.id}` });
                      }}
                    />
                  )}
                />
              </div>
            </section>
          </div>
          <aside className="ed-side" aria-label="Try it">
            <h2 className="panel-title">Try it</h2>
            <TryPart keeper={keeper} show={show.id} part={part} online={online} />
            <h2 className="panel-title">When the part ends</h2>
            <p className="small muted">
              Nothing is switched back by itself: the next part says what it wants. Something shown "only for a while" goes away as it does in a rule.
            </p>
          </aside>
        </div>
        {picking && animations && (
          <AnimationPicker
            catalogue={animations}
            type={null}
            current={picking.current}
            onClose={() => setPicking(null)}
            onPick={(id) => {
              picking.onPick(id);
              setPicking(null);
            }}
          />
        )}
      </section>
    </EditorContext.Provider>
  );
}
