/**
 * Patrons and members (decision record 65): who ShowSteward has heard of on Patreon and Fourthwall, the
 * viewers the streamer linked to them by hand (D-09), the role a linked viewer has while they pay, the
 * "Recent events" notes that are not payments, and what each connection is (the account, the campaign or
 * shop, and its webhook).
 *
 * All of it is in one settings area, "supporters", which holds supporters' and viewers' names: never
 * exported and left out of support bundles. Keys and sign-ins are in the secret store, never here.
 *
 * - A link is made only by hand. While the supporter pays, the viewer has the service's role
 *   (SUPPORTER_ROLE_NAMES), made the first time it is needed, or the streamer's own role of that name.
 * - When the supporter stops paying the role is taken off. When their membership ends the link goes too.
 * - Disconnecting the service forgets its supporters and links, and takes the roles off.
 */
import {
  SUPPORTER_PROVIDERS,
  SUPPORTER_ROLE_NAMES,
  oneLine,
  regularWhoSchema,
  supporterNoteSchema,
  type DonationOutcome,
  type RegularWho,
  type RegularsResult,
  type Supporter,
  type SupporterNote,
  type SupporterProviderId,
} from "@showsteward/protocol";
import type { Logger } from "../ports/index.js";
import { defineArea, type Settings } from "../settings/index.js";

/** Supporters kept for each service: the most recent. */
const MOST_PEOPLE = 500;
const MOST_NOTES = 20;

export interface SupporterRow {
  id: string;
  /** Their own name on the service, even when hidden on stream: this list is only on the streamer's screen. "" when the service hid it. */
  name: string;
  tier: string;
  paying: boolean;
  lastAt: number;
  /** Patreon: the date of the last charge that went through, to tell a new payment from a repeat; "" once they have left. Fourthwall: "". */
  charge: string;
  /** What they pay, in the service's smallest unit, to tell moving up from moving down. 0: not known. */
  cents: number;
  viewer: RegularWho | null;
  /** Their membership is over. Somebody who isn't paying and hasn't left has a payment that failed. */
  ended: boolean;
}

export interface SupporterConnection {
  /** Who signed in, by the service's id, and a name to show. */
  account: { id: string; name: string };
  /** The campaign or shop: its id and name. */
  pageId: string;
  page: string;
  /** The webhook ShowSteward made; "" while it is being made. */
  webhookId: string;
  /** The campaign's or shop's currency, when known. */
  currency: string;
}

export interface SupporterBook {
  people: SupporterRow[];
  notes: SupporterNote[];
  /** The role given to linked viewers, once made or found. */
  roleId: string | null;
  connection: SupporterConnection | null;
}

export type SupportersSettings = Record<SupporterProviderId, SupporterBook>;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");
const emptyBook = (): SupporterBook => ({ people: [], notes: [], roleId: null, connection: null });

function parseRow(v: unknown): SupporterRow | null {
  if (!isObject(v) || typeof v.id !== "string" || v.id === "") return null;
  const viewer = regularWhoSchema.safeParse(v.viewer).data ?? null;
  // Up to beta.10 it wasn't kept, and whoever had left still had their last charge: back again, they would be taken for a renewal.
  const ended = typeof v.ended === "boolean" ? v.ended : v.paying !== true;
  return {
    id: v.id.slice(0, 200),
    name: str(v.name, 100),
    tier: str(v.tier, 100),
    paying: v.paying === true,
    lastAt: typeof v.lastAt === "number" && Number.isSafeInteger(v.lastAt) && v.lastAt >= 0 ? v.lastAt : 0,
    charge: ended ? "" : str(v.charge, 64),
    cents: typeof v.cents === "number" && Number.isSafeInteger(v.cents) && v.cents >= 0 ? v.cents : 0,
    viewer,
    ended,
  };
}

function parseConnection(v: unknown): SupporterConnection | null {
  if (!isObject(v) || !isObject(v.account) || typeof v.account.id !== "string" || v.account.id === "") return null;
  return {
    account: { id: v.account.id.slice(0, 200), name: str(v.account.name, 200) },
    pageId: str(v.pageId, 200),
    page: str(v.page, 300),
    webhookId: str(v.webhookId, 200),
    currency: /^[A-Z]{3}$/.test(str(v.currency, 3)) ? str(v.currency, 3) : "",
  };
}

function parseBook(v: unknown): SupporterBook {
  if (!isObject(v)) return emptyBook();
  return {
    people: (Array.isArray(v.people) ? v.people : [])
      .map(parseRow)
      .filter((r) => r !== null)
      .slice(0, MOST_PEOPLE),
    notes: (Array.isArray(v.notes) ? v.notes : [])
      .map((n) => supporterNoteSchema.safeParse(n).data ?? null)
      .filter((n) => n !== null)
      .slice(0, MOST_NOTES),
    roleId: typeof v.roleId === "string" && /^[a-z0-9-]{1,40}$/.test(v.roleId) ? v.roleId : null,
    connection: parseConnection(v.connection),
  };
}

export const supportersArea = defineArea<SupportersSettings>({
  name: "supporters",
  version: 1,
  defaults: { patreon: emptyBook(), fourthwall: emptyBook() },
  parse(data) {
    if (!isObject(data)) throw new Error("the supporters must be an object");
    return { patreon: parseBook(data.patreon), fourthwall: parseBook(data.fourthwall) };
  },
});

/** What supporters need from the regulars (regulars.ts). */
export interface SupporterRoles {
  roles(): readonly { id: string; name: string }[];
  saveRole(role: { name: string; colour: "orange" | "purple" }): Promise<RegularsResult>;
  giveRole(who: RegularWho, role: string, has: boolean): Promise<RegularsResult>;
}

/** What a payment or a change said about one supporter. */
export interface HeardSupporter {
  id: string;
  /** null: the service hid it. */
  name: string | null;
  tier: string;
  paying: boolean;
  at: number;
  charge?: string;
  cents?: number;
  /** Their membership is over: the link goes, and the role. */
  ended?: boolean;
}

export interface Supporters {
  /** The row as it was before this; null when they are new. */
  get(provider: SupporterProviderId, id: string): SupporterRow | null;
  heard(provider: SupporterProviderId, heard: HeardSupporter): Promise<void>;
  note(provider: SupporterProviderId, note: Omit<SupporterNote, "id">): Promise<void>;
  notes(provider: SupporterProviderId): SupporterNote[];
  linked(provider: SupporterProviderId): number;
  list(): Supporter[];
  link(provider: SupporterProviderId, id: string, who: RegularWho | null): Promise<DonationOutcome>;
  connection(provider: SupporterProviderId): SupporterConnection | null;
  setConnection(provider: SupporterProviderId, connection: SupporterConnection | null): Promise<void>;
  /** Disconnected: its supporters, links, notes and connection are forgotten, and the roles taken off. */
  forget(provider: SupporterProviderId): Promise<void>;
  subscribe(listener: () => void): () => void;
}

const ROLE_COLOUR: Readonly<Record<SupporterProviderId, "orange" | "purple">> = { patreon: "orange", fourthwall: "purple" };
const sameName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

export function createSupporters(deps: { settings: Settings; roles: SupporterRoles; logger: Logger; newId: () => string }): Supporters {
  const log = deps.logger.child("supporters");
  const book = (provider: SupporterProviderId): SupporterBook => deps.settings.get(supportersArea)[provider];
  const listeners = new Set<() => void>();
  const tell = (): void => {
    for (const listener of [...listeners]) listener();
  };

  function update(provider: SupporterProviderId, change: (book: SupporterBook) => SupporterBook): Promise<void> {
    return deps.settings.update(supportersArea, (all) => ({ ...all, [provider]: change(all[provider]) })).then(tell);
  }

  /** The role's id, made or found the first time; null when it can't be. */
  async function roleOf(provider: SupporterProviderId): Promise<string | null> {
    const roles = deps.roles.roles();
    const kept = book(provider).roleId;
    if (kept && roles.some((r) => r.id === kept)) return kept;
    const name = SUPPORTER_ROLE_NAMES[provider];
    let id = roles.find((r) => sameName(r.name, name))?.id ?? null;
    if (!id) {
      const made = await deps.roles.saveRole({ name, colour: ROLE_COLOUR[provider] });
      id = made.ok && made.role ? made.role.id : null;
    }
    if (id && id !== kept) await update(provider, (b) => ({ ...b, roleId: id }));
    return id;
  }

  /** Gives or takes the role; a failure is only noted, as nothing else depends on it. */
  async function setRole(provider: SupporterProviderId, who: RegularWho, has: boolean): Promise<string | null> {
    const role = has ? await roleOf(provider) : book(provider).roleId;
    if (!role) return has ? "ShowSteward couldn't make the role for it. Try again." : null;
    const done = await deps.roles.giveRole(who, role, has);
    if (!done.ok) {
      log.warn("a supporter's role could not be changed", { provider, has });
      return done.reason;
    }
    return null;
  }

  return {
    get: (provider, id) => book(provider).people.find((p) => p.id === id) ?? null,

    async heard(provider, heard) {
      const was = book(provider).people.find((p) => p.id === heard.id) ?? null;
      const viewer = heard.ended ? null : (was?.viewer ?? null);
      const row: SupporterRow = {
        id: heard.id.slice(0, 200),
        name: (heard.name ?? was?.name ?? "").slice(0, 100),
        tier: heard.tier.slice(0, 100) || (was?.tier ?? ""),
        paying: heard.paying && !heard.ended,
        lastAt: heard.at,
        charge: heard.charge ?? was?.charge ?? "",
        cents: heard.cents ?? was?.cents ?? 0,
        viewer,
        // Told again of somebody who has left: they still have.
        ended: heard.ended === true || (was?.ended === true && !heard.paying),
      };
      await update(provider, (b) => ({ ...b, people: [row, ...b.people.filter((p) => p.id !== row.id)].slice(0, MOST_PEOPLE) }));
      // The role follows paying; a link that has gone takes it with it.
      if (was?.viewer && (heard.ended || was.paying !== row.paying)) await setRole(provider, was.viewer, row.paying);
    },

    async note(provider, note) {
      const kept: SupporterNote = { ...note, id: deps.newId().slice(0, 64), text: oneLine(note.text).slice(0, 300) };
      await update(provider, (b) => ({ ...b, notes: [kept, ...b.notes].slice(0, MOST_NOTES) }));
    },

    notes: (provider) => book(provider).notes,
    linked: (provider) => book(provider).people.filter((p) => p.viewer !== null).length,

    list() {
      return SUPPORTER_PROVIDERS.flatMap((provider) =>
        book(provider).people.map((p) => ({ provider, id: p.id, name: p.name, tier: p.tier, paying: p.paying, lastAt: p.lastAt, viewer: p.viewer })),
      );
    },

    async link(provider, id, who) {
      const row = book(provider).people.find((p) => p.id === id);
      if (!row) return { ok: false, message: "ShowSteward no longer has that supporter. They may have left, or the service was disconnected." };
      // One supporter per viewer on each service: a viewer linked elsewhere is moved.
      const before = book(provider).people.filter((p) => p.viewer !== null && (p.id === id || (who !== null && p.viewer.id === who.id)));
      try {
        await update(provider, (b) => ({
          ...b,
          people: b.people.map((p) => (p.id === id ? { ...p, viewer: who } : who !== null && p.viewer?.id === who.id ? { ...p, viewer: null } : p)),
        }));
      } catch {
        return { ok: false, message: "ShowSteward couldn't save that on this computer. Try again." };
      }
      for (const old of before) if (old.viewer && old.viewer.id !== who?.id) await setRole(provider, old.viewer, false);
      if (who !== null) {
        const problem = await setRole(provider, who, row.paying);
        if (problem) return { ok: false, message: `Linked, but the role wasn't given: ${problem}`.slice(0, 400) };
      }
      return { ok: true };
    },

    connection: (provider) => book(provider).connection,
    setConnection: (provider, connection) => update(provider, (b) => ({ ...b, connection })),

    async forget(provider) {
      const linked = book(provider).people.filter((p) => p.viewer !== null && p.paying);
      await update(provider, (b) => ({ ...emptyBook(), roleId: b.roleId }));
      for (const p of linked) if (p.viewer) await setRole(provider, p.viewer, false);
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
