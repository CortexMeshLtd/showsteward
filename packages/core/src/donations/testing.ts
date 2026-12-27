/** Stand-ins for this module's tests, other modules' and the plan suite. Never in the shipped app (packaging stops on one). */
export { createFakeRelay, kofiSample, type FakeRelay, type FakeRelayOptions } from "./fake-relay.js";
export { createFakeDonorDrive, type FakeDonorDrive, type FakeDonorDrivePage } from "./fake-donordrive.js";
export { createFakeTiltify, type FakeTiltify, type FakeTiltifyCampaign } from "./fake-tiltify.js";
export { createFakeStreamElements, type FakeSeChannel, type FakeSeTip, type FakeStreamElements } from "./fake-streamelements.js";
export { createFakeStreamlabs, type FakeStreamlabs, type FakeStreamlabsTip } from "./fake-streamlabs.js";
export { createFakePatreon, type FakePatreon, type FakePatron } from "./fake-patreon.js";
export { createFakeFourthwall, fourthwallData, FOURTHWALL_PRIVATE, type FakeFourthwall } from "./fake-fourthwall.js";
