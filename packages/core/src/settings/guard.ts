/**
 * Credential-key guard: a safety net that keeps secrets out of settings documents.
 * The real defence is that tokens go through the SecretStore; this only catches mistakes.
 *
 * Rule: an object key whose name, lower-cased with punctuation removed, ENDS in one of the
 * words below, holding a NON-EMPTY STRING, is flagged. So `accessToken: "abc"`,
 * `obs.password: "x"` and `kofi.verificationToken: "y"` are flagged, while `tokenCount: 3`,
 * `showPassword: true` and `hasToken: false` are not. An area can allow specific key names
 * (`allowCredentialKeys`) for a genuine false positive.
 */
const CREDENTIAL_KEY = /(token|secret|password|passwd|passphrase|apikey|privatekey|credential|credentials|authorization|cookie)$/;

const normalise = (key: string): string => key.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Returns the dotted key paths (never the values) of credential-looking entries in `value`. */
export function findCredentialKeys(value: unknown, allowKeys: readonly string[] = []): string[] {
  const allowed = new Set(allowKeys.map(normalise));
  const found: string[] = [];
  const walk = (node: unknown, path: string): void => {
    if (Array.isArray(node)) {
      node.forEach((item, i) => walk(item, `${path}[${i}]`));
      return;
    }
    if (node === null || typeof node !== "object") return;
    for (const [key, child] of Object.entries(node)) {
      const childPath = path ? `${path}.${key}` : key;
      const norm = normalise(key);
      if (typeof child === "string" && child.length > 0 && CREDENTIAL_KEY.test(norm) && !allowed.has(norm)) {
        found.push(childPath);
      }
      walk(child, childPath);
    }
  };
  walk(value, "");
  return found;
}
