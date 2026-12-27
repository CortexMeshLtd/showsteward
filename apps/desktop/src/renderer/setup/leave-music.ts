/** What the wizard's two pages after W-11 share. */
import { afterMusicPage } from "./media-format.js";
import type { SetupStepProps } from "./setup-step.js";

/** Continue and Skip on W-12 and W-13. Both lead to the same place; what is set up says whether the step is done. */
export function leaveMusicPage({ page, setup, go, done, skip }: SetupStepProps, setUp: boolean): void {
  const to = afterMusicPage(page, setup.music, setUp);
  if (to === "done") void done();
  else if (to === "skipped") void skip();
  else go(to);
}
