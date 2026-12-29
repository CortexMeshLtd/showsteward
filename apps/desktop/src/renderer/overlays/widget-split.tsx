/**
 * One widget's settings in Overlay layouts (S-O03, S-O02): the settings themselves stand in the panel beside the picture, and
 * its live preview, large and with its tests, opens over the window from "Look closer". One component has both, so what a kind
 * keeps between them (a pretend heist, a sample alert) goes on.
 */
import { createContext, useContext, useId, useRef, type ReactElement, type ReactNode } from "react";
import { autofocus, Button, Dialog } from "@showsteward/ui";

export interface Closer {
  /** The widget's name in its layout. */
  readonly name: string;
  readonly open: boolean;
  readonly onClose: () => void;
}
/** Set by the panel the settings are in (widget-panel.tsx). */
export const CloserContext = createContext<Closer | null>(null);

export function WidgetSplit({ children, preview }: { children: ReactNode; preview: ReactNode }): ReactElement {
  const closer = useContext(CloserContext);
  return (
    <>
      <div className="col wl-settings">{children}</div>
      {closer?.open && (
        <CloserDialog name={closer.name} onClose={closer.onClose}>
          {preview}
        </CloserDialog>
      )}
    </>
  );
}

function CloserDialog({ name, onClose, children }: { name: string; onClose: () => void; children: ReactNode }): ReactElement {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <Dialog ref={dialog} className="dialog ovs-closer" labelledBy={id} onClose={onClose}>
      <div className="row">
        <h2 id={id} className="grow truncate">
          {name}
        </h2>
        <Button ref={autofocus} label="Close" icon="x" iconOnly variant="ghost" size="sm" onClick={() => dialog.current?.close("")} />
      </div>
      <div className="ovs-page">{children}</div>
    </Dialog>
  );
}
