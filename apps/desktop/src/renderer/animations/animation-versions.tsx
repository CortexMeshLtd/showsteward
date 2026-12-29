/**
 * The earlier versions of an animation's HTML (S-O87, stored locally): each save puts the one before it aside, the last twenty of
 * them. One beside what is saved now, the lines that putting it back would change, and putting it back, which is typed into the
 * editor and goes on stream only with Save.
 */
import { useEffect, useMemo, useState, type ReactElement } from "react";
import type { AnimationEntry, HtmlAnimation, PlayerTheme } from "@showsteward/protocol";
import { Button, EmptyState, PageHeader, useConfirm, useToaster, type Crumb } from "@showsteward/ui";
import { TimeLine, useAlertClock } from "../alert-looks/time-line.js";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { useNow } from "../connections/use-now.js";
import { whenWords } from "../overlays/looks-format.js";
import { VersionDiff, VersionList } from "../overlays/version-parts.js";
import { changedTab } from "../widget-looks/suggestion-format.js";
import { animationRoute } from "./animation-routes.js";
import { DocumentStage } from "./document-stage.js";

interface Version {
  readonly number: number;
  readonly at: number;
}
interface Read {
  readonly now: { readonly document: HtmlAnimation; readonly updatedAt: number };
  /** Newest first, the one that is saved now before them. */
  readonly versions: readonly Version[];
  /** Something is typed in its editor that hasn't been saved. */
  readonly unsaved: boolean;
}

export function AnimationVersionsPage({ entry, theme, crumbs }: { entry: AnimationEntry; theme: PlayerTheme | null; crumbs: readonly Crumb[] }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const clockNow = useNow(60_000);
  const clock = useAlertClock();
  const [read, setRead] = useState<Read | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const [kept, setKept] = useState<ReadonlyMap<number, HtmlAnimation>>(new Map());
  const [tab, setTab] = useState<{ readonly number: number; readonly kind: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, dialog] = useConfirm();
  const { id, updatedAt } = entry;

  useEffect(() => {
    let here = true;
    Promise.all([bridge.request("animations.open", { id }), bridge.request("animationHistory.get", { id })]).then(
      ([now, { versions, draft }]) => {
        if (!here) return;
        if (now?.document.kind !== "html") return setFailed("Only an animation made of HTML has earlier versions.");
        const { document } = now;
        setRead({
          now: { document, updatedAt: now.updatedAt },
          versions: [{ number: (versions[0]?.number ?? 0) + 1, at: now.updatedAt }, ...versions],
          unsaved: draft !== null,
        });
      },
      (err: unknown) => here && setFailed(failureText(err, "change")),
    );
    return () => {
      here = false;
    };
  }, [bridge, id, updatedAt]);

  const newest = read?.versions[0]?.number ?? 0;
  // The one before the newest: what somebody opens this page for.
  const number = read?.versions.find((v) => v.number === chosen)?.number ?? read?.versions[1]?.number ?? newest;
  const old = number !== newest;
  const document = old ? (kept.get(number) ?? null) : (read?.now.document ?? null);
  useEffect(() => {
    if (!read || !old || kept.has(number)) return;
    let here = true;
    bridge.request("animationHistory.version", { id, number }).then(
      (version) => here && version.kind === "html" && setKept((all) => new Map(all).set(number, version)),
      (err: unknown) => here && setFailed(failureText(err, "change")),
    );
    return () => {
      here = false;
    };
  }, [bridge, read, old, kept, id, number]);

  const kind = useMemo(() => (tab?.number === number ? tab.kind : changedTab(read?.now.document ?? null, document)), [tab, number, read, document]);

  const putBack = async (): Promise<void> => {
    if (!read || !document || busy) return;
    if (
      read.unsaved &&
      !(await confirm({
        title: `Put version ${number} back over what you typed?`,
        body: "You have changes in the editor that aren't saved. This version takes their place, and they can't be brought back.",
        confirmLabel: `Put version ${number} back`,
      }))
    )
      return;
    setBusy(true);
    try {
      const { html, css } = document;
      const now = read.now.document;
      await bridge.request("animationHistory.keepDraft", {
        id,
        draft: { html, css, document: { ...document, id: now.id, name: now.name }, madeFrom: read.now.updatedAt },
      });
      toaster.show({ kind: "done", title: `Version ${number} is back in the editor`, text: "Save puts it on your stream." });
      location.hash = animationRoute(entry);
    } catch (err) {
      toaster.show({ kind: "problem", title: "It wasn't put back", text: failureText(err, "save") });
      setBusy(false);
    }
  };

  return (
    <div className="af-page">
      <PageHeader
        crumbs={crumbs}
        title="Earlier versions"
        lead={
          <>
            The last twenty of <span translate="no">{entry.name}</span> are kept, stored locally.
          </>
        }
      />
      {!read ? (
        <p className="muted" role="status">
          {failed ?? "Reading them…"}
        </p>
      ) : read.versions.length < 2 ? (
        <EmptyState icon="history" title="No earlier versions yet" text="Each time you save, the version before it is kept here." />
      ) : (
        <div className="wl-vgrid af-versions">
          <VersionList
            versions={read.versions}
            chosen={number}
            live={newest}
            words={(v) => (v.number === newest ? `Saved now · ${whenWords(v.at, clockNow)}` : whenWords(v.at, clockNow))}
            onChoose={setChosen}
          />
          <div className="wl-vmain">
            <div className="wl-cmp">
              <div className="col">
                <h2 className="af-ide-cap">Version {number}</h2>
                {document ? (
                  <DocumentStage doc={document} theme={theme} clock={clock} label={`${entry.name}, version ${number}`} />
                ) : (
                  <p className="muted">{failed ?? "Reading it…"}</p>
                )}
              </div>
              <div className="col">
                <h2 className="af-ide-cap">Saved now: version {newest}</h2>
                <DocumentStage doc={read.now.document} theme={theme} clock={clock} leads={false} label={`${entry.name}, version ${newest}`} />
              </div>
            </div>
            <TimeLine clock={clock} label="Time in both" />
            <VersionDiff
              title={old ? `What putting version ${number} back would change` : "This is the version that is saved now"}
              before={read.now.document}
              after={document}
              kind={kind}
              onKind={(next) => setTab({ number, kind: next })}
            />
            <div className="row wrap wl-vfoot">
              <span className="small muted grow">It goes in the editor. Nothing changes on stream until you save it there.</span>
              <Button
                variant="primary"
                icon="history"
                label={`Put version ${number} back`}
                busy={busy}
                disabled={!old || !document}
                onClick={() => void putBack()}
              />
            </div>
          </div>
        </div>
      )}
      {dialog}
    </div>
  );
}
