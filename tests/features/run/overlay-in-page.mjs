/* eslint-disable no-undef -- run in the browser, not in Node */
/**
 * Runs in every frame of the real overlay page (overlay-browser.ts) before its own code, and stands in for what may not be real there.
 * In the Studio's (`isStudio`) only what moves in an alert's preview goes by the pretend clock, and its words can be seen.
 * - time: what moves (CSS, element.animate) goes on with the page's pretend clock and never by itself, frame by frame;
 * - its connection, which the test has the other end of;
 * - sound: nothing is heard, and a sound or video lasts as long as its file says.
 * It also says when the page has done everything it was told, and what words can be seen on it, and where.
 */
export function overlayInPage({ isStudio = false } = {}) {
  const realFrame = requestAnimationFrame.bind(globalThis);
  /** Counts whatever changes in the page. */
  let changes = 0;
  let said = 0;
  const tell = (what) => {
    said++;
    globalThis.overlayPageSays(what);
  };

  // ---------------------------------------------------------------- what is in the page: its closed frames and shadow roots too

  const watcher = new MutationObserver(() => {
    changes++;
    // What comes in with it is held at its beginning at once: by the next frame of the pretend clock it may be over.
    if (isMoved) hold();
  });
  let found = [document];
  let foundAt = -1;
  let isMoved = false;
  const roots = () => {
    if (foundAt === changes) return found;
    foundAt = changes;
    found = [document];
    for (const root of found) {
      watcher.observe(root, { subtree: true, childList: true, attributes: true, characterData: true });
      for (const element of root.querySelectorAll("*")) {
        if (element.shadowRoot) found.push(element.shadowRoot);
        if (element.localName === "iframe" && element.contentDocument) found.push(element.contentDocument);
      }
    }
    return found;
  };

  // ---------------------------------------------------------------- what moves

  const known = new WeakSet();
  const running = () => roots().flatMap((root) => root.getAnimations().filter((one) => one.playState === "running"));
  const isCss = (one) => "animationName" in one || "transitionProperty" in one;
  /** The Studio's own are over at once (settle.ts). An alert's card in a preview isn't the page's: it has a root or a frame of its own. */
  const isLeft = (one) => isStudio && isCss(one) && globalThis === globalThis.top && one.effect?.target?.getRootNode() === document;
  /** From now on it stands where it is until the page's clock moves it. The page still sees it as running. */
  const hold = () => {
    for (const one of running()) {
      if (one.playbackRate === 0 || isLeft(one)) continue;
      // Those of the CSS have only just begun. A script may have started one in the middle, as a preview's time line does.
      if (!known.has(one) && isCss(one) && !isStudio) one.currentTime = 0;
      known.add(one);
      one.playbackRate = 0;
    }
  };
  /** One that a script starts stands still at once: on a busy computer it would be well on its way by the clock's next frame. */
  const held = (one) => {
    if (isMoved && one.playbackRate !== 0 && !isLeft(one) && (isStudio || !isCss(one))) {
      known.add(one);
      one.playbackRate = 0;
    }
    return one;
  };
  const { animate } = Element.prototype;
  Element.prototype.animate = function (...how) {
    return held(animate.apply(this, how));
  };
  const { play: plays } = Animation.prototype;
  Animation.prototype.play = function () {
    plays.call(this);
    held(this);
  };
  const goOn = (ms) => {
    for (const one of running()) {
      if (one.playbackRate !== 0) continue;
      const at = Number(one.currentTime ?? 0) + ms;
      if (at < Number(one.effect?.getComputedTiming().endTime ?? 0)) one.currentTime = at;
      else {
        one.playbackRate = 1;
        one.finish();
        changes++;
      }
    }
  };
  /** Once the pretend clock is in: each of its frames moves everything on. */
  const begins = () => {
    // No clock ever goes off in a frame that may run nothing, and whoever moves the pretend one there would wait for it for ever.
    // The page around it can look into it, and moves what is in it (`roots`).
    const { sandbox } = globalThis.frameElement ?? {};
    if (sandbox?.length > 0 && !sandbox.contains("allow-scripts")) return;
    isMoved = true;
    let last = performance.now();
    const next = () => {
      const now = performance.now();
      goOn(now - last);
      hold();
      last = now;
      if (!isStudio) requestAnimationFrame(next);
    };
    // The Studio's frames are the screen's own.
    if (isStudio) setInterval(next, 16);
    else requestAnimationFrame(next);
  };

  // ---------------------------------------------------------------- its connection

  const sockets = new Map();
  let opened = 0;
  class Socket extends EventTarget {
    constructor(url, key = "") {
      super();
      this.id = ++opened;
      sockets.set(this.id, this);
      tell({ socket: this.id, opens: String(url), key: String(key) });
    }
    send(text) {
      tell({ socket: this.id, text });
    }
    close() {
      tell({ socket: this.id, closes: true });
    }
  }
  if (!isStudio) globalThis.WebSocket = Socket;
  const gives = (id, type, data) => {
    const socket = sockets.get(id);
    if (type === "close") sockets.delete(id);
    socket?.dispatchEvent(type === "message" ? new MessageEvent(type, { data }) : type === "close" ? new CloseEvent(type, { code: data }) : new Event(type));
  };

  // ---------------------------------------------------------------- sound

  const silence = function () {
    const made = new OfflineAudioContext({ numberOfChannels: 2, length: 128, sampleRate: 48_000 });
    Object.defineProperty(made, "state", { get: () => "running" });
    made.resume = made.suspend = made.close = () => Promise.resolve();
    made.createMediaElementSource = () => made.createGain();
    return made;
  };
  if (!isStudio) globalThis.AudioContext = silence;
  const playing = new WeakMap();
  const stops = (media) => {
    clearTimeout(playing.get(media));
    return playing.delete(media);
  };
  const play = function () {
    if (playing.has(this)) return Promise.resolve();
    const ends = () => {
      const left = (this.duration - this.currentTime) * 1_000;
      const over = () => stops(this) && this.dispatchEvent(new Event("ended"));
      playing.set(this, Number.isFinite(left) ? setTimeout(over, Math.max(0, left)) : 0);
    };
    ends();
    if (!Number.isFinite(this.duration)) this.addEventListener("loadedmetadata", () => playing.has(this) && ends(), { once: true });
    this.dispatchEvent(new Event("playing"));
    return Promise.resolve();
  };
  const pause = function () {
    if (stops(this)) this.dispatchEvent(new Event("pause"));
  };
  if (!isStudio) {
    Object.defineProperty(HTMLMediaElement.prototype, "paused", {
      configurable: true,
      get() {
        return !playing.has(this);
      },
    });
    Object.assign(HTMLMediaElement.prototype, { play, pause });
  }

  // ---------------------------------------------------------------- rest

  const { port1, port2 } = new MessageChannel();
  const waiting = [];
  port1.onmessage = () => waiting.shift()?.();
  /** Whatever was waiting for its turn has had it. */
  const turn = () =>
    new Promise((resolve) => {
      waiting.push(resolve);
      port2.postMessage(null);
    });
  /** `draws`: only the page itself is sure to be drawn. A frame out of sight has no frames of its own. */
  const rest = async (draws) => {
    for (let i = 0; i < 3; i++) await turn();
    if (draws) await new Promise((resolve) => realFrame(() => realFrame(resolve)));
    hold();
    return { said, changes };
  };

  // ---------------------------------------------------------------- what can be seen

  const within = (a, b) => ({
    left: Math.max(a.left, b.left),
    top: Math.max(a.top, b.top),
    right: Math.min(a.right, b.right),
    bottom: Math.min(a.bottom, b.bottom),
  });
  const isPainted = (style) =>
    style.backgroundImage !== "none" ||
    !/^(?:transparent|rgba\(.*, 0\))$/.test(style.backgroundColor) ||
    ["Top", "Right", "Bottom", "Left"].some((side) => parseFloat(style[`border${side}Width`]) > 0 && style[`border${side}Style`] !== "none");
  /** By itself, or by what its style puts behind it. */
  const isCard = (element, style) =>
    isPainted(style) ||
    ["::before", "::after"].some((one) => {
      const behind = element.ownerDocument.defaultView.getComputedStyle(element, one);
      return behind.content !== "none" && behind.position === "absolute" && parseFloat(behind.width) >= element.clientWidth * 0.9 && isPainted(behind);
    });
  /** Of the frames this page can't look into: where each is, for that frame's own `seen`. */
  const outside = new Map();
  const WHOLE = { x: 0, y: 0, scale: 1, clip: { left: 0, top: 0, right: Infinity, bottom: Infinity }, opacity: 1, card: null, widget: null, play: null };

  /** Hidden now by an animation that is about to show it. One that loops for ever, or is over, shows nothing more. */
  const isComing = (element) =>
    element.textContent.trim() !== "" &&
    element.getAnimations().some((one) => {
      const { endTime, delay } = one.effect.getComputedTiming();
      return one.playState === "running" && Number.isFinite(endTime) && delay - Number(one.currentTime ?? 0) < 3_000;
    });

  /** Every line of words anybody can see, and those that are about to come (`comes`, with no boxes). `at`: where this frame is on the page. */
  const seen = (at = WHOLE) => {
    const words = [];
    const painted = [];
    outside.clear();
    const visit = (element, now) => {
      const style = element.ownerDocument.defaultView.getComputedStyle(element);
      const opacity = now.opacity * Number(style.opacity);
      if (style.display === "none") return;
      const place = ({ left, top, right, bottom }) => ({
        left: now.x + left * now.scale,
        top: now.y + top * now.scale,
        right: now.x + right * now.scale,
        bottom: now.y + bottom * now.scale,
      });
      const rect = place(element.getBoundingClientRect());
      const { widget, play } = element.dataset ?? {};
      const next = { ...now, opacity, ...(widget === undefined ? {} : { widget, card: null }), ...(play === undefined ? {} : { play, card: null }) };
      if (opacity < 0.1) {
        const { widget, play, card } = next;
        if (isComing(element))
          words.push({
            words: element.textContent.replace(/\s+/g, " ").trim(),
            comes: true,
            cut: false,
            opacity: 0,
            size: 0,
            colour: "",
            font: "",
            boxes: [],
            whole: [],
            card,
            widget,
            play,
          });
        return;
      }
      const isRoot = element === element.ownerDocument.documentElement;
      const hides = style.overflowX !== "visible" || style.overflowY !== "visible";
      if (hides && !isRoot && style.display !== "inline" && style.display !== "contents") next.clip = within(now.clip, rect);
      // The widest thing that is drawn round the words: what everybody would call the card.
      if (next.card === null && (next.widget ?? next.play) !== null && isCard(element, style) && rect.right - rect.left > 40) next.card = rect;
      if (isPainted(style)) painted.push({ ...rect, widget: next.widget, play: next.play });
      if (element.localName === "iframe") {
        const scale = (next.scale * element.getBoundingClientRect().width) / (element.offsetWidth || 1);
        const inside = { ...next, x: rect.left, y: rect.top, scale, clip: within(next.clip, rect) };
        if (element.contentDocument) visit(element.contentDocument.documentElement, inside);
        else outside.set(element, inside);
        return;
      }
      const lines = style.display === "inline" ? element.parentElement : element;
      const { textOverflow, webkitLineClamp } = getComputedStyle(lines);
      // After so many lines too. A letter's own box reaches a little past a tight line, with nothing drawn there.
      const clamped = webkitLineClamp !== "none" && lines.scrollHeight > lines.clientHeight + parseFloat(style.fontSize) * 0.6;
      const cut = clamped || (textOverflow === "ellipsis" && lines.scrollWidth > lines.clientWidth + 1);
      for (const child of (element.shadowRoot ?? element).childNodes) {
        if (child.nodeType === 1) visit(child, next);
        if (child.nodeType !== 3 || child.data.trim() === "" || style.visibility !== "visible") continue;
        const range = child.ownerDocument.createRange();
        range.selectNodeContents(child);
        const all = [...range.getClientRects()].filter(({ width, height }) => width > 0 && height > 0).map(place);
        const boxes = all.map((box) => within(box, next.clip)).filter((box) => box.right - box.left > 1 && box.bottom - box.top > 1);
        if (boxes.length === 0) continue;
        words.push({
          words: child.data.replace(/\s+/g, " ").trim(),
          comes: false,
          cut,
          opacity: Math.round(opacity * 20) / 20,
          size: parseFloat(style.fontSize) * next.scale,
          colour: style.webkitTextFillColor || style.color,
          font: style.fontFamily,
          boxes,
          whole: all,
          card: next.card,
          widget: next.widget,
          play: next.play,
        });
      }
    };
    visit(document.documentElement, at);
    // Some cards are drawn beside their words, and lie behind them.
    const room = ({ left, top, right, bottom }) => (right - left) * (bottom - top);
    const isBehind = (one, { widget, play, boxes: [box] }) => {
      const [x, y] = [(box.left + box.right) / 2, (box.top + box.bottom) / 2];
      return one.widget === widget && one.play === play && one.left < x && one.right > x && one.top < y && one.bottom > y;
    };
    for (const one of words.filter(({ card, comes }) => card === null && !comes)) {
      const all = painted.filter((behind) => isBehind(behind, one) && room(behind) < room({ left: 0, top: 0, right: innerWidth, bottom: innerHeight }) * 0.9);
      const [largest] = all.sort((a, b) => room(b) - room(a));
      if (largest) one.card = { left: largest.left, top: largest.top, right: largest.right, bottom: largest.bottom };
    }
    return words;
  };

  /** How well the words in each box stand out in this picture of the page: the ratio everybody measures it by, 1 to 21. */
  const contrasts = async (picture, asked) => {
    const image = await createImageBitmap(await (await fetchPicture(picture)).blob());
    const canvas = new OffscreenCanvas(image.width, image.height).getContext("2d", { willReadFrequently: true });
    // A game that is neither light nor dark, where the overlay leaves it to be seen.
    canvas.fillStyle = "#777";
    canvas.fillRect(0, 0, image.width, image.height);
    canvas.drawImage(image, 0, 0);
    const light = ([r, g, b]) => {
      const [x, y, z] = [r, g, b].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * x + 0.7152 * y + 0.0722 * z;
    };
    const ratio = (a, b) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);
    return asked.map(({ left, top, right, bottom }) => {
      const [x, y] = [Math.max(0, Math.floor(left)), Math.max(0, Math.floor(top))];
      const [wide, high] = [Math.min(image.width, Math.ceil(right)) - x, Math.min(image.height, Math.ceil(bottom)) - y];
      if (wide < 1 || high < 1) return 1;
      const { data } = canvas.getImageData(x, y, wide, high);
      const counts = new Map();
      for (let i = 0; i < data.length; i += 4) {
        const key = (data[i] >> 4) * 256 + (data[i + 1] >> 4) * 16 + (data[i + 2] >> 4);
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      const colour = (key) => [key >> 8, (key >> 4) & 15, key & 15].map((v) => v * 17);
      const [[most]] = [...counts].sort((a, b) => b[1] - a[1]);
      // The letters: what stands out most of what there is enough of to be a letter.
      const enough = [...counts].filter(([, n]) => n >= wide * high * 0.02).map(([key]) => ratio(colour(key), colour(most)));
      return Math.max(1, ...enough);
    });
  };
  /** What each address of the page's own making is a picture of. */
  const made = new Map();
  const make = URL.createObjectURL.bind(URL);
  URL.createObjectURL = (what) => {
    const address = make(what);
    if (what instanceof Blob) made.set(address, what);
    return address;
  };
  /** The words and pictures in it, one after the other, however deep. */
  const leaves = (node) => (node.localName === "img" || node.nodeType === Node.TEXT_NODE ? [node] : [...node.childNodes].flatMap(leaves));
  const bytesOf = async (blob) => btoa(String.fromCharCode(...new Uint8Array(await blob.arrayBuffer())));
  const looksLike = async (selector, wanted) => {
    const all = roots().flatMap((root) => [...root.querySelectorAll(selector)]);
    const there = all.filter((one) => one.getClientRects().length > 0 && one.checkVisibility({ visibilityProperty: true }));
    return Promise.all(
      there.map(async (one) => {
        const style = one.ownerDocument.defaultView.getComputedStyle(one);
        const parts = leaves(one).map(async (node) => {
          if (node.localName !== "img") return { words: node.textContent };
          // One that can't be had has no size.
          if (node.naturalWidth === 0) return { words: "", picture: "" };
          return { words: "", picture: await bytesOf(made.get(node.src) ?? (await (await fetch(node.src)).blob())) };
        });
        return {
          style: Object.fromEntries(wanted.map((name) => [name, style.getPropertyValue(name)])),
          fonts: [...one.ownerDocument.fonts].filter(({ status }) => status === "loaded").map(({ family }) => family.replaceAll('"', "")),
          box: (({ left, top, right, bottom }) => ({ left, top, right, bottom }))(one.getBoundingClientRect()),
          isCut: one.scrollWidth > one.clientWidth + 1,
          parts: await Promise.all(parts),
          ...(one.localName === "canvas" ? { drawing: one.toDataURL() } : {}),
        };
      }),
    );
  };
  /** What moves now, and in which widget and animation: `at` has those of the frame itself. */
  const moving = (at = WHOLE) =>
    running().map((one) => {
      const its = { widget: null, play: null };
      let element = one.effect.target;
      while (element) {
        its.widget ??= element.dataset?.widget ?? null;
        its.play ??= element.dataset?.play ?? null;
        element = element.parentElement ?? element.getRootNode().host ?? element.ownerDocument.defaultView?.frameElement;
      }
      return { widget: its.widget ?? at.widget, play: its.play ?? at.play, ms: Number(one.effect.getComputedTiming().endTime) };
    });
  /** The page's own policy lets it fetch nothing of the test's. */
  const fetchPicture = (base64) => ({ blob: () => new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: "image/png" }) });

  globalThis.overlayThere = { begins, gives, rest, seen, moving, looksLike, contrasts, placeOf: (frame) => outside.get(frame) ?? null };
}
