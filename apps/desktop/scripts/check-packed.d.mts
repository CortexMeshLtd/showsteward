/** The publisher every signed update must come from, as in the signing certificate. */
export const PUBLISHER: string;
/** The homes to look for on this computer: none on GitHub's, whose shared account names nobody. */
export function buildersFolders(env: Readonly<Record<string, string | undefined>>, homes: readonly string[]): readonly string[];
/** What is wrong with a packed app's files, in words; none: []. */
export function checkPacked(resources: string, homes: readonly string[]): string[];
/** What is wrong with the switches in Electron's program, in words; none: []. */
export function checkFuses(program: string): string[];
/** Whether a Windows program carries a signature. */
export function isSigned(program: string): boolean;
/** Whether a signed Windows app checks who signed its updates; fine: []. */
export function checkPublisher(program: string, appUpdateYml: string): string[];
