/**
 * Test support only: a pretend Hue Bridge, over HTTPS on 127.0.0.1 with a pretend certificate (test-certs.ts), and
 * a pretend Signify bridge finder over HTTP. It answers as research 18 describes the real one: `/api/0/config` with
 * no key, pairing that says "link button not pressed" (error 101) until pressButton(), and CLIP v2 resources that
 * need the key. It works out what each command does to its lights itself: a room's command changes its lights, a
 * scene sets its own, and a direct change ends a room's scene. Every command is noted with its time.
 * Unit tests and the plan tests (group 68) use it; the app never does.
 */
import { randomBytes } from "node:crypto";
import { createServer as createHttpServer, type IncomingMessage, type Server as HttpServer, type ServerResponse } from "node:http";
import { createServer as createHttpsServer, type Server as HttpsServer } from "node:https";
import type { Socket } from "node:net";
import { PRETEND_BRIDGES } from "./test-certs.js";

export interface FakeHueLight {
  id: string;
  name: string;
  on: boolean;
  brightness: number;
  xy: { x: number; y: number } | null;
  mirek: number | null;
  colour: boolean;
  /** The bridge's own blink running now, as last asked; null for none. */
  signal: string | null;
  /** How many times it was asked to breathe. */
  breaths: number;
}

export interface FakeHueCommand {
  /** When it arrived, by the clock given (milliseconds). */
  at: number;
  /** "light/<id>", "grouped_light/<id>" or "scene/<id>". */
  path: string;
  body: Record<string, unknown>;
}

export interface FakeHueBridge {
  /** "127.0.0.1:<port>", as typed into ShowSteward. */
  readonly address: string;
  /** The pretend finder: "http://127.0.0.1:<port>". */
  readonly finder: string;
  /** The bridge's id, as its certificate names it. */
  readonly id: string;
  readonly name: string;
  /** Ids of its rooms, zone, grouped lights, lights and scenes, by a short name. */
  readonly ids: {
    office: string;
    living: string;
    hallway: string;
    desk: string;
    grouped: { office: string; living: string; hallway: string; desk: string };
    lights: Record<string, string>;
    scenes: { party: string; energise: string; relax: string; officeRelax: string };
  };
  serve(): Promise<void>;
  /** As pressing the round button: the bridge gives a key for 30 seconds. */
  pressButton(): void;
  /** The keys it gave, and the device types asked with. */
  keys(): string[];
  deviceTypes(): string[];
  /** Every PUT to a resource, oldest first. */
  commands(): FakeHueCommand[];
  /** Every request that reached it: method and path. A refused handshake never gets here. */
  received(): { method: string; path: string }[];
  lights(): FakeHueLight[];
  light(id: string): FakeHueLight;
  /** Its rooms and zones, with the lights in each. */
  groups(): { name: string; lights: string[] }[];
  /** Set by hand: on a switch, or in the Hue app. That ends its room's scene. */
  sets(id: string, to: Partial<Pick<FakeHueLight, "on" | "brightness" | "xy" | "mirek">>): void;
  /** Made in the Hue app: a room with one light in it, or a scene in a room there is. */
  addRoom(name: string): void;
  addScene(name: string, room: string): void;
  /** A scene of a room is put on in the Hue app. */
  putsOn(name: string, room: string): void;
  /** The name of the scene a room is on; null for none. */
  sceneOn(room: string): string | null;
  /** The scene each room or zone shows, by group id: its id and "static" or "dynamic_palette". */
  activeScene(group: string): { id: string; active: string } | null;
  /** A different bridge answers at the same address (a reset, or a move to a Bridge Pro). */
  swapCertificate(): void;
  /** The bridge answers with this certificate from now on. */
  useCertificate(next: { cert: string; key: string }): void;
  /** Refuses every connection, as a bridge that is unplugged. */
  down: boolean;
  /** Forgets every key it gave, as a bridge reset or a key deleted in the Hue app. */
  forgetKeys(): void;
  /** How many times the finder was asked. */
  readonly finderAsks: number;
  /** Answers resource commands with this status instead (429, 503), this many times. */
  busy(status: number, times: number): void;
  close(): Promise<void>;
}

interface Group {
  id: string;
  name: string;
  kind: "room" | "zone";
  grouped: string;
  lights: string[];
}
interface Scene {
  id: string;
  name: string;
  group: string;
  active: "inactive" | "static" | "dynamic_palette";
  actions: { light: string; on: boolean; brightness: number; xy: { x: number; y: number } | null }[];
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : null);

/** `rooms`: another bridge than the usual one, with only these rooms, each with an id of its own there and no scenes. */
export function createFakeHueBridge(options: { now?: () => number; name?: string; rooms?: readonly string[] } = {}): FakeHueBridge {
  const now = options.now ?? Date.now;
  let cert: { id: string; cert: string; key: string } = PRETEND_BRIDGES.upstairs;
  const name = options.name ?? "Upstairs";
  const lightNames: [string, string, boolean][] = [
    ["officeLamp", "Office lamp", true],
    ["deskStrip", "Desk strip", true],
    ["shelf", "Shelf light", true],
    ["ceiling", "Office ceiling", true],
    ["sofa", "Sofa lamp", true],
    ["floor", "Floor lamp", true],
    ["tv", "TV strip", true],
    ["window", "Window light", true],
    ["corner", "Corner lamp", true],
    ["hall", "Hall light", false],
    ["porch", "Porch light", true],
  ];
  const lightIds: Record<string, string> = {};
  const lights = new Map<string, FakeHueLight>();
  const devices = new Map<string, string>();
  lightNames.forEach(([short, lightName, colour], i) => {
    const id = `light-${String(i + 1).padStart(2, "0")}`;
    lightIds[short] = id;
    devices.set(`device-${String(i + 1).padStart(2, "0")}`, id);
    lights.set(id, {
      id,
      name: lightName,
      on: true,
      brightness: 60,
      xy: colour ? { x: 0.4573, y: 0.41 } : null,
      mirek: colour ? null : 366,
      colour,
      signal: null,
      breaths: 0,
    });
  });
  const L = lightIds;
  const all = [...lights.keys()];
  const other = options.rooms?.map((room, i): Group => ({
    id: `new-room-${i + 1}`,
    name: room,
    kind: "room",
    grouped: `new-grouped-${i + 1}`,
    lights: [all[i % all.length]!],
  }));
  const groups: Group[] = other ?? [
    { id: "room-office", name: "Office", kind: "room", grouped: "grouped-office", lights: [L.officeLamp!, L.deskStrip!, L.shelf!, L.ceiling!] },
    { id: "room-living", name: "Living room", kind: "room", grouped: "grouped-living", lights: [L.sofa!, L.floor!, L.tv!, L.window!, L.corner!] },
    { id: "room-hallway", name: "Hallway", kind: "room", grouped: "grouped-hallway", lights: [L.hall!, L.porch!] },
    { id: "zone-desk", name: "Desk", kind: "zone", grouped: "grouped-desk", lights: [L.officeLamp!, L.deskStrip!, L.tv!] },
  ];
  const deviceOf = (light: string): string => [...devices].find(([, l]) => l === light)![0];
  const scenes: Scene[] = other
    ? []
    : [
        {
          id: "scene-party",
          name: "Party",
          group: "zone-desk",
          active: "inactive",
          actions: [
            { light: L.officeLamp!, on: true, brightness: 100, xy: { x: 0.4, y: 0.2 } },
            { light: L.deskStrip!, on: true, brightness: 100, xy: { x: 0.17, y: 0.1 } },
            { light: L.tv!, on: true, brightness: 90, xy: { x: 0.2, y: 0.6 } },
          ],
        },
        {
          id: "scene-energise",
          name: "Energise",
          group: "room-office",
          active: "inactive",
          actions: groups[0]!.lights.map((light) => ({ light, on: true, brightness: 100, xy: { x: 0.3, y: 0.31 } })),
        },
        {
          id: "scene-office-relax",
          name: "Relax",
          group: "room-office",
          active: "static",
          actions: groups[0]!.lights.map((light) => ({ light, on: true, brightness: 60, xy: { x: 0.4573, y: 0.41 } })),
        },
        {
          id: "scene-relax",
          name: "Relax",
          group: "room-living",
          active: "inactive",
          actions: groups[1]!.lights.map((light) => ({ light, on: true, brightness: 50, xy: { x: 0.5, y: 0.4 } })),
        },
      ];

  const keys: string[] = [];
  const deviceTypes: string[] = [];
  const commands: FakeHueCommand[] = [];
  const received: { method: string; path: string }[] = [];
  let pressedAt: number | null = null;
  let busyFor: { status: number; times: number } | null = null;
  let down = false;
  const sockets = new Set<Socket>();
  let server: HttpsServer | null = null;
  let finderServer: HttpServer | null = null;
  let address = "";
  let finder = "";
  let port = 0;
  let finderAsks = 0;

  // ------------------------------------------------------------ what commands do

  function putOn(scene: Scene, how: "static" | "dynamic_palette" = "static"): void {
    for (const a of scene.actions) {
      endScenesOf(a.light);
      apply(lights.get(a.light)!, { on: { on: a.on }, dimming: { brightness: a.brightness }, ...(a.xy ? { color: { xy: a.xy } } : {}) });
    }
    scene.active = how;
  }
  const groupCalled = (called: string): Group => {
    const group = groups.find((g) => g.name === called);
    if (!group) throw new Error(`no room or zone ${called}`);
    return group;
  };
  const endScenesOf = (light: string): void => {
    for (const s of scenes) if (s.active !== "inactive" && groups.find((g) => g.id === s.group)?.lights.includes(light)) s.active = "inactive";
  };

  function apply(light: FakeHueLight, body: Obj): void {
    const on = obj(body.on);
    if (typeof on?.on === "boolean") light.on = on.on;
    const brightness = obj(body.dimming)?.brightness;
    if (typeof brightness === "number") light.brightness = Math.max(0, Math.min(100, brightness));
    const xy = obj(obj(body.color)?.xy);
    if (light.colour && typeof xy?.x === "number" && typeof xy.y === "number") {
      light.xy = { x: xy.x, y: xy.y };
      light.mirek = null;
    }
    const mirek = obj(body.color_temperature)?.mirek;
    if (typeof mirek === "number") {
      light.mirek = mirek;
      light.xy = null;
    }
    if (obj(body.alert)?.action === "breathe") light.breaths++;
    const signal = obj(body.signaling)?.signal;
    if (typeof signal === "string") light.signal = signal === "no_signal" ? null : signal;
  }

  /** True when the command changes how the light looks, which ends its room's scene. */
  const changesLook = (body: Obj): boolean => "on" in body || "dimming" in body || "color" in body || "color_temperature" in body;

  // ------------------------------------------------------------ resources as CLIP v2 shows them

  function lightJson(l: FakeHueLight): Obj {
    return {
      id: l.id,
      type: "light",
      owner: { rid: deviceOf(l.id), rtype: "device" },
      metadata: { name: l.name, archetype: "classic_bulb" },
      on: { on: l.on },
      dimming: { brightness: l.brightness, min_dim_level: 0.2 },
      ...(l.colour ? { color: { xy: l.xy ?? { x: 0.4573, y: 0.41 }, gamut_type: "C" } } : {}),
      color_temperature: { mirek: l.mirek, mirek_valid: l.mirek !== null, mirek_schema: { mirek_minimum: 153, mirek_maximum: l.colour ? 500 : 454 } },
      signaling: { signal_values: l.colour ? ["no_signal", "on_off", "on_off_color", "alternating"] : ["no_signal", "on_off"] },
    };
  }
  const resources = (type: string): Obj[] => {
    switch (type) {
      case "light":
        return [...lights.values()].map(lightJson);
      case "device":
        return [...devices].map(([id, light]) => ({
          id,
          type: "device",
          metadata: { name: lights.get(light)!.name },
          services: [
            { rid: light, rtype: "light" },
            { rid: `zigbee-${id}`, rtype: "zigbee_connectivity" },
          ],
        }));
      case "room":
      case "zone":
        return groups
          .filter((g) => g.kind === type)
          .map((g) => ({
            id: g.id,
            type,
            metadata: { name: g.name, archetype: "office" },
            children: type === "room" ? g.lights.map((l) => ({ rid: deviceOf(l), rtype: "device" })) : g.lights.map((l) => ({ rid: l, rtype: "light" })),
            services: [{ rid: g.grouped, rtype: "grouped_light" }],
          }));
      case "grouped_light":
        return groups.map((g) => {
          const ls = g.lights.map((l) => lights.get(l)!);
          const lit = ls.filter((l) => l.on);
          return {
            id: g.grouped,
            type: "grouped_light",
            owner: { rid: g.id, rtype: g.kind },
            on: { on: lit.length > 0 },
            dimming: { brightness: lit.length ? lit.reduce((a, l) => a + l.brightness, 0) / lit.length : 0 },
          };
        });
      case "scene":
        return scenes.map((s) => ({
          id: s.id,
          type: "scene",
          metadata: { name: s.name },
          group: { rid: s.group, rtype: groups.find((g) => g.id === s.group)!.kind },
          actions: s.actions.map((a) => ({
            target: { rid: a.light, rtype: "light" },
            action: { on: { on: a.on }, dimming: { brightness: a.brightness }, ...(a.xy ? { color: { xy: a.xy } } : {}) },
          })),
          status: { active: s.active },
        }));
      case "bridge":
        return [{ id: "bridge-resource", type: "bridge", bridge_id: cert.id }];
      default:
        return [];
    }
  };

  // ------------------------------------------------------------ the HTTPS side

  const send = (res: ServerResponse, status: number, body: unknown): void => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };

  function handle(req: IncomingMessage, res: ServerResponse, text: string): void {
    const method = req.method ?? "GET";
    const path = (req.url ?? "/").split("?")[0]!;
    received.push({ method, path });
    if (method === "GET" && path === "/api/0/config") {
      send(res, 200, { name, bridgeid: cert.id.toUpperCase(), modelid: "BSB002", swversion: "1968096020", apiversion: "1.68.0", factorynew: false });
      return;
    }
    if (method === "POST" && path === "/api") {
      let body: Obj | null;
      try {
        body = obj(JSON.parse(text));
      } catch {
        body = null;
      }
      const devicetype = body?.devicetype;
      if (typeof devicetype !== "string" || devicetype.length === 0 || devicetype.length > 40) {
        send(res, 200, [{ error: { type: 7, address: "/devicetype", description: "invalid value for parameter, devicetype" } }]);
        return;
      }
      deviceTypes.push(devicetype);
      if (pressedAt === null || now() - pressedAt > 30_000) {
        send(res, 200, [{ error: { type: 101, address: "", description: "link button not pressed" } }]);
        return;
      }
      const username = randomBytes(20).toString("hex");
      keys.push(username);
      send(res, 200, [{ success: { username } }]);
      return;
    }
    const m = /^\/clip\/v2\/resource\/([a-z_]+)(?:\/([A-Za-z0-9_-]+))?$/.exec(path);
    if (!m) {
      send(res, 404, { errors: [{ description: "Not Found" }], data: [] });
      return;
    }
    const keyHeader = req.headers["hue-application-key"];
    if (typeof keyHeader !== "string" || !keys.includes(keyHeader)) {
      send(res, 403, { errors: [{ description: "unauthorized user" }], data: [] });
      return;
    }
    const [, type, id] = m as unknown as [string, string, string | undefined];
    if (method === "GET") {
      const all = resources(type);
      const data = id ? all.filter((r) => r.id === id) : all;
      if (id && data.length === 0) send(res, 404, { errors: [{ description: "Not Found" }], data: [] });
      else send(res, 200, { errors: [], data });
      return;
    }
    if (method !== "PUT" || !id) {
      send(res, 405, { errors: [{ description: "method not allowed" }], data: [] });
      return;
    }
    let body: Obj;
    try {
      body = obj(JSON.parse(text)) ?? {};
    } catch {
      send(res, 400, { errors: [{ description: "body is not JSON" }], data: [] });
      return;
    }
    if (busyFor && busyFor.times > 0) {
      busyFor.times--;
      send(res, busyFor.status, { errors: [{ description: "too many requests" }], data: [] });
      return;
    }
    commands.push({ at: now(), path: `${type}/${id}`, body });
    if (type === "light") {
      const light = lights.get(id);
      if (!light) return send(res, 404, { errors: [{ description: "Not Found" }], data: [] });
      apply(light, body);
      if (changesLook(body)) endScenesOf(id);
    } else if (type === "grouped_light") {
      const group = groups.find((g) => g.grouped === id);
      if (!group) return send(res, 404, { errors: [{ description: "Not Found" }], data: [] });
      for (const l of group.lights) {
        apply(lights.get(l)!, body);
        if (changesLook(body)) endScenesOf(l);
      }
    } else if (type === "scene") {
      const scene = scenes.find((s) => s.id === id);
      if (!scene) return send(res, 404, { errors: [{ description: "Not Found" }], data: [] });
      const recall = obj(body.recall);
      if (recall) putOn(scene, recall.action === "dynamic_palette" ? "dynamic_palette" : "static");
    } else {
      send(res, 405, { errors: [{ description: "can't change that here" }], data: [] });
      return;
    }
    send(res, 200, { errors: [], data: [{ rid: id, rtype: type }] });
  }

  const fake = {
    get address() {
      return address;
    },
    get finder() {
      return finder;
    },
    get id() {
      return cert.id;
    },
    name,
    ids: {
      office: "room-office",
      living: "room-living",
      hallway: "room-hallway",
      desk: "zone-desk",
      grouped: { office: "grouped-office", living: "grouped-living", hallway: "grouped-hallway", desk: "grouped-desk" },
      lights: lightIds,
      scenes: { party: "scene-party", energise: "scene-energise", relax: "scene-relax", officeRelax: "scene-office-relax" },
    },
    get finderAsks() {
      return finderAsks;
    },
    get down() {
      return down;
    },
    set down(value: boolean) {
      down = value;
      if (value) for (const s of sockets) s.destroy();
    },
    async serve() {
      server = createHttpsServer({ key: cert.key, cert: cert.cert }, (req, res) => {
        const chunks: Buffer[] = [];
        req.on("data", (c: Buffer) => chunks.push(c));
        req.on("end", () => handle(req, res, Buffer.concat(chunks).toString("utf8")));
      });
      server.keepAliveTimeout = 2_000;
      server.on("connection", (socket: Socket) => {
        if (down) {
          socket.destroy();
          return;
        }
        sockets.add(socket);
        socket.on("close", () => sockets.delete(socket));
      });
      server.on("tlsClientError", () => undefined);
      await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
      port = (server.address() as { port: number }).port;
      address = `127.0.0.1:${port}`;
      finderServer = createHttpServer((_req, res) => {
        finderAsks++;
        send(res, 200, [{ id: cert.id, internalipaddress: "127.0.0.1", port }]);
      });
      await new Promise<void>((resolve) => finderServer!.listen(0, "127.0.0.1", resolve));
      finder = `http://127.0.0.1:${(finderServer.address() as { port: number }).port}`;
    },
    pressButton() {
      pressedAt = now();
    },
    keys: () => [...keys],
    deviceTypes: () => [...deviceTypes],
    commands: () => commands.map((c) => ({ ...c })),
    received: () => received.map((r) => ({ ...r })),
    lights: () => [...lights.values()].map((l) => ({ ...l })),
    light(id: string) {
      const l = lights.get(id);
      if (!l) throw new Error(`no light ${id}`);
      return { ...l };
    },
    groups: () => groups.map((g) => ({ name: g.name, lights: [...g.lights] })),
    sets(id: string, to: Partial<Pick<FakeHueLight, "on" | "brightness" | "xy" | "mirek">>) {
      Object.assign(lights.get(id)!, to);
      endScenesOf(id);
    },
    addRoom(called: string) {
      const n = groups.length + 1;
      groups.push({ id: `room-${n}`, name: called, kind: "room", grouped: `grouped-${n}`, lights: [all[0]!] });
    },
    addScene(called: string, room: string) {
      const group = groupCalled(room);
      const actions = group.lights.map((light) => ({ light, on: true, brightness: 100, xy: { x: 0.4, y: 0.2 } }));
      scenes.push({ id: `scene-${scenes.length + 1}`, name: called, group: group.id, active: "inactive", actions });
    },
    sceneOn(room: string) {
      const { id } = groupCalled(room);
      return scenes.find((s) => s.group === id && s.active !== "inactive")?.name ?? null;
    },
    putsOn(called: string, room: string) {
      const group = groupCalled(room).id;
      const scene = scenes.find((s) => s.name === called && s.group === group);
      if (!scene) throw new Error(`no scene ${called} in ${room}`);
      putOn(scene);
    },
    activeScene(group: string) {
      const s = scenes.find((x) => x.group === group && x.active !== "inactive");
      return s ? { id: s.id, active: s.active } : null;
    },
    swapCertificate() {
      fake.useCertificate(cert === PRETEND_BRIDGES.upstairs ? PRETEND_BRIDGES.other : PRETEND_BRIDGES.upstairs);
    },
    useCertificate(next: { id?: string; cert: string; key: string }) {
      cert = next.id === undefined ? { ...next, id: cert.id } : { ...next, id: next.id };
      server?.setSecureContext({ key: cert.key, cert: cert.cert });
      for (const s of sockets) s.destroy();
    },
    forgetKeys() {
      keys.length = 0;
    },
    busy(status: number, times: number) {
      busyFor = { status, times };
    },
    async close() {
      for (const s of sockets) s.destroy();
      await Promise.all([server, finderServer].map((s) => (s ? new Promise<void>((resolve) => s.close(() => resolve())) : Promise.resolve())));
      server = null;
      finderServer = null;
    },
  };
  return fake;
}
