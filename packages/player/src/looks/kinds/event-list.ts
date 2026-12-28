import { EVENT_LIST_DEFAULTS, eventListRows, type EventListProps, type EventListShown } from "../../widgets/event-list.js";
import { lookItem, type LookNow } from "../look-now.js";

/** Null with no events. `shown`: what the widget itself has on show, which knows what has only just come. */
export function eventListNow(p: EventListProps, shown?: readonly EventListShown[]): LookNow | null {
  const all = shown ?? eventListRows(p).map((row) => ({ row, lit: false, leaving: false }));
  if (all.every((s) => s.leaving)) return null;
  return {
    texts: { label: p.title },
    vars: {},
    classes: [],
    newness: null,
    size: p.fontSize === EVENT_LIST_DEFAULTS.fontSize ? null : p.fontSize / EVENT_LIST_DEFAULTS.fontSize,
    align: "left",
    bySide: true,
    newest: p.newest,
    lists: {
      event: all.map(({ row, lit, leaving }) =>
        lookItem(row.id, { name: row.name, amount: p.amounts ? row.amount : "" }, [row.kind, ...(lit ? ["lit"] : []), ...(leaving ? ["leaving"] : [])], row.id),
      ),
    },
  };
}
