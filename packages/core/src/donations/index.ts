/** Donation and charity services (milestone M10). */
export { donationLogArea, donationsArea, type DonationLog, type DonationsSettings, type KeptDonation, type ServiceLog } from "./area.js";
export { createAlertDesk, type AlertDeskDeps } from "./alert-desk.js";
export { currencyOf } from "./currency.js";
export { createDonations, type DonationAlerts, type Donations, type DonationsDeps } from "./donations.js";
export { createKofi, type Kofi, type KofiDeps } from "./kofi.js";
// Throne (decision 110).
export type { LinkDeps } from "./service-link.js";
export { createThrone, type Throne } from "./throne.js";
// Buy Me a Coffee (decision 111).
export { createBmac, type Bmac } from "./bmac.js";
export { askOnInternet, createGiftPictures, GIFT_PICTURES_MOUNT, type AskPicture, type GiftPictures } from "./gift-pictures.js";
// Patreon and Fourthwall (decision record 65).
export { createFourthwall, FOURTHWALL_CAUGHT_UP, recentFourthwallEvents, type Fourthwall } from "./fourthwall.js";
export { createPatreon, type Patreon } from "./patreon.js";
export { createSupporters, supportersArea, type Supporters, type SupportersSettings } from "./supporters.js";
// The browser coming back to this computer after signing in (also Home Assistant's sign-in, decision record 63).
export { openBrowserReturn, type BrowserReturn, type Returned } from "./browser-return.js";
export { OFF_STATE, type AdapterState, type DonationAdapter, type DonationSink, type IncomingDonation } from "./types.js";
// Tiltify, DonorDrive and Twitch charity.
export { charitiesArea, type CharitiesSettings } from "./charities-area.js";
export { charityGoalService, withCharityGoals, type CharitySource, type CharitySources } from "./charity-goals.js";
export { createDonorDrive, type DonorDrive, type DonorDriveDeps } from "./donordrive.js";
export { baseOf, relayReady, serviceFrom, servicesReadyFrom, type ServiceMode } from "./service-environment.js";
// Streamlabs (decision record 65).
export { createStreamlabs, type Streamlabs, type StreamlabsDeps } from "./streamlabs.js";
export { FOURTHWALL_MATCH_MS, type FourthwallSeen, type RecentFourthwall } from "./streamlabs-events.js";
export { createTiltify, type Tiltify, type TiltifyDeps } from "./tiltify.js";
export { createTwitchCharity, type TwitchCharity, type TwitchCharityDeps } from "./twitch-charity.js";
// StreamElements tips (decision 65).
export { createStreamElements, type StreamElements, type StreamElementsDeps } from "./streamelements.js";
