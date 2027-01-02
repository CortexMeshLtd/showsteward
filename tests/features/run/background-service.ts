/**
 * The way from the windows to ShowSteward's background service (the Core), which a scenario can cut and give back. The windows' own
 * client goes over it, so what a page says meanwhile, and how it finds its way back, is the app's.
 */
import net from "node:net";
import { expect } from "vitest";
import { createIpcClient, createStreamChannel, type IpcChannel } from "../../../packages/core/src/ipc/index.js";
import { readIpcKey } from "../../../packages/core/src/ipc/key.js";
import { proveCore } from "../../../packages/core/src/ipc/proof.js";
import { patient } from "../../../packages/core/src/ports/testing.js";
import { silentLogger } from "../../../packages/core/src/ports/index.js";
import { appContract, IPC_MAX_MESSAGE_BYTES } from "../../../packages/protocol/src/index.js";
import type { Client, World } from "./world.js";

/** How long the windows wait for an answer (ipc/client.ts). */
const GIVES_UP_MS = 10_000;

export class BackgroundService {
  private away = false;
  /** A busy computer: it is there, and nothing that asks it gets through to it yet. */
  private slow: { isOver: Promise<void>; ends(): void } | null = null;
  private now: IpcChannel | null = null;
  /** How long it takes over whatever a page has it keep. */
  savesIn = 0;

  /** What a page is answered with in place of what ShowSteward has: what no story could bring about, by the question's name. */
  readonly instead = new Map<string, (asked: never) => unknown>();

  /** What is asked of it while it is frozen: it holds the line, and says nothing. */
  private held: Set<() => void> | null = null;

  constructor(private readonly world: World) {}

  /** Whether what the windows ask it now is answered, by itself and at once. */
  get answers(): boolean {
    return !this.away && !this.slow && !this.held;
  }

  /** What the windows ask it with: theirs to close. */
  async client(): Promise<Client> {
    const { core } = await this.world.core();
    const client = createIpcClient({ contract: appContract, endpoint: core.endpoint, connect: (endpoint) => this.connect(endpoint, core.keyFile), ...patient });
    const request = client.request.bind(client);
    // It gives up on what isn't answered in time, by the scenario's clock, and what it gave up on is never sent.
    client.request = (method, params, options) => {
      const instead = this.instead.get(method);
      if (instead && !this.away) return Promise.resolve(instead(params as never) as never);
      const ask = () => request(method, params, this.away ? { ...options, timeoutMs: options?.timeoutMs ?? GIVES_UP_MS } : options);
      const { held } = this;
      if (!held) return ask();
      return new Promise<void>((resolve, reject) => {
        const stop = this.world.time.schedule(() => {
          held.delete(goesOn);
          reject(new Error("No answer in time"));
        }, options?.timeoutMs ?? GIVES_UP_MS);
        const goesOn = (): void => (stop(), resolve());
        held.add(goesOn);
      }).then(ask);
    };
    return client;
  }
  private async connect(endpoint: string, keyFile: string): Promise<IpcChannel> {
    await this.slow?.isOver;
    if (this.away) throw new Error("The background service is away");
    const socket = net.createConnection(endpoint);
    await new Promise((resolve, reject) => socket.once("connect", resolve).once("error", reject));
    const channel = proveCore(createStreamChannel(socket, { maxBytes: IPC_MAX_MESSAGE_BYTES }), {
      key: () => readIpcKey(keyFile),
      endpoint,
      logger: silentLogger,
    });
    this.now = channel;
    return {
      ...channel,
      send: (text) => {
        if (this.savesIn === 0 || !/"method":"[^"]*\.(set|save)/.test(text)) return channel.send(text);
        this.world.time.schedule(() => void channel.send(text), this.savesIn);
        return true;
      },
    };
  }
  get isFrozen(): boolean {
    return this.held !== null;
  }
  /** It is there, and answers nothing. */
  freezes(): void {
    this.held ??= new Set();
  }
  answersAgain(): void {
    const held = this.held ?? new Set();
    this.held = null;
    for (const goesOn of held) goesOn();
  }
  async goes(): Promise<void> {
    this.away = true;
    this.now?.close(true);
    await this.world.moment();
  }
  isSlow(): void {
    let ends = (): void => undefined;
    const isOver = new Promise<void>((resolve) => (ends = resolve));
    this.slow = { isOver, ends };
    this.world.after(() => Promise.resolve(ends()));
  }
  async isBack(): Promise<void> {
    this.away = false;
    this.slow?.ends();
    this.slow = null;
    const cut = this.now;
    // The windows look for it every 5 seconds at the most.
    await this.world.time.advance(6_000);
    // The way itself is a real one, and may take longer on a busy computer than the pretend seconds do.
    if (cut) await this.world.time.sees(() => expect(this.now === cut).toBe(false), 250, 5_000);
    await this.world.moment();
  }
}
