/**
 * My AI assistant, as its app on this computer: ShowSteward's own bridge, which such an app starts as a command, with the key I
 * made for it. What it asks goes over that to the scenario's own ShowSteward. No assistant's settings on this computer are used.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { PassThrough } from "node:stream";
import { endpointUrl } from "../../../packages/core/src/mcp-bridge/endpoint.js";
import { holdPresence, type Presence } from "../../../packages/core/src/mcp-bridge/presence.js";
import { runRelay } from "../../../packages/core/src/mcp-bridge/relay.js";
import {
  ASSISTANT_GROUPS,
  ASSISTANT_GROUP_INFO,
  assistantTool,
  type Assistant,
  type AssistantActivity,
  type AssistantApproval,
  type AssistantGroup,
  type AssistantsState,
} from "../../../packages/protocol/src/index.js";
import { askCalled, givenBy, type Ask } from "./assistant-asks.js";
import type { World } from "./world.js";

export const MY_ASSISTANT = "My assistant";
const VERSION = "2026-07-28";

interface Answer {
  id?: number;
  error?: { message: string };
  result?: { content?: { type: string; text: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean };
}
/** Its app, open: what it sends goes in at one end, and what it is told comes out. */
interface App {
  send: (message: unknown) => void;
  close: () => void;
}

/** "Look", "Control the stream": what each is called on the page. */
export function groupCalled(label: string): AssistantGroup {
  const found = ASSISTANT_GROUP_INFO.find((group) => group.label === label);
  if (!found) throw new Error(`An assistant can't be let "${label}". There are: ${ASSISTANT_GROUP_INFO.map((group) => group.label).join(" · ")}`);
  return found.key;
}

export class AssistantWorld {
  private app: App | null = null;
  private asked = 0;
  private readonly answers = new Map<number, Answer>();
  private last: Answer | null = null;
  private lastAsk: Ask | null = null;
  /** Looks again whenever it is told something. */
  private heard = new Set<() => void>();
  constructor(private readonly world: World) {}

  async state(): Promise<AssistantsState> {
    return (await this.world.client()).request("assistants.get", {});
  }
  /** Mine: the only one, or the one that goes by that name. */
  async mine(name = MY_ASSISTANT): Promise<Assistant> {
    const { assistants } = await this.state();
    const found = assistants.find((one) => one.name === name) ?? (assistants.length === 1 && name === MY_ASSISTANT ? assistants[0] : undefined);
    if (!found) throw new Error(`There is no assistant "${name}". There are: ${assistants.map((one) => one.name).join(" · ") || "none"}`);
    return found;
  }

  /** I have connected it, and its app is open. With no word of what it may do, it may do all there is. */
  async isConnected(may: readonly AssistantGroup[] = ASSISTANT_GROUPS): Promise<void> {
    const { world } = this;
    const { assistants, enabled } = await this.state();
    // The first is mine, whatever I call it.
    const there = assistants[0];
    if (!enabled) await world.puts((client) => client.request("assistants.setEnabled", { enabled: true }));
    if (there) await world.puts((client) => client.request("assistants.update", { id: there.id, groups: [...may] }));
    else {
      const made = await world.puts((client) => client.request("assistants.add", { name: MY_ASSISTANT, kind: "other", groups: [...may] }));
      await this.opens(made.key);
    }
    if (there && !this.app) await this.reopens();
    if (!(await this.mine()).connected) throw new Error("My assistant isn't connected");
  }
  /** Does this while it may not do what is in this group. */
  async without(group: AssistantGroup, does: () => Promise<unknown>): Promise<void> {
    const { id, groups } = await this.mine();
    const may = (now: AssistantGroup[]): Promise<unknown> => this.world.puts((client) => client.request("assistants.update", { id, groups: now }));
    await may(groups.filter((one) => one !== group));
    await does();
    await may([...groups]);
  }
  /** The key I made for it, which stays in its app's settings. */
  private key: string | null = null;
  /** I open its app, which I set up before if no story has. */
  async reopens(): Promise<void> {
    if (this.key === null) {
      const { world } = this;
      await world.puts((client) => client.request("assistants.setEnabled", { enabled: true }));
      const groups = [...ASSISTANT_GROUPS];
      this.key = (await world.puts((client) => client.request("assistants.add", { name: MY_ASSISTANT, kind: "other", groups }))).key;
    }
    await this.opens(this.key);
  }
  /** Its app is opened, with this key in its settings. */
  async opens(key: string): Promise<void> {
    this.app?.close();
    this.key = key;
    const data = path.join(await this.world.dir(), "data");
    const endpoint = (): Promise<string | null> => endpointUrl(data, (file) => readFile(file, "utf8"));
    const input = new PassThrough();
    const output = new PassThrough();
    const log = (): void => undefined;
    output.on("data", (lines: Buffer) => {
      for (const line of lines.toString("utf8").split("\n").filter(Boolean)) this.hears(JSON.parse(line) as Answer);
    });
    const presence: Presence = holdPresence({ key, endpoint, fetch, log });
    void runRelay({ input, output, log, key, endpoint, fetch });
    const app: App = {
      send: (message) => void input.write(`${JSON.stringify(message)}\n`),
      close: () => {
        presence.stop();
        input.end();
      },
    };
    this.app = app;
    this.world.after(() => app.close());
    await this.world.time.settle();
  }
  /** I close its app: ShowSteward still knows it. */
  async closes(): Promise<void> {
    this.app?.close();
    this.app = null;
    await this.world.time.settle();
  }
  get isOpen(): boolean {
    return this.app !== null;
  }

  private hears(answer: Answer): void {
    if (answer.id !== undefined) this.answers.set(answer.id, answer);
    this.last = answer;
    for (const look of [...this.heard]) look();
  }
  /** Something it asks after this: done with once it is answered, or once I am asked about it. */
  private async until(isSo: () => boolean): Promise<{ done: Promise<void> }> {
    // With ShowSteward closed there is nobody to ask me, and to look must not start it.
    const client = this.world.isRunning ? await this.world.client() : null;
    const known = new Set((await this.approvals()).map(({ id }) => id));
    // In a thing of its own: what is waited for here is only that it looks.
    const done = new Promise<void>((resolve) => {
      const over = (): void => {
        this.heard.delete(look);
        stops();
        resolve();
      };
      const look = (): void => {
        if (isSo()) over();
      };
      const stops =
        client?.subscribe("assistants.state", ({ approvals }) => {
          if (approvals.some(({ id }) => !known.has(id))) over();
        }) ?? ((): void => undefined);
      this.heard.add(look);
    });
    return { done };
  }
  /** It asks ShowSteward for this, in the way its app does. */
  private send(method: string, params: Record<string, unknown>): number {
    if (!this.app) throw new Error("My assistant isn't connected: say so first");
    const id = ++this.asked;
    this.last = null;
    const _meta = { "io.modelcontextprotocol/protocolVersion": VERSION, "io.modelcontextprotocol/clientCapabilities": {} };
    this.app.send({ jsonrpc: "2.0", id, method, params: { ...params, _meta } });
    return id;
  }
  async calls(ask: Ask): Promise<void> {
    const { world } = this;
    this.lastAsk = ask;
    const id = this.asked + 1;
    const { done } = await this.until(() => this.answers.has(id));
    this.send("tools/call", { name: ask.tool, arguments: ask.args });
    await world.time.during(done, 50);
    await world.time.settle();
    if (!ask.next) return;
    if (!this.answers.has(id)) throw new Error("I am asked about the first of these: say each by itself");
    this.gets();
    await this.calls(await ask.next());
  }
  async asks(words: string, rows: Record<string, string>[] = []): Promise<void> {
    await this.calls(await askCalled(this.world, words, rows));
  }
  /** The names of what it can do, as it is told them. */
  async canDo(): Promise<string[]> {
    const id = this.asked + 1;
    const { done } = await this.until(() => this.answers.has(id));
    this.send("tools/list", {});
    await this.world.time.during(done, 50);
    const { tools = [] } = (this.answers.get(id)?.result ?? {}) as { tools?: { name: string }[] };
    return tools.map(({ name }) => assistantTool(name)?.title ?? name);
  }
  /** Whether what it asked for last is done. */
  async isDone(): Promise<boolean> {
    if (!this.lastAsk) throw new Error("My assistant has asked for nothing");
    const { isDone, tool } = this.lastAsk;
    // To read something is all done with its answer.
    if (!isDone && assistantTool(tool)!.readOnly) return this.last?.result?.structuredContent !== undefined && !this.last.result.isError;
    if (!isDone) throw new Error(`Say how to see that "${tool}" is done, beside what it is asked with (isDone, run/assistant-asks.ts)`);
    await this.world.time.settle();
    return isDone();
  }

  /** What it is told: the answer to what it asked last, in words. */
  told(): string[] {
    const { last } = this;
    if (!last) return [];
    return last.error ? [last.error.message] : (last.result?.content ?? []).map(({ text }) => text);
  }
  /** What it gets: the answer itself. */
  gets(): Record<string, unknown> {
    const { last } = this;
    const got = last?.result?.structuredContent;
    if (!got || last.result?.isError) throw new Error(`My assistant gets nothing. It is told: ${this.told().join("\n  ") || "nothing yet"}`);
    return got;
  }

  /** The same in the words the scenarios have for it. */
  getsInWords(): Record<string, string>[] {
    return givenBy(this.lastAsk!.tool, this.gets());
  }

  // ------------------------------------------------------------ what I am asked, and what it has done

  async approvals(): Promise<AssistantApproval[]> {
    // Only what is there already: to look must not start ShowSteward.
    return this.world.isRunning ? (await this.state()).approvals : [];
  }
  /** My answer, and all that comes of it: done, or the next thing I am asked. */
  async answer({ id }: AssistantApproval, allow: boolean): Promise<unknown> {
    const before = this.answers.size;
    const { done } = await this.until(() => this.answers.size > before);
    const said = await (await this.world.client()).request("assistants.answer", { approval: id, allow });
    // Unless it has gone on by itself, and there is nothing it waits for.
    if (this.asked > before) await done;
    return said;
  }
  async activity(): Promise<AssistantActivity[]> {
    return (await this.state()).activity;
  }
}
