import { DEMO_ID, OVERLAY_WIDGET_EVENTS as WIDGET_EVENTS, PROTOCOL_VERSION, sampleChatLine } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { takePageKey } from "./page-key.js";
import { readPageOptions, reloadTarget } from "./page-options.js";
import { createPlayer, defaultRegistry, ERROR_KEPT_MS } from "./player.js";
import { fakeDraw } from "./testing/drawn.js";
import { fakeFrames, fakeSockets, fakeSurface, fakeTimers } from "./testing/fakes.js";

const hello = { kind: "hello", protocolVersion: PROTOCOL_VERSION };

const label = (id: string, text: string, x = 0) => ({ id, type: "text-label", x, y: 0, width: 400, height: 80, props: { text } });

const state = (...widgets: ReturnType<typeof label>[]) => ({
  kind: "state",
  state: {
    layout: { canvas: { width: 1920, height: 1080 }, widgets },
    oldViews: { side: { widgets: widgets.filter((w) => w.id === "b"), region: { x: 960, y: 0, width: 960, height: 1080 } } },
  },
});

function setup(view: string | null = null) {
  const timers = fakeTimers();
  const frames = fakeFrames();
  const sockets = fakeSockets();
  const surface = fakeSurface();
  const drawn = fakeDraw();
  const regions: { width: number; height: number }[] = [];
  const registry = defaultRegistry();
  const player = createPlayer({
    timers,
    frames,
    surface,
    stage: { show: (r) => regions.push(r) },
    registry,
    draw: drawn.draw,
    view,
    feed: { url: "ws://127.0.0.1:7420/feed", overlay: "overlay", openSocket: sockets.open },
  });
  const text = (id: string) => drawn.words(surface.element(id));
  return { timers, frames, sockets, surface, player, regions, text, registry };
}

describe("player", () => {
  it("shows the state the Core sends, and resyncs after the Core restarts without remounting what is unchanged", () => {
    const { sockets, player, text, timers, surface } = setup();
    sockets.last().receive(hello);
    sockets.last().receive(state(label("a", "Live"), label("b", "Now playing")));
    expect(player.widgets()).toEqual(["a", "b"]);
    const firstA = surface.element("a");

    sockets.last().drop();
    expect(text("a")).toBe("Live"); // kept on screen while the Core is away
    timers.advance(500);
    sockets.last().receive(hello);
    sockets.last().receive(state(label("a", "Live"), label("c", "Back soon")));
    expect(player.widgets()).toEqual(["a", "c"]);
    expect(surface.element("a")).toBe(firstA);
    expect(text("c")).toBe("Back soon");
    expect(surface.element("b")).toBeUndefined();
  });

  it("clears the page when the Core has no state for it after reconnecting", () => {
    const { sockets, player, timers } = setup();
    sockets.last().receive(hello);
    sockets.last().receive(state(label("a", "Old")));
    sockets.last().drop();
    timers.advance(500);
    sockets.last().receive(hello);
    timers.advance(3000);
    expect(player.widgets()).toEqual([]);
  });

  it("ignores a malformed state, keeps what it shows and says why in its status", () => {
    const { sockets, player } = setup();
    const socket = sockets.last();
    socket.receive(hello);
    socket.receive(state(label("a", "Fine")));
    socket.receive({ kind: "state", state: { layout: { canvas: { width: -5, height: 1080 }, widgets: [] } } });
    socket.receive({ kind: "state", state: { layout: { canvas: { width: 1920, height: 1080 }, widgets: [{ id: "<script>", type: "text-label" }] } } });
    expect(player.widgets()).toEqual(["a"]);
    // The reasons are the protocol schema's own words.
    expect(player.status().errors).toEqual([
      expect.stringMatching(/^A state was ignored: player state: layout\.canvas\.width: /),
      expect.stringMatching(/^A state was ignored: player state: layout\.widgets\.0\.id: /),
    ]);
  });

  it("drops an ignored state's error once a state applies, and any other error after a few minutes", () => {
    const { sockets, player, timers, registry } = setup();
    registry.register({
      type: "grumbler",
      mount: (ctx) => {
        ctx.report("a sound could not play");
        return {};
      },
    });
    const socket = sockets.last();
    socket.receive(hello);
    socket.receive({ kind: "state", state: { layout: { canvas: { width: -5, height: 1080 }, widgets: [] } } });
    expect(player.status().errors).toHaveLength(1);
    socket.receive(state(label("a", "Fine")));
    expect(player.status().errors).toEqual([]);

    socket.receive(state({ ...label("a", "x"), type: "grumbler" }));
    timers.advance(ERROR_KEPT_MS - 1000);
    expect(player.status().errors).toEqual(["a sound could not play"]);
    timers.advance(40_000); // and the Core is told at the next half-minute report
    expect(socket.sent.at(-1)).toMatchObject({ kind: "status", errors: [] });
  });

  it("takes away the chat lines a layout's demo made up when the Core that made them is gone, and leaves the viewers' own", () => {
    const { sockets, player, timers, registry } = setup();
    const gone: unknown[] = [];
    registry.register({
      type: "chat-spy",
      mount: (ctx) => {
        ctx.on(WIDGET_EVENTS.chatDelete, (event) => void gone.push((event.payload as { id: string }).id));
        return {};
      },
    });
    const socket = sockets.last();
    socket.receive({ ...hello, run: "one" });
    socket.receive(state({ ...label("a", "x"), type: "chat-spy" }));
    const line = (id: string) => ({
      kind: "event",
      event: { id: `e-${id}`, type: WIDGET_EVENTS.chatMessage, timestamp: 1, source: "overlay", payload: sampleChatLine(0, id) },
    });
    for (const id of [`${DEMO_ID}1`, "from-twitch", `${DEMO_ID}2`]) socket.receive(line(id));
    // The same Core again, after a short loss: its demo is still on.
    socket.drop();
    timers.advance(500);
    sockets.last().receive({ ...hello, run: "one" });
    expect([player.widgets(), gone]).toEqual([["a"], []]);
    sockets.last().drop();
    timers.advance(500);
    sockets.last().receive({ ...hello, run: "two" });
    expect(gone).toEqual([`${DEMO_ID}1`, `${DEMO_ID}2`]);
  });

  it("keeps saying a widget is missing for as long as it is, and tries it again when the Core starts again (REL-11)", () => {
    const { sockets, player, timers, registry } = setup();
    let broken = true;
    registry.register({
      type: "breaks",
      mount: () => {
        if (broken) throw new Error("odd event");
        return {};
      },
    });
    const socket = sockets.last();
    socket.receive({ ...hello, run: "one" });
    socket.receive(state({ ...label("a", "x"), type: "breaks" }));
    timers.advance(ERROR_KEPT_MS * 3 + 1000);
    expect(player.status().errors).toEqual(['Widget "a" (breaks) stopped after an error: odd event']);
    broken = false;
    socket.drop();
    timers.advance(500);
    sockets.last().receive({ ...hello, run: "two" });
    expect(player.widgets()).toEqual(["a"]);
    // The page has it back; the Core hears no more of it once the message itself is old.
    timers.advance(ERROR_KEPT_MS);
    expect(player.status().errors).toEqual([]);
  });

  it("shows an old view's own widgets at its address, scaled from its region", () => {
    const { sockets, player, regions, surface } = setup("side");
    sockets.last().receive(hello);
    sockets.last().receive(state(label("a", "Left"), label("b", "Right", 1000)));
    expect(player.widgets()).toEqual(["b"]);
    expect(regions.at(-1)).toEqual({ x: 960, y: 0, width: 960, height: 1080 });
    expect(surface.element("b")?.placement?.x).toBe(40);
  });

  it("stays idle: no frames and no timer but the keepalive, until a widget animates", () => {
    const { sockets, frames, timers, registry, player } = setup();
    let stop = () => {};
    registry.register<{ spin?: boolean }>({
      type: "spinner",
      mount(ctx, props) {
        if (props.spin) stop = ctx.frames(() => {});
        return { unmount: () => stop() };
      },
    });
    sockets.last().receive(hello);
    sockets.last().receive(state(label("a", "Static")));
    timers.advance(60_000);
    expect(frames.requested).toBe(0);
    expect(timers.pending()).toBe(1);

    player.applyState({
      layout: { canvas: { width: 1920, height: 1080 }, widgets: [{ id: "s", type: "spinner", x: 0, y: 0, width: 10, height: 10, props: { spin: true } }] },
    });
    expect(frames.pending()).toBe(1);
    frames.frame(16);
    expect(player.status().fps).toBe(1);
    stop();
    frames.frame(32);
    expect(frames.pending()).toBe(0);
    expect(player.status().fps).toBe(0);
  });
});

describe("page address", () => {
  it("reads view and overlay, finds the feed on the same host, and refuses odd names", () => {
    expect(readPageOptions("http://127.0.0.1:7420/overlay/?view=chat")).toEqual({
      overlay: "overlay",
      view: "chat",
      feedUrl: "ws://127.0.0.1:7420/feed",
      problems: [],
    });
    const odd = readPageOptions("http://localhost:7420/overlay/index.html?view=Chat%20Box&overlay=music");
    expect(odd.view).toBeNull();
    expect(odd.overlay).toBe("music");
    expect(odd.problems).toHaveLength(1);
  });

  it("reads a layout's own address as that layout's overlay name, and keeps the old address on the one that follows the scene", () => {
    expect(readPageOptions("http://127.0.0.1:7420/overlay/3").overlay).toBe("layout-3");
    expect(readPageOptions("http://127.0.0.1:7420/overlay/12?v=2").overlay).toBe("layout-12");
    expect(readPageOptions("http://127.0.0.1:7420/overlay/").overlay).toBe("overlay");
    expect(readPageOptions("http://127.0.0.1:7420/overlay/0").overlay).toBe("overlay");
    expect(readPageOptions("http://127.0.0.1:7420/overlay/3/").overlay).toBe("overlay");
  });

  it("takes the page key out of the address at once, and still has it after a reload; a new one in the address wins", () => {
    const [first, second] = ["a".repeat(43), "b".repeat(43)];
    const kept = new Map<string, string>();
    const open = (href: string, storage = true) => {
      const location = { href };
      const history = { state: null, replaceState: (_state: unknown, _title: string, to: string) => void (location.href = to) };
      const sessionStorage = {
        getItem: (name: string) => kept.get(name) ?? null,
        setItem(name: string, value: string) {
          if (!storage) throw new Error("no storage");
          kept.set(name, value);
        },
      };
      const key = takePageKey({ location, history, sessionStorage } as unknown as Window);
      return [key, location.href];
    };
    const at = "http://127.0.0.1:7420/overlay/1";
    expect(open(at)).toEqual([null, at]);
    expect(open(`${at}?key=${first}&v=2`)).toEqual([first, `${at}?v=2`]);
    expect(open(`${at}?v=2&build=1`)).toEqual([first, `${at}?v=2&build=1`]);
    expect(open(`${at}?key=${second}`)).toEqual([second, at]);
    // Not one of ours: never said, as a browser refuses to connect with it.
    expect(open(`${at}?key=a%20b`)).toEqual([null, at]);
    expect(open(`${at}?key=${first}`, false)).toEqual([first, `${at}?key=${first}`]);
  });

  it("reloads at most once for a newer protocol", () => {
    const once = reloadTarget("http://127.0.0.1:7420/overlay/?view=chat", 2);
    expect(once).toBe("http://127.0.0.1:7420/overlay/?view=chat&v=2");
    expect(reloadTarget(once ?? "", 2)).toBeNull();
  });
});

describe("the panic button's Hide the overlay", () => {
  it("is off the screen before the hidden state is drawn, back after the next one is, and silent in between", () => {
    const timers = fakeTimers();
    const surface = fakeSurface();
    const drawn = fakeDraw();
    const said: string[] = [];
    const volumes: unknown[] = [];
    const player = createPlayer({
      timers,
      frames: fakeFrames(),
      surface,
      stage: { show: () => undefined, hide: (hidden) => said.push(`${hidden ? "hidden" : "shown"} with ${drawn.words(surface.element("a")) ?? "nothing"}`) },
      registry: defaultRegistry(),
      draw: drawn.draw,
      audio: { applyState: (audio: unknown) => volumes.push(audio) } as never,
    });
    const before = state(label("a", "Before")).state;
    const audio = { master: 0.8, buses: {}, ducks: [] };
    player.applyState({ ...before, audio });
    player.applyState({ ...state(label("a", "Later")).state, audio, hidden: true });
    player.applyState({ ...state(label("a", "After")).state, hidden: false });
    expect(said).toEqual(["shown with Before", "hidden with Before", "shown with After"]);
    // The widgets stay, so they carry on where they were; a state with no volumes of its own gets the full one back.
    expect(player.widgets()).toEqual(["a"]);
    expect(volumes).toEqual([expect.objectContaining({ master: 0.8 }), expect.objectContaining({ master: 0 }), expect.objectContaining({ master: 1 })]);
  });
});
