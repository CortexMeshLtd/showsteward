/** `?raw` imports (Vite/Vitest only): the file's text. Used by tests, never by shipped code. */
declare module "*.css?raw" {
  const text: string;
  export default text;
}
