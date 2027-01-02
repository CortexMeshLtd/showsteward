/**
 * My chat commands, counters and timed messages in a scenario: made, changed and looked at through the Core, by the words their
 * pages have for each setting (steps/shared/commands.ts, counters.ts, timed-messages.ts say what those are).
 */
import { expect } from "vitest";
import { builtinRoute } from "../../../apps/desktop/src/renderer/commands/builtin-format.js";
import { hotkeyWords, parseHotkey } from "../../../packages/protocol/src/index.js";
import type { ActionNode, BuiltinCommandSaveParams, CounterView, RemoteActionId, TimedMessageMessage } from "../../../packages/protocol/src/index.js";
import { pairs, sameChecks, sameSteps, sameTriggers, stepWords, whole, type Row } from "./rules-world.js";
import type { World } from "./world.js";

export type CommandView = Awaited<ReturnType<CommandsWorld["all"]>>[number];
export type CommandInput = Partial<Omit<CommandView, "id" | "uses" | "lastUsed" | "problems">>;
/** What one cell says of a command. */
export interface CommandPart {
  /** What the command's form has. */
  form?: CommandInput;
  /** That, as one of its steps, for a command with more of them than the form can say. */
  step?: ActionNode;
  /** The keys it runs with, or null for none. */
  hotkey?: string | null;
  /** Nothing I set: how it has been used, only to look at. */
  shown?: (command: CommandView) => string;
}
type MakesPart<T> = (world: World, is: string, name: string) => T | Promise<T>;

const inCommands = new Map<string, MakesPart<CommandPart>>();
const inCounters = new Map<string, MakesPart<CounterPart>>();
const inTimers = new Map<string, MakesPart<TimerPart>>();
const saying =
  <T>(all: Map<string, MakesPart<T>>, where: string) =>
  (what: string, make: MakesPart<T>): void => {
    if (all.has(what)) throw new Error(`"${what}" in a ${where} has code twice`);
    all.set(what, make);
  };
/** What a command's table can have, beside all that a rule's can (rules-world.ts): a trigger, a check, a step. */
export const inACommand = saying(inCommands, "command");
export const inACounter = saying(inCounters, "counter");
export const inATimedMessage = saying(inTimers, "timed message");

/** What a table says, cell by cell. An empty one beside "what" is none; in a list of them it says nothing. */
const cells = (rows: Row[]): [string, string][] => rows.flatMap((row) => Object.entries(pairs(row)).filter(([, is]) => "what" in row || is !== ""));
const bare = (name: string): string => name.replace(/^!/, "").toLowerCase();
const listed = (names: string[]): string => names.join(" · ") || "none";
/** Everything said that isn't so there. */
function differs(said: Record<string, unknown>, is: Record<string, unknown>): Record<string, unknown> {
  const wrong = Object.entries(said).filter(([key, want]) => {
    try {
      expect(is[key] ?? null).toEqual(want ?? null);
      return false;
    } catch {
      return true;
    }
  });
  return Object.fromEntries(wrong.map(([key]) => [key, is[key]]));
}

/** The keys a thing runs with: "Ctrl + Shift + B", or null for none. */
async function setHotkey(world: World, action: RemoteActionId, input: object, said: string | null): Promise<void> {
  const found = said === null ? null : parseHotkey(said.replaceAll(" ", ""));
  if (found && !found.ok) throw new Error(`"${said}" can't be a hotkey`);
  await (await world.client()).request("hotkeys.set", { action, input, keys: found?.keys ?? null });
}
async function hotkeyOf(world: World, action: RemoteActionId, target: string): Promise<string | null> {
  const { rows } = await (await world.client()).request("hotkeys.get", {});
  const keys = rows.find((row) => row.action === action && row.input.target === target)?.keys ?? null;
  return keys === null ? null : hotkeyWords(keys, false);
}

interface SaidOfCommand {
  form: CommandInput;
  steps?: ActionNode[];
  hotkey?: string | null;
  shown: { what: string; is: string; of: (command: CommandView) => string }[];
}
/** What is its form's to say in a step of its own, once a command's steps are said one by one. */
const FORM_STEPS = ["reply", "animation", "sound", "soundVolume", "readAloud"] as const;

/** In a group, what I say it has is its own, and no longer the group's: "Use the group's" goes off first. */
const ofItsOwn = (command: CommandView | null, form: CommandInput): CommandInput =>
  command?.group || form.group
    ? {
        ...form,
        ...(form.permission === undefined ? {} : { groupWho: false }),
        ...(form.cooldownSeconds === undefined && form.userCooldownSeconds === undefined ? {} : { groupWait: false }),
      }
    : form;

export class CommandsWorld {
  private readonly left = new Map<string, unknown>();
  private readonly others = new Map<string, { older: CommandView; now: unknown }>();
  constructor(private readonly world: World) {}

  async all() {
    return (await (await this.world.client()).request("commands.list", {})).commands;
  }
  async named(name: string): Promise<CommandView | null> {
    return (await this.all()).find((command) => command.name === bare(name)) ?? null;
  }
  async now(name: string): Promise<CommandView> {
    const command = await this.named(name);
    if (command) return command;
    throw new Error(`There is no command "${name}". There are: ${listed((await this.all()).map((one) => `!${one.name}`))}`);
  }
  /** What is in it, without how it has been used and when it changed. */
  private inIt({ uses: _uses, lastUsed: _last, updated: _when, problems: _problems, ...command }: CommandView): unknown {
    return command;
  }
  /** Whether a story has made it, by the id of its rule. */
  isMine(id: string): boolean {
    return this.left.has(id);
  }
  private async leaves(name: string): Promise<void> {
    const command = await this.named(name);
    if (command) this.left.set(command.id, this.inIt(command));
  }
  /** One of ShowSteward's own, "!title", where I have none of that name myself. */
  async builtIn(name: string) {
    if (await this.named(name)) return null;
    const { commands } = await (await this.world.client()).request("builtinCommands.list", {});
    return commands.find((command) => command.name === bare(name)) ?? null;
  }
  async opensBuiltIn(name: string): Promise<boolean> {
    const command = await this.builtIn(name);
    if (!command) return false;
    if (!this.left.has(command.id)) this.left.set(command.id, command);
    await this.world.windows.goTo("Commands");
    await this.world.windows.show("studio", builtinRoute(command.id));
    return true;
  }

  /** `asSteps`: a reply, a sound and the like are steps in it, as its page has them, and not the fields of the short way to say it. */
  async read(name: string, rows: Row[], asSteps = false): Promise<SaidOfCommand> {
    const { world } = this;
    const said: SaidOfCommand = { form: {}, shown: [] };
    const steps: { step: ActionNode; own: boolean }[] = [];
    const more: Row[] = [];
    for (const [what, is] of cells(rows)) {
      const make = inCommands.get(what);
      if (!make) {
        const { steps: does = [] } = await world.rules.part(what, is);
        if (does.length > 0) steps.push(...does.map((step) => ({ step, own: true })));
        else more.push({ what, is });
        continue;
      }
      const { form, step, hotkey, shown } = await make(world, is, bare(name));
      Object.assign(said.form, form);
      if (step) steps.push({ step, own: false });
      if (hotkey !== undefined) said.hotkey = hotkey;
      if (shown) said.shown.push({ what, is, of: shown });
    }
    const { triggers, checks } = await world.rules.read(more);
    if (triggers) said.form.extraTriggers = triggers;
    if (checks) said.form.extraChecks = checks;
    if (said.form.steps) return { ...said, steps: said.form.steps };
    if (asSteps ? steps.length > 0 : steps.some(({ own }) => own)) {
      // Beside an animation, "Sound" is what is heard with it, as its "Play" step has it.
      const played = steps.find(({ step }) => step.type === "action" && step.action === "overlay.animation")?.step;
      const heard = steps.findIndex(({ step, own }) => !own && step.type === "action" && step.action === "sound.play");
      if (played?.type === "action" && heard >= 0) {
        played.params = { ...played.params, sound: { ...(said.form.sound as object), volume: 1 } };
        steps.splice(heard, 1);
      }
      said.steps = steps.map(({ step }) => step);
      for (const key of FORM_STEPS) delete said.form[key];
    }
    return said;
  }

  /** A command of mine, on and for everyone, with no cooldown but the one the table gives it. One of that name becomes this. */
  async have(name: string, rows: Row[] = []): Promise<void> {
    const client = await this.world.client();
    // As its page sends them.
    const { form, steps, hotkey } = await this.read(name, rows, true);
    const says = steps || form.reply !== undefined || form.animation || form.sound || form.readAloud ? {} : { reply: `This is !${bare(name)}, {user}` };
    const there = await this.named(name);
    const command = await client.request("commands.save", {
      command: {
        ...(there ? { id: there.id } : {}),
        name: bare(name),
        // One in a group has the group's, but for what the table says.
        ...(there?.group ? {} : { permission: "everyone", cooldownSeconds: 0, userCooldownSeconds: 0 }),
        modsSkipCooldown: true,
        enabled: true,
        ...says,
        ...ofItsOwn(there, form),
        ...(steps ? { steps: steps.map(whole) } : {}),
      },
    });
    if (hotkey !== undefined) await setHotkey(this.world, "commands.run", { target: command.id }, hotkey);
    await this.leaves(name);
  }
  /** I make it on its page: what the table doesn't say is as ShowSteward has it there. The answer is what I am told. */
  async make(name: string, rows: Row[] = []): Promise<void> {
    const { form, steps } = await this.read(name, rows, true);
    const does = steps
      ? { steps: steps.map(whole) }
      : form.reply === undefined && !form.animation && !form.sound
        ? { reply: `This is !${bare(name)}, {user}` }
        : {};
    await this.world.does((client) => client.request("commands.save", { command: { name, ...form, ...does } }));
    await this.leaves(name);
  }
  /** I change what the table speaks of, and leave the rest of it as it is. */
  async change(name: string, rows: Row[]): Promise<void> {
    const own = await this.builtIn(name);
    if (own) {
      const changes = await this.ofBuiltIn(name, rows);
      return this.world.does((client) => client.request("builtinCommands.save", { id: own.id, ...changes }));
    }
    const was = await this.now(name);
    const { id, name: is } = was;
    const { form, steps, hotkey } = await this.read(name, rows);
    await this.world.does((client) =>
      client.request("commands.save", { command: { id, name: is, ...ofItsOwn(was, form), ...(steps ? { steps: steps.map(whole) } : {}) } }),
    );
    if (hotkey !== undefined) await setHotkey(this.world, "commands.run", { target: id }, hotkey);
    await this.leaves(name);
  }
  /** What a table says of one of ShowSteward's own, which has fewer settings than mine. */
  private async ofBuiltIn(name: string, rows: Row[]): Promise<Omit<BuiltinCommandSaveParams, "id">> {
    const MARKER = "Also add a stream marker";
    const { form, steps, hotkey, shown } = await this.read(
      name,
      rows.filter(({ what }) => what !== MARKER),
    );
    const { permission: who, cooldownSeconds: waitSeconds, aliases, reply, enabled, ...rest } = form;
    if (Object.keys(rest).length + shown.length > 0 || steps || hotkey !== undefined)
      throw new Error(`"${name}" is built in, and has only some of what the table says`);
    const marker = rows.find(({ what }) => what === MARKER);
    const said = { who, waitSeconds, aliases, reply, enabled, ...(marker ? { alsoMarker: marker.is === "on" } : {}) };
    return Object.fromEntries(Object.entries(said).filter(([, is]) => is !== undefined));
  }
  /** One ShowSteward came with, such as !watchtime. */
  private async cameWithIt(name: string) {
    const { commands } = await (await this.world.client()).request("builtinCommands.list", {});
    return commands.find((command) => command.name === bare(name)) ?? null;
  }
  /** Where both of us have one of a name, a scenario says whose: "my own !clip", "built-in !clip". */
  async isOn(said: string): Promise<boolean> {
    const [, whose, name = said] = /^(my own|built-in) (.+)$/.exec(said) ?? [];
    if (whose === "my own") return (await this.now(name)).enabled;
    return ((whose ? null : await this.named(name)) ?? (await this.cameWithIt(name)) ?? (await this.now(name))).enabled;
  }
  async turn(name: string, enabled: boolean): Promise<void> {
    const own = await this.builtIn(name);
    if (own) return this.world.does((client) => client.request("builtinCommands.save", { id: own.id, enabled }));
    const { id, enabled: was } = await this.now(name);
    if (was === enabled) throw new Error(`The command "${name}" is ${enabled ? "on" : "off"} already`);
    await this.world.does((client) => client.request("commands.setEnabled", { id, enabled }));
    await this.leaves(name);
  }
  async remove(name: string): Promise<void> {
    const { id } = await this.now(name);
    await this.world.does((client) => client.request("commands.remove", { id }));
  }
  /** The "Test" button of its page: a pretend viewer uses it. */
  async test(name: string): Promise<void> {
    const { id } = await this.now(name);
    await this.world.does((client) => client.request("rules.test", { id }));
  }
  /** Another window saves it while mine has it as it was. */
  async changedElsewhere(name: string): Promise<void> {
    const older = await this.now(name);
    await (await this.world.client()).request("commands.save", { command: { id: older.id, name: older.name, reply: "From the other window" } });
    this.others.set(older.id, { older, now: this.inIt(await this.now(name)) });
    await this.world.time.settle();
  }
  /** My window has had it open since before the other changed it, and saves it. */
  async saveOlder(name: string): Promise<void> {
    const { id } = await this.now(name);
    const other = this.others.get(id);
    if (!other) throw new Error(`No other window has changed the command "${name}"`);
    const { reply, name: is, updated } = other.older;
    await this.world.does((client) =>
      client.request("commands.save", { command: { id, name: is, reply: `${reply}, and more` }, ...(updated === undefined ? {} : { readAt: updated }) }),
    );
  }

  /** What the table speaks of is so. Its steps, checks and other triggers are each exactly those said, when any of them are. */
  async has(name: string, rows: Row[]): Promise<void> {
    await this.world.time.settle();
    const own = await this.builtIn(name);
    if (own) return expect(own).toMatchObject(await this.ofBuiltIn(name, rows));
    const command = await this.now(name);
    const { form, steps, hotkey, shown } = await this.read(name, rows);
    const { extraTriggers, extraChecks, price, ...rest } = form;
    const wrong: Record<string, unknown> = differs(rest, { ...command, group: command.group ?? null });
    const kept = command.price?.on ? command.price : null;
    if (price !== undefined && (price?.amount !== kept?.amount || price?.currency !== kept?.currency)) wrong.price = kept;
    if (steps && !sameSteps(steps, command.steps ?? [])) wrong.steps = stepWords(command.steps ?? []);
    if (extraTriggers && !sameTriggers(extraTriggers, command.extraTriggers ?? [])) wrong.triggers = command.extraTriggers ?? [];
    if (extraChecks && !sameChecks(extraChecks, command.extraChecks ?? [])) wrong.checks = command.extraChecks ?? [];
    if (hotkey !== undefined) {
      const is = await hotkeyOf(this.world, "commands.run", command.id);
      if (is !== hotkey) wrong.hotkey = is;
    }
    for (const { what, is, of } of shown) if (of(command) !== is) wrong[what] = of(command);
    if (Object.keys(wrong).length > 0) throw new Error(`The command "${name}" has: ${JSON.stringify(wrong, null, 2)}`);
  }
  async isAsILeftIt(name: string): Promise<void> {
    await this.world.time.settle();
    const own = await this.builtIn(name);
    if (own) return expect(own).toEqual(this.left.get(own.id));
    const command = await this.now(name);
    if (!this.left.has(command.id)) throw new Error(`Nothing before this says how I left the command "${name}"`);
    expect(this.inIt(command)).toEqual(this.left.get(command.id));
  }
  async isAsTheOtherLeftIt(name: string): Promise<void> {
    const command = await this.now(name);
    if (!this.others.has(command.id)) throw new Error(`No other window has changed the command "${name}"`);
    expect(this.inIt(command)).toEqual(this.others.get(command.id)!.now);
  }
}

// ------------------------------------------------------------ counters

type CounterInput = Partial<Pick<CounterView, "label" | "value" | "step" | "min" | "startAt" | "inCompact">> & { chat?: Partial<CounterView["chat"]> };
type Placement = NonNullable<CounterView["onStream"]>;
export interface CounterPart {
  form?: CounterInput;
  /** On stream or not, and how. */
  show?: boolean;
  place?: Partial<Placement>;
  hotkey?: string | null;
  /** A button for it on my web deck, by the words on it. */
  deck?: string;
  shown?: (counter: CounterView) => string;
}

export class CountersWorld {
  constructor(private readonly world: World) {}

  async all(): Promise<CounterView[]> {
    return (await (await this.world.client()).request("counters.list", {})).counters;
  }
  async named(name: string): Promise<CounterView | null> {
    return (await this.all()).find((counter) => counter.name === name) ?? null;
  }
  async now(name: string): Promise<CounterView> {
    const counter = await this.named(name);
    if (counter) return counter;
    throw new Error(`There is no counter "${name}". There are: ${listed((await this.all()).map((one) => one.name))}`);
  }
  private async read(name: string, rows: Row[]) {
    const form: CounterInput = {};
    const place: Partial<Placement> = {};
    const shown: { what: string; is: string; of: (counter: CounterView) => string }[] = [];
    let hotkey: string | null | undefined;
    let deck: string | undefined;
    let show: boolean | undefined;
    for (const [what, is] of cells(rows)) {
      const make = inCounters.get(what);
      if (!make) throw new Error(`Say what "${what}" is in a counter, in steps/<part> (inACounter). There are: ${listed([...inCounters.keys()])}`);
      const part = await make(this.world, is, name);
      Object.assign(form, part.form, form.chat || part.form?.chat ? { chat: { ...form.chat, ...part.form?.chat } } : {});
      Object.assign(place, part.place);
      if (part.show !== undefined) show = part.show;
      else if (part.place) show ??= true;
      if (part.hotkey !== undefined) hotkey = part.hotkey;
      if (part.deck !== undefined) deck = part.deck;
      if (part.shown) shown.push({ what, is, of: part.shown });
    }
    return { form, place, show, hotkey, deck, shown };
  }
  /** What comes after it is there: where it is on stream, its hotkey and its button. */
  private async rest(id: string, { place, show, hotkey, deck }: Awaited<ReturnType<CountersWorld["read"]>>): Promise<void> {
    const client = await this.world.client();
    if (show !== undefined) await client.request("counters.place", { id, show, ...(place as object) });
    if (hotkey !== undefined) await setHotkey(this.world, "counters.add", { target: id }, hotkey);
    if (deck !== undefined) await this.world.decks.phone.has(deck);
  }

  /** A counter of mine, at 0 but for what the table says. One of that name becomes this. */
  async have(name: string, rows: Row[] = []): Promise<void> {
    const client = await this.world.client();
    const said = await this.read(name, rows);
    const { value, ...changes } = said.form;
    let id = (await this.named(name))?.id;
    if (id === undefined) ({ id } = await client.request("counters.create", { name, ...said.form }));
    else {
      await client.request("counters.update", { id, changes });
      if (value !== undefined) await client.request("counters.change", { id, op: "set", value });
    }
    await this.rest(id, said);
    await this.world.time.settle();
  }
  /** I make it on its page. The answer is what I am told. */
  async make(name: string, rows: Row[] = []): Promise<void> {
    const said = await this.read(name, rows);
    await this.world.does((client) => client.request("counters.create", { name, ...said.form }));
    const made = this.world.answered.length === 0 ? await this.named(name) : null;
    if (made) await this.rest(made.id, said);
    await this.world.time.settle();
  }
  /** I change what the table speaks of. */
  async change(name: string, rows: Row[]): Promise<void> {
    const { id } = await this.now(name);
    const said = await this.read(name, rows);
    const { value, ...changes } = said.form;
    if (Object.keys(changes).length > 0) await this.world.does((client) => client.request("counters.update", { id, changes }));
    if (value !== undefined) await this.world.does((client) => client.request("counters.change", { id, op: "set", value }));
    await this.rest(id, said);
    await this.world.time.settle();
  }
  async remove(name: string): Promise<void> {
    const { id } = await this.now(name);
    await this.world.does((client) => client.request("counters.remove", { id }));
  }
  async has(name: string, rows: Row[]): Promise<void> {
    await this.world.time.settle();
    const counter = await this.now(name);
    const { form, place, show, hotkey, shown } = await this.read(name, rows);
    const { chat = {}, ...rest } = form;
    const wrong: Record<string, unknown> = { ...differs(rest, { ...counter }), ...differs(chat, { ...counter.chat }) };
    if (show !== undefined && show !== (counter.onStream !== null)) wrong.show = counter.onStream !== null;
    Object.assign(wrong, differs(place, { ...counter.onStream }));
    if (hotkey !== undefined) {
      const is = await hotkeyOf(this.world, "counters.add", counter.id);
      if (is !== hotkey) wrong.hotkey = is;
    }
    for (const { what, is, of } of shown) if (of(counter) !== is) wrong[what] = of(counter);
    if (Object.keys(wrong).length > 0) throw new Error(`The counter "${name}" has: ${JSON.stringify(wrong, null, 2)}`);
  }
}

// ------------------------------------------------------------ timed messages

export type TimerPart = Partial<Pick<TimedMessageMessage, "messages" | "intervalMinutes" | "minChatLines" | "onlyWhenLive" | "atStreamStart" | "enabled">>;
/** What the page starts a new one with. */
const NEW_TIMER = { intervalMinutes: 20, minChatLines: 15, onlyWhenLive: true, atStreamStart: true, enabled: true };

export class TimersWorld {
  constructor(private readonly world: World) {}

  async all(): Promise<TimedMessageMessage[]> {
    return (await (await this.world.client()).request("commands.list", {})).timedMessages;
  }
  async named(name: string): Promise<TimedMessageMessage | null> {
    return (await this.all()).find((timer) => timer.name === name) ?? null;
  }
  async now(name: string): Promise<TimedMessageMessage> {
    const timer = await this.named(name);
    if (timer) return timer;
    throw new Error(`There is no timed message "${name}". There are: ${listed((await this.all()).map((one) => one.name))}`);
  }
  private async read(name: string, rows: Row[]): Promise<TimerPart> {
    const form: TimerPart = {};
    for (const [what, is] of cells(rows)) {
      const make = inTimers.get(what);
      if (!make) throw new Error(`Say what "${what}" is in a timed message, in steps/<part> (inATimedMessage). There are: ${listed([...inTimers.keys()])}`);
      Object.assign(form, await make(this.world, is, name));
    }
    return form;
  }
  /** One of mine, as the page starts a new one but for what the table says. One of that name becomes this. */
  async have(name: string, rows: Row[] = []): Promise<void> {
    const id = (await this.named(name))?.id;
    const timedMessage = { ...(id === undefined ? {} : { id }), name, messages: [`About ${name}`], ...NEW_TIMER, ...(await this.read(name, rows)) };
    await (await this.world.client()).request("timedMessages.save", { timedMessage });
  }
  /** I make it on its page. The answer is what I am told. */
  async make(name: string, rows: Row[] = []): Promise<void> {
    const timedMessage = { name, messages: [`About ${name}`], ...NEW_TIMER, ...(await this.read(name, rows)) };
    await this.world.does((client) => client.request("timedMessages.save", { timedMessage }));
  }
  async change(name: string, rows: Row[]): Promise<void> {
    const { id, messages } = await this.now(name);
    const said = await this.read(name, rows);
    await this.world.does((client) => client.request("timedMessages.save", { timedMessage: { id, name, messages, ...said } }));
  }
  async remove(name: string): Promise<void> {
    const { id } = await this.now(name);
    await this.world.does((client) => client.request("timedMessages.remove", { id }));
  }
  async turn(name: string, enabled: boolean): Promise<void> {
    const { id } = await this.now(name);
    await this.world.does((client) => client.request("timedMessages.setEnabled", { id, enabled }));
  }
  async has(name: string, rows: Row[]): Promise<void> {
    const wrong = differs({ ...(await this.read(name, rows)) }, { ...(await this.now(name)) });
    if (Object.keys(wrong).length > 0) throw new Error(`The timed message "${name}" has: ${JSON.stringify(wrong, null, 2)}`);
  }
}
