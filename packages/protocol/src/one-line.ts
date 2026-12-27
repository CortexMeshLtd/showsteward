/**
 * Text from outside (viewers, donors, files, other programs) on its way to a line of ShowSteward's own:
 * it must not break the line, nor turn round what comes after it.
 */

/** The signs that turn the direction of the text after them: a name that ends in one draws "£10.00" as "00.01£". */
const DIRECTION = /[\u202A-\u202E\u2066-\u2069]/g;
// eslint-disable-next-line no-control-regex -- control characters are what is taken out
const BREAKS = /[\u0000-\u001F\u007F-\u009F\u2028\u2029]+/g;

/** Arabic and Hebrew are written the right way round without them. */
export const withoutDirection = (text: string): string => text.replace(DIRECTION, "");

/** The text with line breaks and other control characters as spaces, and nothing that turns its direction. */
export const oneLine = (text: string): string => withoutDirection(text).replace(BREAKS, " ");
