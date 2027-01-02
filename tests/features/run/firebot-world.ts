/**
 * A made-up Firebot, answering as its v5.67 does (its v1-router.ts). It is only ever read. It is on a port of its own from when ShowSteward
 * starts, in a story that speaks of it, and answers nothing until it is open. What a story gives it is in the Setup file it makes too, as
 * Firebot itself lays that out.
 */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Person } from "./people.js";
import type { World } from "./world.js";

export interface FirebotQuote {
  _id: number;
  text: string;
  originator: string;
  creator: string;
  game: string;
  createdAt: string;
}
interface InAFile {
  id?: string;
  name?: string;
  trigger?: string;
  [more: string]: unknown;
}

const SETUP_FILE = "D:\\Firebot\\Cosy.firebotsetup";
const POINTS = "coins-id";

export class FirebotWorld {
  isOpen = false;
  quotes: FirebotQuote[] = [];
  /** What its Setup file holds. */
  readonly holds = { commands: [] as InAFile[], timers: [] as InAFile[], counters: [] as InAFile[], events: [] as InAFile[], viewerRoles: [] as InAFile[] };
  /** Who has each of its roles, by the role's id. */
  readonly people = new Map<string, Person[]>();
  /** How many points each viewer has. */
  readonly points = new Map<Person, number>();
  /** Everything it was asked, "GET /api/v1/quotes". */
  readonly asked: string[] = [];
  /** More currencies by their ids, and more people with how many they have, as Firebot answers them. */
  currencies: Record<string, InAFile> = {};
  viewers: unknown[] = [];
  private server: Server | null = null;
  constructor(private readonly world: World) {}

  private get currency(): Record<string, InAFile> {
    return { ...(this.points.size > 0 ? { [POINTS]: { id: POINTS, name: "Coins", payout: 5, interval: 5 } } : {}), ...this.currencies };
  }
  /** The Setup file I make in it now: where that is. None, when there is nothing to put in one. */
  async makesASetupFile(): Promise<string | null> {
    const components = { ...this.holds, currencies: Object.values(this.currency) };
    if (Object.values(components).every((list) => list.length === 0)) return null;
    return (await this.world.disk()).write(SETUP_FILE, JSON.stringify({ name: "Cosy", components }));
  }
  /** It is as I left it: nobody asked it to change anything, and the file it made is what it was. */
  async isAsItWas(): Promise<string[]> {
    const disk = await this.world.disk();
    const wrong = this.asked.filter((one) => !one.startsWith("GET "));
    const now = await disk.inside("D:\\Firebot");
    for (const [file, was] of disk.asWritten("D:\\Firebot")) if (!now.get(file)?.equals(was)) wrong.push(`changed ${disk.said(file)}`);
    if (now.size !== disk.asWritten("D:\\Firebot").size) wrong.push("a file more, or less, in its folder");
    return wrong;
  }

  /** What ShowSteward starts with. */
  async instead(): Promise<{ firebotUrl?: string }> {
    if (!this.world.story.some((said) => said.includes("Firebot"))) return {};
    if (!this.server) {
      const server = createServer((req, res) => {
        this.asked.push(`${req.method} ${req.url}`);
        const seen = ({ id, login, name }: Person) => ({ username: login, displayName: name, id });
        const answers: Record<string, unknown> = {
          "/api/v1/currency": this.currency,
          "/api/v1/quotes": this.quotes,
          "/api/v1/viewers/export": [...this.points]
            .map(([who, amount]): unknown => {
              const { id, ...names } = seen(who);
              return { _id: id, ...names, currency: { [POINTS]: { id: POINTS, name: "Coins", amount } } };
            })
            .concat(this.viewers),
          "/api/v1/customRoles": this.holds.viewerRoles.map((role) => ({ ...role, viewers: (this.people.get(role.id!) ?? []).map(seen) })),
        };
        const answer = req.method === "GET" ? answers[req.url ?? ""] : undefined;
        if (!this.isOpen) return void req.socket.destroy();
        res.writeHead(answer === undefined ? 404 : 200, { "content-type": "application/json" }).end(JSON.stringify(answer ?? null));
      });
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      this.world.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
      this.server = server;
    }
    return { firebotUrl: `http://127.0.0.1:${(this.server.address() as AddressInfo).port}/api/v1` };
  }
}
