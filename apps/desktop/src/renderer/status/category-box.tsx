/**
 * A box for one of Twitch's categories, with its matches under it (D-23, S-41). A category typed without
 * picking it counts when Twitch has one of exactly that name; an empty box is no category.
 */
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactElement, type RefObject } from "react";
import type { StreamCategory } from "@showsteward/protocol";
import { Icon } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { exactCategory, typedCategory } from "./stream-info-format.js";

const SEARCH_WAIT_MS = 300;

export interface CategoryBoxModel {
  query: string;
  setQuery: (query: string) => void;
  /** Twitch's matches for `words`; null while none are shown. */
  found: { words: string; categories: StreamCategory[] } | null;
  pick: (category: StreamCategory | null) => void;
  /** The category the box means; "unknown" when Twitch has none of that name, and the box then has the focus. Throws when Twitch can't be asked. */
  read: () => Promise<StreamCategory | null | "unknown">;
  box: RefObject<HTMLInputElement | null>;
}

export function useCategoryBox(first: StreamCategory | null = null): CategoryBoxModel {
  const bridge = useBridge();
  const [chosen, setChosen] = useState(first);
  const [query, setQuery] = useState(first?.name ?? "");
  const [found, setFound] = useState<CategoryBoxModel["found"]>(null);
  const box = useRef<HTMLInputElement>(null);

  // Twitch's categories for the words typed, a moment after typing stops.
  useEffect(() => {
    if (query.trim() === "" || query === chosen?.name) {
      setFound(null);
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      bridge.request("streamInfo.searchCategories", { query }).then(
        ({ categories }) => live && setFound({ words: query, categories }),
        () => live && setFound({ words: query, categories: [] }),
      );
    }, SEARCH_WAIT_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the words typed start a search
  }, [query, bridge]);

  const pick = useCallback((category: StreamCategory | null): void => {
    setChosen(category);
    setQuery(category?.name ?? "");
    setFound(null);
  }, []);

  const read = async (): Promise<StreamCategory | null | "unknown"> => {
    const typed = typedCategory(query, chosen);
    if (typed !== "ask") return typed;
    const { categories } = await bridge.request("streamInfo.searchCategories", { query });
    const exact = exactCategory(query, categories);
    if (!exact) {
      setFound({ words: query, categories });
      box.current?.focus();
      return "unknown";
    }
    pick(exact);
    return exact;
  };

  return { query, setQuery, found, pick, read, box };
}

export function CategoryField({ model, problem }: { model: CategoryBoxModel; problem?: string | null }): ReactElement {
  const id = useId();
  const { query, found, pick } = model;
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    // The list may still be the one for what was typed before.
    if (found?.words === query && found.categories[0]) pick(found.categories[0]);
  };
  return (
    <div className="field si-category">
      <label htmlFor={`${id}-c`}>Category</label>
      <div className="search">
        <Icon name="search" size="sm" />
        <input
          id={`${id}-c`}
          ref={model.box}
          className="input"
          value={query}
          autoComplete="off"
          aria-autocomplete="list"
          aria-controls={`${id}-cl`}
          aria-expanded={found !== null && found.categories.length > 0}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? `${id}-p` : undefined}
          onChange={(e) => model.setQuery(e.currentTarget.value)}
          onKeyDown={onKeyDown}
        />
      </div>
      {found !== null && (
        <ul id={`${id}-cl`} className="si-results" aria-label="Twitch's categories">
          {found.categories.length === 0 ? (
            <li className="muted small">Twitch has no category like that.</li>
          ) : (
            found.categories.map((c) => (
              <li key={c.id}>
                <button type="button" className="si-result" onClick={() => pick(c)}>
                  {c.name}
                </button>
              </li>
            ))
          )}
        </ul>
      )}
      {problem && (
        <span id={`${id}-p`} className="help si-over" role="alert">
          {problem}
        </span>
      )}
    </div>
  );
}
