/** What the streamer reads about Plex. Plain sentences; never an address, a code or a token. */
export const REASONS = {
  off: "Plex can't be used in this copy of ShowSteward.",
  noAnswer: "ShowSteward can't reach Plex's website. Check your internet connection and try again.",
  busy: "Plex is busy just now. Wait a minute, then try again.",
  notStarted: "Plex couldn't start the sign-in. Try again in a minute.",
  codeExpired: "The code ran out before it was approved. Start again to get a new one.",
  keyRefused: "Plex didn't accept this sign-in from ShowSteward. Start again to get a new code.",
  notSaved: "ShowSteward couldn't save the sign-in in your computer's password store, so it wasn't kept. Try again.",
  serverNotSaved: "ShowSteward couldn't save this server in your computer's password store. Try again.",
  notRemoved: "You're signed out, but ShowSteward couldn't remove the saved sign-in from your computer's password store. Try signing out again.",
  ended: "Plex ended this sign-in. That happens after a password change, or when ShowSteward is removed from your Plex account's devices.",
  missing: "ShowSteward couldn't find the saved sign-in on this computer.",
  unreadable: "ShowSteward couldn't read the saved sign-in from your computer's password store.",
  signedOut: "You're signed out of Plex.",
  signInAgain: "Sign in to Plex again to play this.",
  connecting: "ShowSteward is still connecting to your Plex server.",
  notIncluded: "It's in a Plex library that ShowSteward doesn't include.",
  noServer: "Choose a Plex server first.",
  notListed: "That server is no longer in the list. Look for your servers again.",
  libraryGone: "One of those libraries is no longer on your Plex server. Look at the list again.",
  unlisted: "Your Plex server no longer lists this library.",
  readStopped: "Your Plex server stopped answering. ShowSteward carries on from here in a minute.",
  gone: "It's no longer on your Plex server.",
  noFile: "Your Plex server has no file for this track.",
  notConverted: "Your Plex server couldn't convert this track to a format that can be played.",
  refusedTrack: "Your Plex server wouldn't play this track.",
  noAnswerTrack: "Your Plex server didn't answer in time.",
  playlistsOff: "Plex playlists are switched off.",
} as const;

export const offlineWords = (name: string): string => `Your Plex server "${name}" can't be reached.`;
export const startingWords = (name: string): string => `Your Plex server "${name}" is still starting up.`;
export const notAcceptedWords = (name: string): string => `Your Plex server "${name}" didn't accept your Plex sign-in.`;
export const noLongerYoursWords = (name: string): string => `"${name}" is no longer on your Plex account. Choose another server.`;
export const insecureWords = (name: string): string =>
  `"${name}" has no secure address. In Plex, open its Network settings and set "Secure connections" to Preferred.`;
export const refusedAwayWords = (name: string): string =>
  `"${name}" won't play music away from its home network. Its tracks are skipped, and your other music carries on.`;
