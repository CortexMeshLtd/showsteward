/** What every page of the setup wizard is given. `setup-app.tsx` makes it. */
import type { SetupState } from "@showsteward/protocol";
import type { ConnectionState } from "../../bridge/api.js";
import type { SetupPage } from "./routes.js";

export interface SetupStepProps {
  page: SetupPage;
  connection: ConnectionState | null;
  setup: SetupState;
  /** The page before this one. */
  back: () => void;
  /** The page after this one, with nothing marked (from one page of a step to its next). */
  next: () => void;
  /** Continue from a step's last page: the step is done, and the next step opens. */
  done: () => Promise<void>;
  /** Skip for now: the step is skipped (unless it was done before), and the next step opens. */
  skip: () => Promise<void>;
  /** Any page, for "Set up" and "Review" on W-16. */
  go: (page: SetupPage) => void;
}
