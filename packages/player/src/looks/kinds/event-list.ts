import { eventListRows, type EventListProps } from "../../widgets/event-list.js";
import { lookItem, type LookNow } from "../look-now.js";

/** Null with no events, as the built-in list then shows nothing. */
export function eventListNow(p: EventListProps): LookNow | null {
  const rows = eventListRows(p);
  if (rows.length === 0) return null;
  return {
    texts: { label: p.title },
    vars: {},
    classes: [],
    newness: null,
    size: p.fontSize / 28,
    align: "left",
    newest: p.newest,
    lists: { event: rows.map((r) => lookItem(r.id, { name: r.name, amount: p.amounts ? r.amount : "" }, [r.kind], r.id)) },
  };
}
