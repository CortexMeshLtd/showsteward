/** The rule editor's first column: what sets a rule off (D-10). */
import type { ReactElement } from "react";
import {
  AD_BREAK_SOON_EVENT,
  AD_WARNING_SECONDS,
  BUILTIN_REWARD_EVENT,
  DONATION_EVENTS,
  isWishlistEvent,
  EVERY_DAY,
  GOAL_REACHED_EVENT,
  isShowEvent,
  POWER_UP_EVENT,
  SHOW_EVENTS,
  SUPPORTER_EVENTS,
  type TimerMode,
  type Trigger,
} from "@showsteward/protocol";
import { Icon, type IconName, Segmented } from "@showsteward/ui";
import { useTopic } from "../bridge.js";
import { newTrigger } from "./rule-form.js";
import {
  AD_EVENTS,
  BUILTIN_CHOICES,
  DRAW_EVENTS,
  eventWords,
  fromChoices,
  GOAL_CHOICES,
  GOAL_EVENTS,
  NEW_TRIGGERS,
  PAID_AGAIN_WORDS,
  PAID_CHOICES,
  POWER_UP_CHOICES,
  timerHelp,
  triggerDetail,
  triggerHelp,
  triggerMenuGroups,
  triggerTitle,
  UPGRADE_CHOICES,
  WATCH_CHOICES,
  WEEK_DAYS,
} from "./rule-words.js";
import { Block, Labelled, type MenuEntry, NumberBox, PermissionNote, RuleMenu, SelectBox, TextBox, useEditor } from "./rule-inputs.js";

// ---------- triggers ----------

const TRIGGER_ICONS: Readonly<Record<string, IconName>> = {
  "twitch.follow": "heart",
  "twitch.sub": "star",
  "twitch.resub": "repeat",
  "twitch.gift.single": "gift",
  "twitch.gift.batch": "gift",
  "twitch.cheer": "zap",
  "twitch.raid": "send",
  "twitch.raid.outgoing": "send",
  "twitch.reward.redeemed": "award",
  "twitch.reward.updated": "award",
  "chat.message": "chat",
  "chat.command": "command",
  "stream.started": "play",
  "stream.ended": "stop",
  "donation.received": "dollar",
  "donation.membership": "star",
  "donation.shop_order": "package",
  "donation.commission": "edit",
  // Decision record 65.
  "donation.chat_gift": "gift",
  // Decision 110.
  "wishlist.gift": "gift",
  "wishlist.chip_in": "gift",
  "wishlist.funded": "gift",
  [SUPPORTER_EVENTS.changed]: "up",
  [SUPPORTER_EVENTS.ended]: "x",
  [SUPPORTER_EVENTS.drawStarted]: "gift",
  [SUPPORTER_EVENTS.drawEnded]: "gift",
  "timer.fired": "clock",
  "manual.fired": "keyboard",
  "twitch.ban": "ban",
  "twitch.ad_break.soon": "megaphone",
  "twitch.ad_break.started": "megaphone",
  "twitch.ad_break.ended": "megaphone",
  "alerts.catch_up": "history",
  "wheel.landed": "repeat",
  // Decision 68.
  "giveaway.opened": "gift",
  "giveaway.entered": "users",
  "giveaway.closed": "lock",
  "giveaway.drawn": "dice",
  "giveaway.accepted": "check",
  "giveaway.cancelled": "x",
  "points.slots_jackpot": "dice",
  "points.big_heist": "users",
  // Decision record 38.
  "twitch.watch_streak": "calendar",
  "twitch.sub.upgraded": "up",
  "twitch.pay_it_forward": "gift",
  "twitch.bits_badge": "award",
  "twitch.mod_anniversary": "shield",
  "twitch.shoutout.received": "megaphone",
  "twitch.channel.updated": "tv",
  "twitch.goal.begin": "flag",
  "twitch.goal.progress": "flag",
  "twitch.goal.end": "flag",
  // S-O16: "Goal reached".
  [GOAL_REACHED_EVENT]: "flag",
  // Gap fixes 2026-12-22 (S-17-builtin).
  [BUILTIN_REWARD_EVENT]: "award",
  [POWER_UP_EVENT]: "zap",
  // Decision record 55: the running order.
  [SHOW_EVENTS.started]: "flag",
  [SHOW_EVENTS.partStarted]: "next",
  [SHOW_EVENTS.ended]: "stop",
};

/** Triggers that have settings of their own, or something to say (decision records 38, 48 and 51). */
const hasMoreFields = (event: string): boolean =>
  fromChoices(event) !== null ||
  DRAW_EVENTS.includes(event) ||
  event === DONATION_EVENTS["chat-gift"] ||
  isWishlistEvent(event) ||
  event === "twitch.channel.updated" ||
  event === "twitch.sub.upgraded" ||
  event === "twitch.shoutout.received" ||
  event === BUILTIN_REWARD_EVENT ||
  event === POWER_UP_EVENT ||
  GOAL_EVENTS.includes(event) ||
  event === GOAL_REACHED_EVENT ||
  AD_EVENTS.includes(event) ||
  isShowEvent(event);
const triggerIcon = (event: string): IconName => TRIGGER_ICONS[event] ?? (event.startsWith("twitch.hype_train") ? "sparkle" : "zap");

const commandWord = (text: string): string => text.trim().replace(/^!/, "").toLowerCase();
const aliasWords = (text: string): string[] =>
  text
    .split(/[\s,]+/)
    .map(commandWord)
    .filter(Boolean);

function TriggerFields({ trigger, index }: { trigger: Trigger; index: number }): ReactElement | null {
  const api = useEditor();
  const set = (next: Trigger): void => api.change((d) => ({ ...d, triggers: d.triggers.map((t, i) => (i === index ? next : t)) }));
  const focus = `t${index}:field`;
  if (trigger.event === "chat.command" && trigger.command) {
    const command = trigger.command;
    return (
      <>
        <Labelled label="Command">
          <TextBox
            label="Command viewers type"
            mono
            placeholder="!hello"
            focusKey={focus}
            value={command.name ? `!${command.name}` : ""}
            tidy={(v) => (commandWord(v) ? `!${commandWord(v)}` : "")}
            onChange={(v) => set({ ...trigger, command: { ...command, name: commandWord(v) } })}
          />
        </Labelled>
        <Labelled label="Also">
          <TextBox
            label="Other names, separated by spaces"
            mono
            placeholder="!hi !hey"
            value={command.aliases.map((a) => `!${a}`).join(" ")}
            tidy={(v) =>
              aliasWords(v)
                .map((a) => `!${a}`)
                .join(" ")
            }
            onChange={(v) => set({ ...trigger, command: { ...command, aliases: aliasWords(v) } })}
          />
        </Labelled>
      </>
    );
  }
  if (trigger.event === "twitch.reward.redeemed" || trigger.event === "twitch.reward.updated") {
    const current = trigger.reward?.id ?? "";
    // Rewards made in ShowSteward first: only those can be marked as done or refunded from a rule.
    const ordered = [...api.rewards.filter((r) => r.madeHere), ...api.rewards.filter((r) => !r.madeHere)];
    const choices = [{ value: "", label: "Any reward" }, ...ordered.map((r) => ({ value: r.id, label: r.madeHere ? r.title : `${r.title} (made on Twitch)` }))];
    if (current && !api.rewards.some((r) => r.id === current))
      choices.push({ value: current, label: api.labels.rewardTitle(current) ?? "A reward Twitch did not list" });
    return (
      <>
        <Labelled label="Reward">
          <SelectBox
            label="Which reward"
            value={current}
            choices={choices}
            focusKey={focus}
            wide
            onChange={(v) => set({ ...trigger, reward: { id: v || null } })}
          />
        </Labelled>
        {api.rewardsNote && <p className="small dim">{api.rewardsNote}</p>}
      </>
    );
  }
  // S-17's "From": payments and what supporters do, from one service only, or any of them. The membership trigger
  // also has "Payments" (decision record 65, S-17-triggers).
  const services = fromChoices(trigger.event, trigger.from);
  if (services) {
    const help =
      trigger.event === DONATION_EVENTS.donation || trigger.event === DONATION_EVENTS["shop-order"] ? null : triggerHelp(trigger.event, trigger.paid);
    const paid = trigger.paid ?? "any";
    return (
      <>
        {trigger.event === DONATION_EVENTS.membership && (
          <Labelled label="Payments">
            <Segmented
              label="Which payments start it"
              className="re-seg"
              value={PAID_CHOICES.findIndex((c) => c.value === paid)}
              options={PAID_CHOICES.map((c) => ({ label: c.label }))}
              onChange={(i) => {
                const next = PAID_CHOICES[i]?.value ?? "any";
                const { paid: _old, ...rest } = trigger;
                set(next === "any" ? rest : { ...rest, paid: next });
              }}
            />
          </Labelled>
        )}
        <Labelled label="From">
          <SelectBox
            label={trigger.event === DONATION_EVENTS.donation ? "Which donation service" : "Which service"}
            focusKey={focus}
            value={trigger.from ?? ""}
            choices={services}
            onChange={(v) => {
              const { from: _old, ...rest } = trigger;
              set(v ? { ...rest, from: v } : rest);
            }}
          />
        </Labelled>
        {help && <p className="small dim">{help}</p>}
      </>
    );
  }
  // Decision record 65: Fourthwall's gifts to chat and its gift draws say what they give, and so do commissions and wishlist gifts (decisions 110 and 111).
  const { event } = trigger;
  if (DRAW_EVENTS.includes(event) || event === DONATION_EVENTS["chat-gift"] || event === DONATION_EVENTS.commission || isWishlistEvent(event))
    return <p className="small dim">{triggerHelp(event)}</p>;
  // Decision record 38: "Watch", "Goal" and "From" (S-17-triggers).
  if (trigger.event === "twitch.channel.updated") {
    const value = trigger.watch ?? "either";
    return (
      <>
        <Labelled label="Watch">
          <Segmented
            label="Watch the title, the category or either"
            className="re-seg"
            value={WATCH_CHOICES.findIndex((c) => c.value === value)}
            options={WATCH_CHOICES.map((c) => ({ label: c.label }))}
            onChange={(i) => {
              const watch = WATCH_CHOICES[i]?.value ?? "either";
              const { watch: _old, ...rest } = trigger;
              set(watch === "either" ? rest : { ...rest, watch });
            }}
          />
        </Labelled>
        <p className="small dim">{triggerHelp(trigger.event)}</p>
      </>
    );
  }
  // S-O16: nothing to set; which goal bars it is for is said under it.
  if (trigger.event === GOAL_REACHED_EVENT) return <p className="small dim">{triggerHelp(trigger.event)}</p>;
  if (GOAL_EVENTS.includes(trigger.event)) {
    return (
      <>
        <Labelled label="Goal">
          <SelectBox
            label="Which goal"
            focusKey={focus}
            value={trigger.goal ?? ""}
            choices={GOAL_CHOICES}
            onChange={(v) => {
              const { goal: _old, ...rest } = trigger;
              set(v ? { ...rest, goal: v as NonNullable<Trigger["goal"]> } : rest);
            }}
          />
        </Labelled>
        <p className="small dim">{triggerHelp(trigger.event)}</p>
        <PermissionNote feature="goals" what="read your creator goals" />
      </>
    );
  }
  // Gap fixes 2026-12-22 (S-17-builtin): like the ad triggers, say when Twitch's permission is missing.
  if (trigger.event === "twitch.shoutout.received") return <PermissionNote feature="shoutouts" what="hear when another channel shouts you out" />;
  if (trigger.event === BUILTIN_REWARD_EVENT || trigger.event === POWER_UP_EVENT) {
    const builtin = trigger.event === BUILTIN_REWARD_EVENT;
    return (
      <>
        <Labelled label="Which">
          <SelectBox
            label={builtin ? "Which of Twitch's own rewards" : "Which Power-up"}
            focusKey={focus}
            wide
            value={(builtin ? trigger.builtin : trigger.powerUp) ?? ""}
            choices={builtin ? BUILTIN_CHOICES : POWER_UP_CHOICES}
            onChange={(v) => {
              const { builtin: _b, powerUp: _p, ...rest } = trigger;
              if (!v) set(rest);
              else if (builtin) set({ ...rest, builtin: v as NonNullable<Trigger["builtin"]> });
              else set({ ...rest, powerUp: v as NonNullable<Trigger["powerUp"]> });
            }}
          />
        </Labelled>
        <p className="small dim">{triggerHelp(trigger.event)}</p>
      </>
    );
  }
  if (trigger.event === "twitch.sub.upgraded") {
    const value = trigger.upgrade ?? "either";
    return (
      <>
        <Labelled label="From">
          <Segmented
            label="Which kind of sub was upgraded"
            className="re-seg"
            value={UPGRADE_CHOICES.findIndex((c) => c.value === value)}
            options={UPGRADE_CHOICES.map((c) => ({ label: c.label }))}
            onChange={(i) => {
              const upgrade = UPGRADE_CHOICES[i]?.value ?? "either";
              const { upgrade: _old, ...rest } = trigger;
              set(upgrade === "either" ? rest : { ...rest, upgrade });
            }}
          />
        </Labelled>
        <p className="small dim">{triggerHelp(trigger.event)}</p>
      </>
    );
  }
  // Decision record 48: how long before the ad, and what each ad trigger needs.
  if (AD_EVENTS.includes(trigger.event)) {
    const help = triggerHelp(trigger.event);
    return (
      <>
        {trigger.event === AD_BREAK_SOON_EVENT && (
          <Labelled label="Start">
            <NumberBox
              label="How many seconds before the ad"
              unit="seconds before"
              min={AD_WARNING_SECONDS.min}
              max={AD_WARNING_SECONDS.max}
              focusKey={focus}
              value={trigger.before ?? AD_WARNING_SECONDS.start}
              onCommit={(n) => n !== null && set({ ...trigger, before: n })}
            />
          </Labelled>
        )}
        {help && <p className="small dim">{help}</p>}
        <PermissionNote feature="ads" what="see when your ads are" />
      </>
    );
  }
  if (trigger.event === "timer.fired" && trigger.timer) return <TimerFields trigger={trigger} set={set} focus={focus} />;
  if (isShowEvent(trigger.event)) return <ShowTriggerFields trigger={trigger} set={set} focus={focus} />;
  return null;
}

/**
 * Decision record 55 (S-17): which show of the running order, and for "A part of the show starts" which part of it.
 * Any, until one is picked. A show or part deleted since stays chosen, and says so, until another is picked.
 */
function ShowTriggerFields({ trigger, set, focus }: { trigger: Trigger; set: (next: Trigger) => void; focus: string }): ReactElement {
  const shows = useTopic("shows.state")?.shows.map((e) => e.show) ?? [];
  const show = shows.find((s) => s.id === trigger.show);
  const showChoices = [
    { value: "", label: "Any show" },
    ...shows.map((s) => ({ value: s.id, label: s.name })),
    ...(trigger.show && !show ? [{ value: trigger.show, label: "A deleted show" }] : []),
  ];
  const partChoices = show
    ? [
        { value: "", label: "Any part" },
        ...show.parts.map((p, i) => ({ value: p.id, label: `${i + 1}. ${p.name}` })),
        ...(trigger.part && !show.parts.some((p) => p.id === trigger.part) ? [{ value: trigger.part, label: "A part taken out of the show" }] : []),
      ]
    : null;
  const help = triggerHelp(trigger.event);
  return (
    <>
      <Labelled label="Show">
        <SelectBox
          label="Which show"
          focusKey={focus}
          wide
          value={trigger.show ?? ""}
          choices={showChoices}
          onChange={(v) => {
            const { show: _s, part: _p, ...rest } = trigger;
            set(v ? { ...rest, show: v } : rest);
          }}
        />
      </Labelled>
      {trigger.event === SHOW_EVENTS.partStarted && partChoices && (
        <Labelled label="Part">
          <SelectBox
            label="Which part"
            focusKey={`${focus}:part`}
            wide
            value={trigger.part ?? ""}
            choices={partChoices}
            onChange={(v) => {
              const { part: _p, ...rest } = trigger;
              set(v ? { ...rest, part: v } : rest);
            }}
          />
        </Labelled>
      )}
      {help && <p className="small dim">{help}</p>}
    </>
  );
}

/** S-17-timers: Runs every so many minutes, at a time of day on chosen days, or once. */
const RUNS: readonly { mode: "every" | TimerMode; label: string }[] = [
  { mode: "every", label: "Every" },
  { mode: "daily", label: "At a time of day" },
  { mode: "once", label: "Once" },
];

/** Today as YYYY-MM-DD on this PC's clock. */
function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function TimerFields({ trigger, set, focus }: { trigger: Trigger; set: (next: Trigger) => void; focus: string }): ReactElement {
  const timer = trigger.timer!;
  const mode = timer.mode ?? "every";
  const put = (next: Partial<NonNullable<Trigger["timer"]>>): void => set({ ...trigger, timer: { ...timer, ...next } });
  const choose = (i: number): void => {
    const next = RUNS[i]?.mode ?? "every";
    const { mode: _m, time: _t, days: _d, date: _a, ...plain } = timer;
    if (next === "every") set({ ...trigger, timer: plain });
    else if (next === "daily")
      set({ ...trigger, timer: { ...plain, atStreamStart: false, mode: "daily", time: timer.time ?? "19:00", days: timer.days ?? [...EVERY_DAY] } });
    else set({ ...trigger, timer: { ...plain, atStreamStart: false, mode: "once", time: timer.time ?? "19:00", date: timer.date ?? today() } });
  };
  const days = new Set(timer.days ?? EVERY_DAY);
  const flip = (day: number): void => {
    const next = new Set(days);
    if (next.has(day)) next.delete(day);
    else next.add(day);
    // At least one day: the last one can't be turned off.
    if (next.size > 0) put({ days: [...next].sort((a, b) => a - b) });
  };
  return (
    <>
      <Labelled label="Runs">
        <Segmented
          label="When the timer runs"
          className="re-seg"
          value={RUNS.findIndex((r) => r.mode === mode)}
          options={RUNS.map((r) => ({ label: r.label }))}
          onChange={choose}
        />
      </Labelled>
      {mode === "every" && (
        <>
          <Labelled label="Every">
            <NumberBox
              label="Runs every, in minutes"
              unit="min"
              min={1}
              max={1440}
              focusKey={focus}
              value={Math.round(timer.intervalSeconds / 60)}
              onCommit={(n) => n !== null && set({ ...trigger, timer: { ...timer, intervalSeconds: n * 60 } })}
            />
          </Labelled>
          <label className="check">
            <input
              className="box"
              type="checkbox"
              checked={timer.atStreamStart}
              onChange={(e) => set({ ...trigger, timer: { ...timer, atStreamStart: e.currentTarget.checked } })}
            />
            <span>Also when the stream starts</span>
          </label>
        </>
      )}
      {mode === "once" && (
        <Labelled label="On">
          <input
            className="input re-date"
            type="date"
            aria-label="On what date"
            value={timer.date ?? ""}
            onChange={(e) => e.currentTarget.value && put({ date: e.currentTarget.value })}
          />
        </Labelled>
      )}
      {mode !== "every" && (
        <Labelled label="At">
          <input
            className="input num re-time"
            type="time"
            aria-label="At what time"
            data-re-focus={focus}
            value={timer.time ?? ""}
            onChange={(e) => e.currentTarget.value && put({ time: e.currentTarget.value })}
          />
        </Labelled>
      )}
      {mode === "daily" && (
        <Labelled label="On">
          <div className="seg re-days" role="group" aria-label="Which days">
            {WEEK_DAYS.map((d) => (
              <button
                key={d.day}
                type="button"
                className={days.has(d.day) ? "on" : undefined}
                aria-pressed={days.has(d.day)}
                aria-label={d.long}
                onClick={() => flip(d.day)}
              >
                {d.short}
              </button>
            ))}
          </div>
        </Labelled>
      )}
      <p className={`small ${mode === "once" && timerHelp(timer).startsWith("That time") ? "re-warn" : "dim"}`}>{timerHelp(timer)}</p>
    </>
  );
}

export function TriggersColumn(): ReactElement {
  const api = useEditor();
  const { triggers } = api.draft;
  const full = triggers.length >= api.limits.maxTriggers;
  const hasTimer = triggers.some((t) => t.event === "timer.fired");
  const add = (event: string, paid?: "again"): void => {
    const index = triggers.length;
    api.change((d) => ({ ...d, triggers: [...d.triggers, paid ? { ...newTrigger(event), paid } : newTrigger(event)] }));
    const opens =
      event === "chat.command" ||
      event === "twitch.reward.redeemed" ||
      event === "twitch.reward.updated" ||
      event === "timer.fired" ||
      event === AD_BREAK_SOON_EVENT;
    if (opens || hasMoreFields(event)) api.setOpen(`t${index}`, true);
    api.focusLater(opens ? `t${index}:field` : `t${index}:head`);
    api.announce(`Trigger added: ${paid ? PAID_AGAIN_WORDS : eventWords(event, api.labels)}.`);
  };
  const remove = (index: number): void => {
    api.change((d) => ({ ...d, triggers: d.triggers.filter((_, i) => i !== index) }));
    for (let i = index; i < triggers.length; i++) api.setOpen(`t${i}`, api.isOpen(`t${i + 1}`));
    api.focusLater(triggers.length > 1 ? `t${Math.min(index, triggers.length - 2)}:head` : "add-trigger");
    api.announce("Trigger removed.");
  };
  const entries = (list: typeof api.events): MenuEntry[] =>
    list.flatMap((e) => {
      const entry: MenuEntry = {
        label: eventWords(e.type, api.labels),
        icon: triggerIcon(e.type),
        onSelect: () => add(e.type),
        ...(e.type === "timer.fired" && hasTimer ? { unavailable: "This rule already has a timer." } : {}),
        // Decision record 38: "New" until used once.
        ...(NEW_TRIGGERS.has(e.type) ? { newKey: `trigger:${e.type}` } : {}),
      };
      // Decision record 65: the membership trigger with "Paid again" chosen, as an entry of its own.
      if (e.type !== DONATION_EVENTS.membership) return [entry];
      return [entry, { label: PAID_AGAIN_WORDS, icon: "repeat", onSelect: () => add(e.type, "again"), newKey: "trigger:donation.membership:again" }];
    });
  return (
    <section className="rule-col re-col" aria-labelledby="re-triggers">
      {/* The mock-up's heading (decision 62, commands-rule-editor): what more than one means, and Add at its end. */}
      <div className="row re-col-head">
        <Icon name="zap" size="sm" />
        <h2 id="re-triggers" className="re-col-title">
          Triggers
        </h2>
        <span className="small dim truncate re-col-sub">any of these starts it</span>
        <span className="spacer" />
        <RuleMenu
          id="trigger"
          label="Add a trigger"
          buttonLabel="Add"
          focusKey="add-trigger"
          disabled={full}
          disabledWhy={`A rule can have at most ${api.limits.maxTriggers} triggers.`}
          groups={triggerMenuGroups(api.events).map((g) => ({ heading: g.heading, column: g.column, entries: entries(g.events) }))}
        />
      </div>
      {triggers.length === 0 && <p className="small muted re-empty">No trigger yet. Add one to say when this rule runs.</p>}
      {triggers.map((t, i) => {
        const fields = <TriggerFields trigger={t} index={i} />;
        const hasFields =
          t.event === "chat.command" ||
          t.event === "twitch.reward.redeemed" ||
          t.event === "twitch.reward.updated" ||
          t.event === "timer.fired" ||
          hasMoreFields(t.event);
        return (
          <Block
            key={i}
            blockKey={`t${i}`}
            icon={triggerIcon(t.event)}
            title={triggerTitle(t, api.labels)}
            detail={triggerDetail(t, api.labels)}
            fields={hasFields ? fields : null}
            removeLabel={`Remove the trigger ${triggerTitle(t, api.labels)}`}
            onRemove={() => remove(i)}
          />
        );
      })}
    </section>
  );
}
