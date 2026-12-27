/** What a new list of the web player's sites means for the panel and for what the sites left on this computer. */
import type { WebPlayerState } from "@showsteward/protocol";

export interface SiteList {
  /** `open`: the site that is open now. */
  take(state: WebPlayerState, open: string | null): { close: boolean; gone: string[] };
}

/**
 * While the settings file can't be read, the list is an older one, or only the built-in site. A site that is
 * missing from it has not been taken away: the last list that could be read stands.
 */
export function createSiteList(): SiteList {
  let known: string[] = [];
  return {
    take(state, open) {
      const site = state.sites.find((s) => s.id === open);
      const unread = state.sitesUnread === true;
      const close = open !== null && (!state.on || (site ? site.withdrawn !== null : !unread));
      if (unread) return { close, gone: [] };
      const now = state.sites.map((s) => s.id);
      const gone = known.filter((id) => !now.includes(id));
      known = now;
      return { close, gone };
    },
  };
}
