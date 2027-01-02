/** The app's own pause between two looks, handed to it from here: it goes by the pretend clock, as all of the app does. */
// eslint-disable-next-line showsteward/no-real-waiting -- in the scenario's pretend time: how long the app pauses
export const appSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
