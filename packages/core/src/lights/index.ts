/** What the lights and other apps share (decision record 63): finding things on the network, and colours. */
export { mdnsBrowse, mdnsQuery, parseDnsResponse, servicesFrom, type DnsRecord, type MdnsBrowse, type MdnsService } from "./mdns.js";
export { hexToRgb, hexToXy, kelvinToMirek, whiteKelvin } from "./colour.js";
export { lightsServiceFrom } from "./environment.js";
export { lightsPutBackArea, PUT_BACK_STALE_MS, type KeptHaPutBack, type KeptHueLight, type KeptHuePutBack, type LightsPutBack } from "./put-back-area.js";
