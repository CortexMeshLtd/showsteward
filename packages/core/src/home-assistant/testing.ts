/** Stand-ins for this module's tests, other modules' and the plan suite. Never in the shipped app (packaging stops on one). */
export { createFakeHomeAssistant, type FakeHomeAssistant, type FakeHaCall, type FakeHaLight, type HaCert } from "./fake-home-assistant.js";
export { PRETEND_HA_CERTS } from "./test-certs.js";
