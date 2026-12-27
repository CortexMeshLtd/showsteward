/** Home Assistant (S-54, S-17-ha; decision record 63). */
export { homeAssistantArea, type HomeAssistantSettings } from "./area.js";
export { normaliseAddress as homeAssistantAddress } from "./address.js";
export { createHomeAssistant, HA_SECRET, type HomeAssistant, type HomeAssistantDeps } from "./home-assistant.js";
export { createHomeAssistantHandlers } from "./handlers.js";
/** For another device on the home network with a certificate of its own (Hue): why one that is trusted isn't valid now. */
export { outOfDate, type OutOfDate } from "./certificate.js";
