/**
 * The connection to the mixer's engine (decision 81), in a worker of its own: a page that is busy drawing an alert would hold
 * the sound up. Copied beside the overlay's and the music's pages by scripts/build-page.mjs, and started by
 * src/mixer-link/outlet.ts, which sends { port } once (to mixer-sound.js, which says what goes over it) and { url } for each link
 * the Core gives; null: there is none.
 *
 * It says "closed" the moment the connection has gone, and tries again for as long as there is a link.
 *
 * The key goes beside the address and not in it: a browser writes the address of every connection that fails to its console,
 * and OBS writes that to its log, which people share.
 */
/* global clearTimeout, self, setTimeout, URL, WebSocket */
const AGAIN_MS = 2000;
/** 200 ms of sound the engine hasn't read. It stands still, and the page has to play for itself. */
const MOST_WAITING = 48000 * 2 * 4 * 0.2;

let sound = null;
let link = null;
let socket = null;
let timer = 0;

self.onmessage = ({ data }) => {
  if (data.port) {
    sound = data.port;
    sound.onmessage = ({ data: block }) => take(block);
    return;
  }
  if (data.url === link) return;
  link = data.url;
  leave();
  if (link !== null) connect();
};

function connect() {
  let mine;
  try {
    const address = new URL(link);
    const key = address.searchParams.get("key") ?? "";
    address.search = "";
    mine = new WebSocket(address.href, key === "" ? [] : [key]);
  } catch {
    // Not an address. The next link may be.
    return;
  }
  socket = mine;
  mine.binaryType = "arraybuffer";
  // One that never answers is tried again like one that fails.
  timer = setTimeout(() => lost(mine), AGAIN_MS);
  mine.onopen = () => {
    if (mine !== socket) return;
    clearTimeout(timer);
    sound.postMessage("open");
  };
  mine.onmessage = ({ data }) => {
    if (mine === socket && data instanceof ArrayBuffer) sound.postMessage(data, [data]);
  };
  mine.onclose = () => lost(mine);
}

function lost(which) {
  if (which !== socket) return;
  leave();
  timer = setTimeout(connect, AGAIN_MS);
}

function leave() {
  clearTimeout(timer);
  const old = socket;
  socket = null;
  sound.postMessage("closed");
  old?.close();
}

function take(block) {
  if (socket?.readyState === WebSocket.OPEN) {
    if (socket.bufferedAmount > MOST_WAITING) lost(socket);
    else socket.send(block);
  }
  sound.postMessage({ free: block }, [block]);
}
