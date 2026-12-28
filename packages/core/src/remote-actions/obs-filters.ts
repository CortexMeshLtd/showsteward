/**
 * Which of OBS's filters are on, for the state feed: a deck's "Turn a filter on or off" key is lit from it.
 *
 * Nothing is read from OBS until a deck first asks. Then every source's, scene's and group's filters are read once, and again when
 * a source or a filter comes, goes or gets another name; one turned on or off is noted from OBS's own event.
 */
import { REMOTE_FILTERS, REMOTE_LIMITS, type RemoteFilter } from "@showsteward/protocol";
import { ObsError, type Obs, type ObsData } from "../obs/index.js";
import type { Logger, Schedule } from "../ports/index.js";

export interface ObsFiltersDeps {
  obs: Pick<Obs, "call" | "state" | "subscribe" | "onEvent">;
  schedule: Schedule;
  logger: Logger;
  onChange: () => void;
}

export interface ObsFilters {
  start(): () => void;
  /** Those known now. The first call starts the reading: `onChange` says when there is more. */
  list(): RemoteFilter[];
}

/** Several sources or filters often change together. */
const SETTLE_MS = 300;
const RETRY_MS = 5_000;
/** OBS is asked about this many sources at a time. */
const AT_ONCE = 20;
const READ_AGAIN =
  /^(CurrentSceneCollectionChanged|Input(Created|Removed|NameChanged)|Scene(Created|Removed|NameChanged)|SourceFilter(Created|Removed|NameChanged|ListReindexed))$/;

const usable = (name: unknown): name is string => typeof name === "string" && name.length > 0 && name.length <= REMOTE_LIMITS.target;
const rows = (value: unknown): ObsData[] => (Array.isArray(value) ? value.filter((v): v is ObsData => typeof v === "object" && v !== null) : []);

export function createObsFilters({ obs, schedule, logger, onChange }: ObsFiltersDeps): ObsFilters {
  const log = logger.child("remote");
  let wanted = false;
  let connected = obs.state().status === "connected";
  let filters: RemoteFilter[] = [];
  let cancel: (() => void) | null = null;
  /** What was heard since the last reading began makes that reading old. */
  let heard = 0;
  let reading = false;

  function set(next: RemoteFilter[]): void {
    if (JSON.stringify(next) === JSON.stringify(filters)) return;
    filters = next;
    onChange();
  }

  function readLater(ms: number): void {
    heard++;
    cancel?.();
    cancel = null;
    if (!wanted || !connected || reading) return;
    cancel = schedule(() => {
      cancel = null;
      void read();
    }, ms);
  }

  async function filtersOf(source: string): Promise<RemoteFilter[]> {
    try {
      const { filters: found } = await obs.call("GetSourceFilterList", { sourceName: source });
      return rows(found).flatMap((f) => (usable(f.filterName) ? [{ source, name: f.filterName, on: f.filterEnabled === true }] : []));
    } catch (err) {
      if (err instanceof ObsError && err.code === "not-found") return []; // it has just gone
      throw err;
    }
  }

  async function read(): Promise<void> {
    const from = heard;
    reading = true;
    let again: number | null = null;
    try {
      const [inputs, scenes, groups] = await Promise.all([obs.call("GetInputList"), obs.call("GetSceneList"), obs.call("GetGroupList")]);
      const names = [
        ...rows(inputs.inputs).map((i) => i.inputName),
        ...rows(scenes.scenes).map((s) => s.sceneName),
        ...(Array.isArray(groups.groups) ? (groups.groups as unknown[]) : []),
      ].filter(usable);
      const found: RemoteFilter[] = [];
      for (let at = 0; at < names.length && found.length < REMOTE_FILTERS; at += AT_ONCE)
        found.push(...(await Promise.all(names.slice(at, at + AT_ONCE).map(filtersOf))).flat());
      if (heard === from) set(found.slice(0, REMOTE_FILTERS));
      else again = SETTLE_MS;
    } catch (err) {
      again = RETRY_MS;
      if (connected) log.info("OBS's filters could not be read yet", { error: err });
    } finally {
      reading = false;
    }
    if (again !== null) readLater(again);
  }

  function onEvent(type: string, data: ObsData): void {
    if (type === "SourceFilterEnableStateChanged") {
      const on = data.filterEnabled === true;
      // A reading under way may have asked about it before this.
      if (reading) heard++;
      set(filters.map((f) => (f.source === data.sourceName && f.name === data.filterName ? { ...f, on } : f)));
    } else if (READ_AGAIN.test(type)) readLater(SETTLE_MS);
  }

  return {
    start() {
      const stops = [
        obs.onEvent(onEvent),
        obs.subscribe(({ status }) => {
          const is = status === "connected";
          if (is === connected) return;
          connected = is;
          if (!is) set([]);
          readLater(0);
        }),
      ];
      return () => {
        connected = false;
        cancel?.();
        for (const stop of stops) stop();
      };
    },
    list() {
      if (!wanted) {
        wanted = true;
        readLater(0);
      }
      return filters;
    },
  };
}
