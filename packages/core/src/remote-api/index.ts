/**
 * The Remote API (decision record 12; roadmap 11.1; docs/v2/12-remote-api.md): token-checked HTTP
 * and a WebSocket state feed on 127.0.0.1, and on the home network while the web deck is on.
 */
export { createRemoteApi, remoteArea, type RemoteApi, type RemoteApiDeps } from "./remote-api.js";
export { createListener, CLOSE_REVOKED, type Listener, type ListenerClient, type ListenerDeps } from "./listener.js";
export { hostAllowed, isHomeAddress, lanAddresses, originAllowed } from "./access.js";
export { newRemoteToken, tokenDigest, tokenMatches } from "./tokens.js";
