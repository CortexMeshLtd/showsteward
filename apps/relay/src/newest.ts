import { RELAY_LIMITS, type RelayService } from "@showsteward/protocol/relay";

/**
 * Which of an account's installs, the oldest first, a new one for this service leaves no room for. A service sends to the newest
 * link the streamer gave it, so the oldest are the ones out of use. Each service's are counted apart.
 */
export const noRoomFor = (made: readonly { id: string; service: RelayService }[], service: RelayService): string[] =>
  made
    .filter((one) => one.service === service)
    .slice(0, -RELAY_LIMITS.installsOfAKind)
    .map((one) => one.id);
