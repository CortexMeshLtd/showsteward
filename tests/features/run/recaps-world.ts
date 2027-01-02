/** What my streams leave behind on Twitch, the past streams and the markers in them, and who chats while they run. */
import type { HttpResponse } from "../../../packages/core/src/ports/index.js";
import { personCalled } from "./people.js";
import type { World } from "./world.js";

/** The recording Twitch makes of a stream, or of one part of it after a drop. */
export interface PastStream {
  id: string;
  startedAt: number;
}
const MINUTE = 60_000;

export class RecapsWorld {
  /** "Store past broadcasts" on Twitch. */
  keepsPastStreams = true;
  readonly pastStreams: PastStream[] = [];
  readonly markers: { note: string; at: number }[] = [];
  private readonly deleted = new Set<string>();

  constructor(private readonly world: World) {
    const { twitch, stats } = world;
    const answer = (status: number, body: unknown): HttpResponse => ({
      status,
      headers: { "content-type": "application/json", "ratelimit-remaining": "700" },
      body: JSON.stringify(body),
    });
    twitch.route("GET /helix/videos", (_req, { searchParams: query }) => {
      const id = query.get("id");
      const there = this.pastStreams.filter((one) => !this.deleted.has(one.id) && (id === null || one.id === id));
      if (id !== null && there.length === 0) return answer(404, { error: "Not Found", status: 404, message: "The video was not found." });
      const rows = there.map(({ id: its, startedAt }) => ({ id: its, type: "archive", created_at: new Date(startedAt).toISOString() }));
      return answer(200, { data: rows.reverse(), pagination: {} });
    });
    twitch.route("POST /helix/streams/markers", (req) => {
      if (!stats.state.stream || !this.keepsPastStreams)
        return answer(404, { error: "Not Found", status: 404, message: "The broadcaster is not streaming live, or has no recording of it." });
      const { description = "" } = JSON.parse(req.body || "{}") as { description?: string };
      const at = world.time.now();
      this.markers.push({ note: description, at });
      const position = Math.floor((at - Date.parse(stats.state.stream.startedAt)) / 1_000);
      return answer(200, {
        data: [{ id: String(this.markers.length), created_at: new Date(at).toISOString(), description, position_seconds: position }],
      });
    });
  }

  /** My stream began: Twitch records it from here. */
  streamBegan(startedAt: number): void {
    if (this.keepsPastStreams) this.pastStreams.push({ id: String(2_300_000_001 + this.pastStreams.length), startedAt });
  }
  /** Twitch deletes them after a while, or I do. */
  deletes(...past: PastStream[]): void {
    for (const { id } of past) this.deleted.add(id);
  }

  private crowd = 0;
  /** So many people say something each minute from now on: some of those who say something else too. */
  chatsEachMinute(people: number): void {
    const again = this.crowd > 0;
    this.crowd = people;
    if (!again) this.chatter();
  }
  private chatter(): void {
    for (let i = 1; i <= this.crowd; i++) this.world.onTwitch.isSaying(personCalled(`viewer_${i}`), `Hello again ${this.world.time.now()}`);
    this.world.time.schedule(() => this.chatter(), MINUTE);
  }
}
