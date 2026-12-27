/** How to put Electron's program in, for a message. */
export const ELECTRON_INSTALL: string;
/** The Electron program for apps/desktop: the main checkout's in a worktree when the same version, else this copy's; null when there is none. */
export function electronProgram(root?: string): string | null;
/** The main checkout, when `root` is a git worktree; null in the main checkout itself. */
export function mainCheckout(root: string): string | null;
/** The program the electron package under `appDir` points to, with its version; null when it is not there. */
export function electronUnder(appDir: string): { exe: string; version: string } | null;
