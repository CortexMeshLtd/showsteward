// The page of "ShowSteward Mix" in OBS: plays what the engine sends, and connects again by itself for as long as it is open.
/* global addEventListener, AudioContext, AudioWorkletNode, location, setTimeout, URLSearchParams, WebSocket */
const audio = new AudioContext({ sampleRate: 48000, latencyHint: "interactive" });
await audio.audioWorklet.addModule("/feed.js");
const feed = new AudioWorkletNode(audio, "feed", { numberOfInputs: 0, outputChannelCount: [2] });
feed.connect(audio.destination);
const wake = () => void audio.resume();
audio.addEventListener("statechange", () => audio.state !== "running" && wake());
addEventListener("pointerdown", wake);
wake();

// The key goes beside the address, not in it: a browser writes the address of a connection that fails to its console, which OBS puts in its log.
const key = new URLSearchParams(location.search).get("key") ?? "";
function connect() {
  const socket = new WebSocket(`ws://${location.host}/sound/mix`, key === "" ? [] : [key]);
  socket.binaryType = "arraybuffer";
  socket.onmessage = ({ data }) => feed.port.postMessage(data, [data]);
  socket.onclose = () => setTimeout(connect, 500);
}
connect();
