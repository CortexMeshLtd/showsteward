/**
 * Test support only: a pretend Home Assistant on 127.0.0.1 (research 19). Never used by the app itself.
 *
 * - Signing in, as Home Assistant's auth API and source describe it, worked out here (lesson 126): /auth/authorize
 *   checks the client_id and the return address (the same host as the client_id, or named in a
 *   `<link rel="redirect_uri">` in the first 10 KB of the client_id's page, where a loopback http address may take
 *   any port only with an S256 challenge), then the pretend user signs in at once and the browser is sent back with
 *   the code and the state. /auth/token trades the code (with the PKCE verifier) for an access token and a refresh
 *   token, and a refresh token for a new access token, which is refused after its 30 minutes (a session opened with it
 *   goes on); /auth/revoke ends a refresh token and its sessions. The
 *   client_id's page is read from site/ (the website as it will be served), since nothing here goes online.
 * - The WebSocket API at /api/websocket: `auth_required` with its version, `auth` with an access token it gave →
 *   `auth_ok` or `auth_invalid`, ping and pong, get_config, auth/current_user, get_states, get_services, the entity,
 *   device and area registries (the area list can be made to fail), and call_service.
 * - It keeps its own lights, a fan, scenes and scripts, and works out what an action does to them itself:
 *   light.turn_on and turn_off change the lights, scene.create with snapshot_entities notes how they are, and turning
 *   that scene on puts them back. restart() forgets those snapshots, as Home Assistant does.
 * - serveAlso() answers at a second address too, as one Home Assistant at a new address.
 * - With `certificate`, it speaks https with a self-signed certificate (test-certs.ts), as a Home Assistant at home
 *   with one of its own does; useCertificate() answers with another from then on, as after a new one is made (HA5-1).
 */
import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { createServer as createHttpsServer, type Server as HttpsServer } from "node:https";
import { WebSocketServer, type WebSocket } from "ws";
import { PRETEND_HA_CERTS } from "./test-certs.js";

export interface FakeHaLight {
  id: string;
  name: string;
  on: boolean;
  /** 0 to 100. */
  brightness: number;
  rgb: [number, number, number] | null;
  kelvin: number | null;
}

/** An action called, as it arrived. */
export interface FakeHaCall {
  service: string;
  data: Record<string, unknown>;
  target: Record<string, unknown> | null;
}

/** A sign-in as the pretend Home Assistant noted it. */
export interface FakeHaSignIn {
  clientId: string;
  refresh: string;
  /** Every access token made from it, those that have run out too. */
  access: string[];
}

/** One time something was asked with a sign-in, let in or not. */
export interface FakeHaAsk {
  /** When it arrived (`now`). */
  at: number;
  /** A code or a refresh token sent to /auth/token, or an access token sent over a WebSocket. */
  with: "code" | "refresh token" | "access token";
}

export interface FakeHomeAssistant {
  /** Starts it on 127.0.0.1 and gives its address, "http://127.0.0.1:<port>". */
  serve(): Promise<string>;
  /** The same Home Assistant at a second address. */
  serveAlso(): Promise<string>;
  readonly url: string;
  readonly version: string;
  /** The pretend user who signs in on its page. Null: nobody finishes signing in (the page just waits). */
  user: string | null;
  /** Fails config/area_registry/list. Any signed-in user may read it on a real one; this checks the fallback. */
  areasRefused: boolean;
  /** True: every session is closed and new ones are refused at once. */
  down: boolean;
  /** Ends every session, as a restart of Home Assistant does. */
  dropSessions(): void;
  /** A restart: every session ends, and the scenes made with scene.create are gone. */
  restart(): void;
  /** Every sign-in still good. */
  signIns(): FakeHaSignIn[];
  /** When each access token was given for a refresh token (`now`), oldest first: not the one a sign-in starts with. */
  renewedAt(): number[];
  /** Every time a code, a refresh token or an access token was sent to it, refused ones too, oldest first. */
  asked(): FakeHaAsk[];
  /** Ends every sign-in, as 90 days unused or removing it under Profile › Security do, and their sessions. */
  endSignIns(): void;
  /** Every sign-in ends when nothing has used it for this long, as Home Assistant's own do after 90 days. */
  unusedFor: number | null;
  /** Set by hand, on a switch or in its own app. */
  sets(id: string, to: Partial<Pick<FakeHaLight, "on" | "brightness" | "rgb" | "kelvin">>): void;
  /** The names of its areas, with the lights in each. */
  areas(): { name: string; lights: string[] }[];
  /** A new light, in no area; and a new area, with nothing in it. */
  addLight(name: string): void;
  addArea(name: string): void;
  /** What it answers every action with from now on, in place of doing it; null: it does them. */
  refuses: string | null;
  /** Every address /auth/authorize was asked for, oldest first. */
  authorizeAsked(): string[];
  /** Sessions signed in now. */
  sessions(): number;
  /** Every action called, oldest first. */
  calls(): FakeHaCall[];
  /** The command types it was sent, oldest first ("get_states", "call_service"). */
  received(): string[];
  lights(): FakeHaLight[];
  light(id: string): FakeHaLight;
  /** The fan's state: on, and its speed in per cent. */
  fan(): { on: boolean; percentage: number };
  /** Snapshot scenes made with scene.create that are still there. */
  snapshots(): string[];
  /** One served over https: answers with another of the pretend certificates from now on, as after a new one is made. */
  useCertificate(certificate: HaCert): void;
  /** The SHA-256 fingerprint of the certificate it answers with now; null over plain http. */
  readonly fingerprint: string | null;
  close(): Promise<void>;
}

/** The pretend certificates (test-certs.ts), by name. */
export type PretendHaCert = keyof typeof PRETEND_HA_CERTS;
/** One of those, or a certificate of the test's own. */
export type HaCert = PretendHaCert | { cert: string; key: string; fingerprint?: string };
const certOf = (one: HaCert): { cert: string; key: string; fingerprint?: string } => (typeof one === "string" ? PRETEND_HA_CERTS[one] : one);

/** How long an access token lasts, as Home Assistant says in `expires_in`. */
const ACCESS_SECONDS = 1800;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : null);
const list = (v: unknown): string[] => (typeof v === "string" ? [v] : Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

const AREAS = [
  { area_id: "office", name: "Office" },
  { area_id: "living_room", name: "Living room" },
  { area_id: "hallway", name: "Hallway" },
];

const SERVICES = {
  light: {
    turn_on: {
      name: "Turn on",
      description: "Turns on one or more lights and adjusts their properties.",
      target: { entity: [{ domain: ["light"] }] },
      fields: {
        transition: { name: "Transition", selector: { number: { min: 0, max: 300, unit_of_measurement: "seconds" } } },
        brightness_pct: { name: "Brightness", selector: { number: { min: 0, max: 100, unit_of_measurement: "%" } } },
        flash: {
          name: "Flash",
          selector: {
            select: {
              options: [
                { value: "short", label: "Short" },
                { value: "long", label: "Long" },
              ],
            },
          },
        },
        rgb_color: { name: "Colour", selector: { color_rgb: {} } },
      },
    },
    turn_off: { name: "Turn off", description: "Turns off one or more lights.", target: { entity: [{ domain: ["light"] }] }, fields: {} },
  },
  fan: {
    turn_on: {
      name: "Turn on",
      description: "Turns the fan on.",
      target: { entity: [{ domain: ["fan"] }] },
      fields: {
        percentage: { name: "Percentage", description: "Speed of the fan, 0 to 100", selector: { number: { min: 0, max: 100, unit_of_measurement: "%" } } },
        preset_mode: { name: "Preset mode", required: false, selector: { select: { options: ["auto", "sleep"] } } },
      },
    },
    turn_off: { name: "Turn off", description: "Turns the fan off.", target: { entity: [{ domain: ["fan"] }] }, fields: {} },
  },
  scene: {
    turn_on: { name: "Activate", description: "Activates a scene.", target: { entity: [{ domain: ["scene"] }] }, fields: {} },
    create: { name: "Create", description: "Creates a new scene.", fields: { scene_id: { name: "Scene ID", required: true, selector: { text: {} } } } },
    delete: { name: "Delete", description: "Deletes a dynamically created scene.", target: { entity: [{ domain: ["scene"] }] }, fields: {} },
  },
  script: { turn_on: { name: "Turn on", description: "Runs a script.", target: { entity: [{ domain: ["script"] }] }, fields: {} } },
};

export interface FakeHomeAssistantOptions {
  /** What the time is (ms), for when things arrived and when codes and access tokens run out: a test's pretend clock. Default the real one. */
  now?: () => number;
  version?: string;
  name?: string;
  /** The pretend user (default "Sam"). */
  user?: string | null;
  /** Reads a client_id's page; default: ShowSteward's website as in site/ (sitePage). */
  clientPage?: (clientId: string) => Promise<string | null>;
  /** Served over https with this self-signed certificate (test-certs.ts), as a Home Assistant at home with its own. */
  certificate?: HaCert;
}

/** https://showsteward.com/<path>/ as site/<path>/index.html in this repository: the website as it will be served. */
export async function sitePage(clientId: string): Promise<string | null> {
  let url: URL;
  try {
    url = new URL(clientId);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.host !== "showsteward.com" || url.pathname.includes("..")) return null;
  const file = new URL(`../../../../site${url.pathname.endsWith("/") ? `${url.pathname}index.html` : url.pathname}`, import.meta.url);
  return readFile(file, "utf8").catch(() => null);
}

/** Its own reading of the IndieAuth rule, not ShowSteward's (lesson 40): link tags in the first 10 KB, read with URL(). */
function linkedReturns(html: string, base: string): string[] {
  const out: string[] = [];
  for (const tag of html.slice(0, 10_240).match(/<link\b[^>]*>/gi) ?? []) {
    const rel = /\brel\s*=\s*["']?([^"'\s>]+)/i.exec(tag)?.[1];
    const href = /\bhref\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1];
    if (rel?.toLowerCase() === "redirect_uri" && href !== undefined) {
      try {
        out.push(new URL(href, base).href);
      } catch {
        // Not an address.
      }
    }
  }
  return out;
}

/** A loopback http address with its port taken out, or null for any other. */
function withoutLoopbackPort(address: string): string | null {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" || !["127.0.0.1", "[::1]", "localhost"].includes(url.hostname) || url.username || url.hash || url.port === "0") return null;
  url.port = "";
  return url.href;
}

export function createFakeHomeAssistant(options: FakeHomeAssistantOptions = {}): FakeHomeAssistant {
  const version = options.version ?? "2026.12.1";
  const locationName = options.name ?? "Home";
  const lights = new Map<string, FakeHaLight & { area: string | null; device: string | null; colour: boolean }>([
    [
      "light.office_lamp",
      { id: "light.office_lamp", name: "Office lamp", on: false, brightness: 0, rgb: null, kelvin: 2700, area: "office", device: null, colour: true },
    ],
    [
      "light.desk_strip",
      { id: "light.desk_strip", name: "Desk strip", on: true, brightness: 50, rgb: [255, 255, 255], kelvin: null, area: "office", device: null, colour: true },
    ],
    // Its area comes from its device, as since Core 2026.9 (research 19).
    [
      "light.hall_light",
      { id: "light.hall_light", name: "Hall light", on: true, brightness: 100, rgb: null, kelvin: 4000, area: null, device: "dev_hall", colour: false },
    ],
  ]);
  const fan = { on: false, percentage: 0 };
  const snapshots = new Map<string, Map<string, FakeHaLight>>();
  /** The fan as each snapshot scene noted it, when it was in one. */
  const fanSnapshots = new Map<string, { on: boolean; percentage: number }>();
  const scenes = [
    { id: "scene.party", name: "Party" },
    { id: "scene.stream_mode", name: "Stream mode" },
    { id: "scene.movie", name: "Movie" },
  ];
  const scripts = [
    { id: "script.start_the_show", name: "Start the show" },
    { id: "script.wind_down", name: "Wind down" },
  ];
  const calls: FakeHaCall[] = [];
  const received: string[] = [];
  const open = new Map<WebSocket, string>();
  const servers: Server[] = [];
  let wss: WebSocketServer | null = null;
  let url = "";
  /** https with a self-signed certificate (test-certs.ts), as a Home Assistant at home with its own; null: plain http. */
  let certificate: HaCert | null = options.certificate ?? null;
  let down = false;
  const clientPage = options.clientPage ?? sitePage;
  /** Codes waiting to be traded: who for, the challenge, and when they end (10 minutes, as Home Assistant). */
  const codes = new Map<string, { clientId: string; challenge: string | null; endsAt: number }>();
  /** By refresh token: who for, and each access token with when it runs out. */
  const signIns = new Map<string, { clientId: string; access: Map<string, number>; usedAt: number }>();
  const authorizeAsked: string[] = [];
  const renewedAt: number[] = [];
  const asked: FakeHaAsk[] = [];
  const areas = AREAS.map((area) => ({ ...area }));
  const now = options.now ?? Date.now;
  const token = (): string => randomBytes(32).toString("hex");
  const accessGood = (access: string): boolean => [...signIns.values()].some((sign) => (sign.access.get(access) ?? 0) > now());

  const plain = (l: FakeHaLight): FakeHaLight => ({ id: l.id, name: l.name, on: l.on, brightness: l.brightness, rgb: l.rgb, kelvin: l.kelvin });

  function states(): Obj[] {
    const out: Obj[] = [];
    for (const l of lights.values())
      out.push({
        entity_id: l.id,
        state: l.on ? "on" : "off",
        attributes: {
          friendly_name: l.name,
          supported_color_modes: l.colour ? ["rgb", "color_temp"] : ["color_temp"],
          brightness: l.on ? Math.round((l.brightness / 100) * 255) : null,
          rgb_color: l.on ? l.rgb : null,
          color_temp_kelvin: l.on ? l.kelvin : null,
        },
      });
    out.push({ entity_id: "fan.desk_fan", state: fan.on ? "on" : "off", attributes: { friendly_name: "Desk fan", percentage: fan.percentage } });
    out.push({ entity_id: "switch.ring_light", state: "off", attributes: { friendly_name: "Ring light" } });
    out.push({ entity_id: "sensor.office_temperature", state: "21.5", attributes: { friendly_name: "Office temperature", unit_of_measurement: "°C" } });
    for (const s of scenes) out.push({ entity_id: s.id, state: "unknown", attributes: { friendly_name: s.name } });
    for (const id of snapshots.keys()) out.push({ entity_id: id, state: "unknown", attributes: { friendly_name: id.slice("scene.".length) } });
    for (const s of scripts) out.push({ entity_id: s.id, state: "off", attributes: { friendly_name: s.name } });
    return out;
  }

  /** The lights a target names: entity ids, or every light in an area. */
  function targetLights(target: Obj | null, data: Obj): (FakeHaLight & { area: string | null; device: string | null })[] {
    const ids = new Set([...list(target?.entity_id), ...list(data.entity_id)]);
    for (const area of [...list(target?.area_id), ...list(data.area_id)])
      for (const l of lights.values()) if ((l.area ?? (l.device === "dev_hall" ? "hallway" : null)) === area) ids.add(l.id);
    return [...ids].map((id) => lights.get(id)).filter((l) => l !== undefined);
  }

  /**
   * Does the action; gives an error message when Home Assistant would refuse it. An entity that isn't there is
   * skipped with no error, as Home Assistant does (helpers/service.py logs it and carries on).
   */
  function act(service: string, data: Obj, target: Obj | null): string | null {
    switch (service) {
      case "light.turn_on":
        for (const l of targetLights(target, data)) {
          if (data.flash !== undefined) continue; // a flash blinks and ends as it was
          // As Home Assistant's light docs say: brightness 0, or brightness_pct 0, turns the light off.
          if (data.brightness_pct === 0 || data.brightness === 0) {
            l.on = false;
            continue;
          }
          l.on = true;
          if (typeof data.brightness_pct === "number") l.brightness = data.brightness_pct;
          else if (typeof data.brightness === "number") l.brightness = Math.max(1, Math.round((data.brightness / 255) * 100));
          else if (l.brightness === 0) l.brightness = 100;
          if (Array.isArray(data.rgb_color)) {
            l.rgb = data.rgb_color as [number, number, number];
            l.kelvin = null;
          }
          if (typeof data.color_temp_kelvin === "number") {
            l.kelvin = data.color_temp_kelvin;
            l.rgb = null;
          }
        }
        return null;
      case "light.turn_off":
        for (const l of targetLights(target, data)) l.on = false;
        return null;
      case "fan.turn_on":
        if (!list(target?.entity_id).includes("fan.desk_fan")) return null;
        fan.on = true;
        if (typeof data.percentage === "number") fan.percentage = data.percentage;
        return null;
      case "fan.turn_off":
        fan.on = false;
        return null;
      case "scene.create": {
        const id = typeof data.scene_id === "string" ? data.scene_id : "";
        if (!/^[a-z0-9_]+$/.test(id)) return "Invalid scene_id";
        const kept = new Map<string, FakeHaLight>();
        let fanWas: { on: boolean; percentage: number } | null = null;
        for (const e of list(data.snapshot_entities)) {
          if (e === "fan.desk_fan") {
            fanWas = { ...fan };
            continue;
          }
          const l = lights.get(e);
          if (!l) return `Entity ID ${e} is an invalid entity ID`;
          kept.set(e, plain(l));
        }
        snapshots.set(`scene.${id}`, kept);
        if (fanWas) fanSnapshots.set(`scene.${id}`, fanWas);
        else fanSnapshots.delete(`scene.${id}`);
        return null;
      }
      case "scene.turn_on":
        for (const id of list(target?.entity_id)) {
          const kept = snapshots.get(id);
          if (kept) {
            for (const [e, was] of kept) {
              const l = lights.get(e)!;
              Object.assign(l, { on: was.on, brightness: was.brightness, rgb: was.rgb, kelvin: was.kelvin });
            }
            const fanWas = fanSnapshots.get(id);
            if (fanWas) Object.assign(fan, fanWas);
          }
        }
        return null;
      case "scene.delete":
        for (const id of list(target?.entity_id)) {
          fanSnapshots.delete(id);
          if (!snapshots.delete(id) && scenes.some((s) => s.id === id)) return `The scene ${id} wasn't made with scene.create`;
        }
        return null;
      case "script.turn_on":
        return null;
      default:
        return `Action ${service} not found.`;
    }
  }

  function answer(ws: WebSocket, message: Obj): void {
    const id = message.id;
    const reply = (payload: Obj): void => ws.send(JSON.stringify({ id, ...payload }));
    const ok = (result: unknown): void => reply({ type: "result", success: true, result });
    const no = (code: string, text: string): void => reply({ type: "result", success: false, error: { code, message: text } });
    const type = typeof message.type === "string" ? message.type : "";
    received.push(type);
    switch (type) {
      case "ping":
        return reply({ type: "pong" });
      case "get_config":
        return ok({ location_name: locationName, version, unit_system: {} });
      case "auth/current_user":
        return ok({
          id: "user-1",
          name: fake.user ?? "Sam",
          is_owner: true,
          is_admin: true,
          credentials: [{ auth_provider_type: "homeassistant", auth_provider_id: null }],
          mfa_modules: [],
        });
      case "get_states":
        return ok(states());
      case "get_services":
        return ok(SERVICES);
      case "config/entity_registry/list_for_display":
        return ok({
          entity_categories: {},
          entities: [...lights.values()].map((l) => ({ ei: l.id, en: l.name, ...(l.area ? { ai: l.area } : {}), ...(l.device ? { di: l.device } : {}) })),
        });
      case "config/device_registry/list":
        return ok([{ id: "dev_hall", area_id: "hallway", name: "Hall bulb" }]);
      case "config/area_registry/list":
        return fake.areasRefused ? no("unauthorized", "Unauthorized") : ok(areas);
      case "call_service": {
        const domain = typeof message.domain === "string" ? message.domain : "";
        const service = `${domain}.${typeof message.service === "string" ? message.service : ""}`;
        const data = obj(message.service_data) ?? {};
        const target = obj(message.target);
        calls.push({ service, data, target });
        const problem = fake.refuses ?? act(service, data, target);
        return problem === null
          ? ok({ context: { id: "fake" }, response: null })
          : no(problem.includes("not found") ? "not_found" : "home_assistant_error", problem);
      }
      default:
        return no("unknown_command", "Unknown command.");
    }
  }

  const send = (res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void => {
    res.writeHead(status, { "Content-Type": "application/json", ...headers }).end(JSON.stringify(body));
  };

  async function formOf(req: IncomingMessage): Promise<URLSearchParams> {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    return new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
  }

  /** Whether Home Assistant would send the browser back to `returnTo` for `clientId` (indieauth.verify_redirect_uri). */
  async function returnAllowed(clientId: string, returnTo: string, s256: boolean): Promise<boolean> {
    let client: URL;
    let back: URL;
    try {
      client = new URL(clientId);
      back = new URL(returnTo);
    } catch {
      return false;
    }
    if (client.protocol !== "http:" && client.protocol !== "https:") return false;
    if (client.protocol === back.protocol && client.host === back.host) return true;
    const html = await clientPage(clientId);
    if (html === null) return false;
    const listed = linkedReturns(html, clientId);
    if (listed.includes(back.href)) return true;
    // RFC 8252: a loopback http address may take any port, only with an S256 challenge (Home Assistant 2026.10.1).
    const bare = withoutLoopbackPort(back.href);
    return s256 && bare !== null && listed.some((l) => withoutLoopbackPort(l) === bare);
  }

  async function authorize(req: IncomingMessage, res: ServerResponse, address: URL): Promise<void> {
    authorizeAsked.push(address.href);
    const q = address.searchParams;
    const clientId = q.get("client_id") ?? "";
    const returnTo = q.get("redirect_uri") ?? "";
    const challenge = q.get("code_challenge");
    const method = q.get("code_challenge_method");
    if (q.get("response_type") !== "code" || (challenge !== null && method !== "S256") || (challenge === null && method !== null))
      return void res.writeHead(400, { "Content-Type": "text/plain" }).end("Invalid request");
    if (!(await returnAllowed(clientId, returnTo, challenge !== null && method === "S256")))
      return void res.writeHead(400, { "Content-Type": "text/plain" }).end("Invalid redirect URI");
    if (fake.user === null) return void res.writeHead(200, { "Content-Type": "text/html" }).end("<!doctype html><title>Home Assistant</title><p>Sign in");
    const code = token();
    codes.set(code, { clientId, challenge, endsAt: now() + 10 * 60_000 });
    // Home Assistant's page adds the code, then the state, to the return address (redirectWithAuthCode).
    let back = returnTo;
    back += back.includes("?") ? (back.endsWith("&") ? "" : "&") : "?";
    back += `code=${encodeURIComponent(code)}`;
    const state = q.get("state");
    if (state !== null) back += `&state=${encodeURIComponent(state)}`;
    res.writeHead(302, { Location: back }).end();
  }

  async function tokenEndpoint(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const form = await formOf(req);
    const grant = form.get("grant_type");
    const clientId = form.get("client_id");
    if (grant === "authorization_code") {
      asked.push({ at: now(), with: "code" });
      const code = form.get("code") ?? "";
      const waiting = codes.get(code);
      codes.delete(code);
      if (!waiting || waiting.endsAt < now() || clientId !== waiting.clientId)
        return send(res, 400, { error: "invalid_request", error_description: "Invalid code" });
      const verifier = form.get("code_verifier");
      if (waiting.challenge !== null) {
        if (verifier === null) return send(res, 400, { error: "invalid_request", error_description: "Code verifier required" });
        if (createHash("sha256").update(verifier).digest("base64url") !== waiting.challenge)
          return send(res, 400, { error: "invalid_grant", error_description: "Invalid code verifier" });
      } else if (verifier !== null) return send(res, 400, { error: "invalid_request" });
      const refresh = token();
      const access = token();
      signIns.set(refresh, { clientId: waiting.clientId, access: new Map([[access, now() + ACCESS_SECONDS * 1000]]), usedAt: now() });
      return send(res, 200, {
        access_token: access,
        expires_in: ACCESS_SECONDS,
        refresh_token: refresh,
        token_type: "Bearer",
        ha_auth_provider: "homeassistant",
      });
    }
    if (grant === "refresh_token") {
      asked.push({ at: now(), with: "refresh token" });
      const refresh = form.get("refresh_token");
      if (!refresh) return send(res, 400, { error: "invalid_request" });
      const held = signIns.get(refresh);
      if (held && tooLongUnused(held)) endSignIn(refresh);
      const sign = signIns.get(refresh);
      if (!sign) return send(res, 400, { error: "invalid_grant" });
      sign.usedAt = now();
      if (clientId !== null && clientId !== sign.clientId) return send(res, 400, { error: "invalid_request" });
      const access = token();
      sign.access.set(access, now() + ACCESS_SECONDS * 1000);
      renewedAt.push(now());
      return send(res, 200, { access_token: access, expires_in: ACCESS_SECONDS, refresh_token: refresh, token_type: "Bearer" });
    }
    send(res, 400, { error: "unsupported_grant_type" });
  }

  /** Ends a refresh token: its access tokens, and the sessions signed in with them, end too. */
  function tooLongUnused({ usedAt }: { usedAt: number }): boolean {
    return fake.unusedFor !== null && now() - usedAt > fake.unusedFor;
  }
  function endSignIn(refresh: string): void {
    const sign = signIns.get(refresh);
    if (!sign) return;
    signIns.delete(refresh);
    for (const [ws, access] of open)
      if (sign.access.has(access)) {
        open.delete(ws);
        ws.terminate();
      }
  }

  function handle(req: IncomingMessage, res: ServerResponse): void {
    if (down) return void req.socket.destroy();
    const address = new URL(req.url ?? "/", "http://127.0.0.1");
    const failed = (): void => void (res.headersSent ? res.end() : res.writeHead(500).end());
    if (req.method === "GET" && address.pathname === "/auth/authorize") return void authorize(req, res, address).catch(failed);
    if (req.method === "POST" && address.pathname === "/auth/token") return void tokenEndpoint(req, res).catch(failed);
    if (req.method === "POST" && address.pathname === "/auth/revoke")
      return void formOf(req)
        .then((form) => {
          endSignIn(form.get("token") ?? "");
          res.writeHead(200).end();
        })
        .catch(failed);
    res.writeHead(404).end();
  }

  function listen(): Promise<string> {
    return new Promise((resolve) => {
      const pem = certificate ? certOf(certificate) : null;
      const server: Server = pem ? createHttpsServer({ cert: pem.cert, key: pem.key }, handle) : createServer(handle);
      wss ??= new WebSocketServer({ noServer: true });
      server.on("upgrade", (req, socket, head) => {
        if (down || req.url !== "/api/websocket") {
          socket.destroy();
          return;
        }
        wss!.handleUpgrade(req, socket, head, (ws) => {
          let signedIn = false;
          ws.send(JSON.stringify({ type: "auth_required", ha_version: version }));
          ws.on("message", (raw) => {
            let message: Obj | null;
            try {
              message = obj(JSON.parse(Buffer.isBuffer(raw) ? raw.toString("utf8") : ""));
            } catch {
              message = null;
            }
            if (!message) return;
            // A sign-in that has ended takes its open sessions with it, as the real one does.
            for (const [refresh, sign] of signIns) if (sign.access.has(open.get(ws) ?? "") && tooLongUnused(sign)) return endSignIn(refresh);
            if (!signedIn) {
              const access = typeof message.access_token === "string" ? message.access_token : "";
              if (message.type === "auth") asked.push({ at: now(), with: "access token" });
              if (message.type === "auth" && accessGood(access)) {
                signedIn = true;
                open.set(ws, access);
                ws.send(JSON.stringify({ type: "auth_ok", ha_version: version }));
              } else {
                ws.send(JSON.stringify({ type: "auth_invalid", message: "Invalid access token or password" }));
                ws.close();
              }
              return;
            }
            answer(ws, message);
          });
          ws.on("close", () => open.delete(ws));
        });
      });
      servers.push(server);
      server.listen(0, "127.0.0.1", () => {
        const where = server.address();
        resolve(typeof where === "object" && where ? `${pem ? "https" : "http"}://127.0.0.1:${where.port}` : "");
      });
    });
  }

  const fake: FakeHomeAssistant = {
    get url() {
      return url;
    },
    version,
    user: options.user === undefined ? "Sam" : options.user,
    areasRefused: false,
    unusedFor: null,
    refuses: null,
    sets: (id, to) => void Object.assign(lights.get(id)!, to),
    areas: () => areas.map(({ area_id, name }) => ({ name, lights: targetLights({ area_id }, {}).map((l) => l.id) })),
    addArea: (called) => void areas.push({ area_id: called.toLowerCase().replaceAll(" ", "_"), name: called }),
    addLight(called) {
      const id = `light.${called.toLowerCase().replaceAll(" ", "_")}`;
      lights.set(id, { id, name: called, on: false, brightness: 0, rgb: null, kelvin: null, area: null, device: null, colour: true });
    },
    get down() {
      return down;
    },
    set down(value: boolean) {
      down = value;
      if (value) fake.dropSessions();
    },
    dropSessions() {
      for (const ws of open.keys()) ws.terminate();
      open.clear();
    },
    restart() {
      fake.dropSessions();
      snapshots.clear();
      fanSnapshots.clear();
    },
    signIns: () => [...signIns].map(([refresh, s]) => ({ clientId: s.clientId, refresh, access: [...s.access.keys()] })),
    endSignIns() {
      for (const refresh of [...signIns.keys()]) endSignIn(refresh);
    },
    renewedAt: () => [...renewedAt],
    asked: () => asked.map((a) => ({ ...a })),
    authorizeAsked: () => [...authorizeAsked],
    sessions: () => open.size,
    calls: () => calls.map((c) => ({ ...c })),
    received: () => [...received],
    lights: () => [...lights.values()].map(plain),
    light: (id) => plain(lights.get(id)!),
    fan: () => ({ ...fan }),
    snapshots: () => [...snapshots.keys()],
    async serve() {
      url = await listen();
      return url;
    },
    serveAlso: () => listen(),
    useCertificate(next) {
      if (certificate === null) throw new Error("this pretend Home Assistant speaks plain http");
      certificate = next;
      const pem = certOf(next);
      // New connections get the new certificate; the sessions open now end, as a restart with a new certificate does.
      for (const server of servers) (server as HttpsServer).setSecureContext({ cert: pem.cert, key: pem.key });
      fake.dropSessions();
    },
    get fingerprint() {
      return certificate ? (certOf(certificate).fingerprint ?? null) : null;
    },
    close() {
      fake.dropSessions();
      wss?.close();
      return Promise.all(servers.map((server) => new Promise<void>((resolve) => server.close(() => resolve())))).then(() => undefined);
    },
  };
  return fake;
}
