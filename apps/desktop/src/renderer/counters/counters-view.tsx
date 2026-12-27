/**
 * Studio › Counters: the list (S-27, #counters) and the counter editor (S-28, #counters/new and
 * #counters/<id>). A new counter's editor stays the same page once the counter is made, so the
 * field being typed in keeps its focus.
 */
import { useEffect, useRef, useState, type ReactElement } from "react";
import { EmptyState } from "@showsteward/ui";
import { CounterEditor } from "./counter-editor.js";
import { counterRouteOf } from "./counters-format.js";
import { CountersListView } from "./counters-list.js";
import type { CountersData } from "./counters-data.js";

export function CountersView({ hash, data }: { hash: string; data: CountersData }): ReactElement {
  const route = counterRouteOf(hash);
  // The editor instance for a new counter: kept when #counters/new becomes #counters/<id>.
  const [madeFromNew, setMadeFromNew] = useState<string | null>(null);
  const editorKey = route.page === "new" ? "new" : route.page === "editor" && route.id === madeFromNew ? "new" : route.page === "editor" ? route.id : "list";

  const shown = useRef<string>("");
  useEffect(() => {
    if (shown.current === editorKey) return;
    shown.current = editorKey;
    if (editorKey === "list") document.getElementById("counters-title")?.focus({ preventScroll: true });
  }, [editorKey]);

  if (route.page === "list") return <CountersListView data={data} />;

  const counters = data.list?.counters ?? [];
  if (route.page === "editor") {
    const counter = counters.find((c) => c.id === route.id);
    if (!counter) {
      if (data.state.kind === "loading") return <div className="ctr-page" aria-busy="true" />;
      // Not read is not deleted.
      if (data.state.kind === "error") return <CountersListView data={data} />;
      return (
        <div className="ctr-page">
          <EmptyState
            icon="hash"
            title="That counter has been deleted"
            text="It is no longer in your counters."
            action={
              <a className="btn primary" href="#counters">
                Back to Counters
              </a>
            }
          />
        </div>
      );
    }
    return <CounterEditor key={editorKey} counter={counter} data={data} onCreated={() => undefined} />;
  }
  return (
    <CounterEditor
      key="new"
      counter={null}
      data={data}
      onCreated={(id) => {
        setMadeFromNew(id);
        // Replaced, not pushed, so Back goes to the list and not to an empty new counter.
        const oldURL = location.href;
        history.replaceState(null, "", `#counters/${encodeURIComponent(id)}`);
        window.dispatchEvent(new HashChangeEvent("hashchange", { oldURL, newURL: location.href }));
      }}
    />
  );
}
