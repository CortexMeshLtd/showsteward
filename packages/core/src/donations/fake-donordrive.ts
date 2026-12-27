/**
 * A fake DonorDrive site for tests, on a free port of 127.0.0.1. It stands in for every charity's site
 * at once: whichever host the streamer typed, the questions come here. The answers have the shapes
 * DonorDrive documents for its public API 1.6 (checked 2026-12-20). It uses nothing of the module's own
 * code, so a wrong idea there is not repeated here (lesson 40).
 */
import { createHash } from "node:crypto";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export interface FakeDonorDriveDonation {
  donationID: string;
  displayName: string | null;
  amount?: number;
  message: string | null;
  createdDateUTC: string;
  isRegFee: boolean;
  /** In the list already. The total can have it first. */
  listed: boolean;
}

export interface FakeDonorDrivePage {
  kind: "participant" | "team";
  id: number;
  /** The short name at the end of its address. */
  alias: string;
  displayName: string;
  eventName: string;
  fundraisingGoal: number;
  raisedBefore: number;
  donations: FakeDonorDriveDonation[];
}

export interface FakeDonorDrive {
  /** What SHOWSTEWARD_DONORDRIVE is set to. */
  readonly url: string;
  pages: FakeDonorDrivePage[];
  addPage(from: Partial<FakeDonorDrivePage> & { displayName: string }): FakeDonorDrivePage;
  /** Adds a donation, made now unless told otherwise. `amount: null`: the donor hides it. */
  donate(
    page: FakeDonorDrivePage,
    from: { name?: string | null; amount?: number | null; message?: string | null; at?: number; listed?: boolean; isRegFee?: boolean },
  ): FakeDonorDriveDonation;
  /** "down": 503. "web-page": a site that is not DonorDrive's. "odd": JSON that is not theirs. */
  answers: "properly" | "down" | "web-page" | "odd";
  /** 429 with this Retry-After (seconds); null: none. */
  slowDown: number | null;
  /** 301 to this address, for everything. */
  movedTo: string | null;
  /** Every request: its path, its status and when. */
  readonly requests: { path: string; status: number; at: number }[];
  stop(): Promise<void>;
}

export async function createFakeDonorDrive(options: { now?: () => number } = {}): Promise<FakeDonorDrive> {
  const now = options.now ?? Date.now;
  let made = 1000;
  /** "2019-10-30T18:01:18.513+0000" */
  const stamp = (at: number): string => new Date(at).toISOString().replace("Z", "+0000");

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const answer = (status: number, body: string, headers: Record<string, string> = {}): void => finish(res, url, status, body, headers);
    const json = (body: unknown): void => {
      const text = JSON.stringify(body);
      const etag = `"${createHash("sha1").update(text).digest("hex")}"`;
      if (req.headers["if-none-match"] === etag) return answer(304, "", { ETag: etag });
      answer(200, text, { "Content-Type": "application/json", ETag: etag });
    };
    if (fake.movedTo !== null) return answer(301, "", { Location: fake.movedTo });
    if (fake.answers === "down") return answer(503, "");
    if (fake.answers === "web-page") return answer(200, "<!doctype html><title>Welcome</title>", { "Content-Type": "text/html" });
    if (fake.answers === "odd") return json({ displayName: "Somebody", followers: 12 });
    if (fake.slowDown !== null) return answer(429, "", { "Retry-After": String(fake.slowDown) });
    const asked = /^\/api\/1\.6\/(participant|team)s\/([^/]+)(\/donations)?$/.exec(url.pathname);
    const page =
      asked &&
      fake.pages.find((p) => p.kind === asked[1] && (String(p.id) === asked[2] || p.alias.toLowerCase() === decodeURIComponent(asked[2]!).toLowerCase()));
    if (!page) return answer(404, JSON.stringify({ status: 404, message: "Not Found" }), { "Content-Type": "application/json" });
    if (!asked[3]) return json(pageRow(page));
    const limit = Math.min(Number(url.searchParams.get("limit") ?? 100), 100);
    const rows = page.donations.filter((d) => d.listed).sort((a, b) => b.createdDateUTC.localeCompare(a.createdDateUTC));
    json(rows.slice(0, limit).map(({ listed: _listed, isRegFee, ...d }) => ({ ...d, donorID: `donor-${d.donationID}`, ...(isRegFee ? { isRegFee } : {}) })));
  });

  function finish(res: ServerResponse, url: URL, status: number, body: string, headers: Record<string, string>): void {
    fake.requests.push({ path: `${url.pathname}${url.search}`, status, at: now() });
    res.writeHead(status, { Date: new Date(now()).toUTCString(), ...headers });
    res.end(body);
  }

  function pageRow(p: FakeDonorDrivePage): Record<string, unknown> {
    const link = `https://www.example-charity.org/index.cfm?fuseaction=donordrive.${p.kind}&${p.kind}ID=${p.id}`;
    return {
      ...(p.kind === "team" ? { teamID: p.id, name: p.displayName } : { participantID: p.id, displayName: p.displayName, streamIsLive: false }),
      eventID: 581,
      eventName: p.eventName,
      fundraisingGoal: p.fundraisingGoal,
      sumDonations: p.raisedBefore + p.donations.reduce((sum, d) => sum + (d.amount ?? 0), 0),
      numDonations: p.donations.length,
      links: { page: link, donate: `${link}#donate` },
      urlAlias: p.alias,
    };
  }

  const fake: FakeDonorDrive = {
    url: "",
    pages: [],
    addPage(from) {
      const id = from.id ?? 19_265 + fake.pages.length;
      const page: FakeDonorDrivePage = {
        kind: "participant",
        id,
        alias: `page-${id}`,
        eventName: "Extra Life 2026",
        fundraisingGoal: 500,
        raisedBefore: 0,
        donations: [],
        ...from,
      };
      fake.pages.push(page);
      return page;
    },
    donate(page, from) {
      const donation: FakeDonorDriveDonation = {
        donationID: `DD${++made}`,
        displayName: from.name === undefined ? "Tin Can Tom" : from.name,
        ...(from.amount === null ? {} : { amount: from.amount ?? 25 }),
        message: from.message ?? null,
        createdDateUTC: stamp(from.at ?? now()),
        isRegFee: from.isRegFee ?? false,
        listed: from.listed ?? true,
      };
      page.donations.push(donation);
      return donation;
    },
    answers: "properly",
    slowDown: null,
    movedTo: null,
    requests: [],
    stop() {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  (fake as { url: string }).url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return fake;
}
