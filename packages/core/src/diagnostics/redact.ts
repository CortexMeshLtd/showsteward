/**
 * Redaction for ShowSteward diagnostics. THIS FILE IS THE RULE LIST: review it here.
 *
 * Every log entry (message, fields, errors) and every support bundle passes through a Redactor.
 * Rules run in a fixed order, are plain regular expressions or set lookups, and never depend on
 * time or randomness, so the same input always gives the same output. Running a Redactor twice
 * over its own output changes nothing (placeholders never match a rule).
 *
 * 1. Keys (case-insensitive; `_`, `-`, `.` and spaces ignored, so `access_token`, `accessToken`
 *    and `Access-Token` are the same key). A matching key's value is replaced whole, including
 *    nested objects and arrays. `true`/`false`/`null` and "" are kept: they only say whether a
 *    value is present, which is useful and not secret.
 *    - secret:   see SECRET_KEY_EXACT and SECRET_KEY_SUFFIXES below.
 *    - personal: see PERSONAL_KEY_EXACT, PERSONAL_KEY_SUFFIXES and PERSONAL_KEY_PREFIXES below.
 * 2. Strings: every string value, every object key, log messages and error name/message/stack go
 *    through STRING_RULES, in the order listed there.
 * 3. Runtime secrets: exact values other modules register (`addSecret`) are removed wherever they
 *    appear, also in URL-encoded and JSON-escaped form. Values shorter than MIN_RUNTIME_SECRET
 *    characters are ignored, because removing them would shred ordinary text.
 * 4. The one thing let past "high-entropy": a run of a path whose every digit is in the names of the folders ShowSteward's
 *    own code is in. Any other digit in it, or a piece that looks random by itself, and it is judged as everything else is.
 */
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { looksLikeCredential, withoutTail } from "@showsteward/protocol";

/** Values under keys ending in one of these are secrets. */
export const SECRET_KEY_SUFFIXES: readonly string[] = [
  "token",
  "tokens", // access_token, refresh_token, verification_token, csrfToken, ...
  "secret",
  "secrets", // client_secret, webhookSecret
  "password",
  "passwords",
  "passwd",
  "passphrase",
  "apikey",
  "privatekey",
  "streamkey",
  "overlaykey",
  "accesskey",
  "secretkey",
  "signingkey",
  "authorization", // Authorization, Proxy-Authorization headers
  "cookie",
  "cookies", // Cookie, Set-Cookie
  "credential",
  "credentials",
  "signature", // Twitch-Eventsub-Message-Signature
];

/** Values under exactly these keys are secrets. */
export const SECRET_KEY_EXACT: readonly string[] = ["key", "auth", "pass", "pwd", "sig", "otp"];

/** Values under keys ending in one of these are personal data (Ko-fi sends all of them). */
export const PERSONAL_KEY_SUFFIXES: readonly string[] = [
  "email",
  "emails",
  "emailaddress",
  "phone",
  "phonenumber",
  "telephone",
  "mobilenumber",
  "streetaddress",
  "postaladdress",
  "homeaddress",
  "mailingaddress",
  "postcode",
  "postalcode",
  "zipcode",
];

/** Values under exactly these keys are personal data. `shipping` is Ko-fi's whole postal address. */
export const PERSONAL_KEY_EXACT: readonly string[] = [
  "address",
  "addresses",
  "shipping",
  "billing",
  "zip",
  "fullname",
  "realname",
  "legalname",
  "dob",
  "dateofbirth",
  "discorduserid",
  "discordusername",
];

/** Values under keys starting with one of these are personal data. */
export const PERSONAL_KEY_PREFIXES: readonly string[] = ["addressline"];

/** Runtime-registered secrets shorter than this are ignored. */
export const MIN_RUNTIME_SECRET = 6;

export interface StringRule {
  id: string;
  description: string;
  /** `ownFolder`: where the path of ShowSteward's own code is in the text (ownFolderPattern). */
  apply(text: string, ownFolder?: RegExp | null): string;
}

const rule = (id: string, description: string, pattern: RegExp, replace: string | ((match: string, ...groups: string[]) => string)): StringRule => ({
  id,
  description,
  apply: (text) => text.replace(pattern, replace as string),
});

/**
 * With ShowSteward in a folder like `E:/v2/proof2-a1b2`, every path in a stack looks random by the folder's own digits, and
 * the file names go with it. True for a run whose digits are all that folder's (`shadow`: the run with those left out). One
 * more digit anywhere, or a piece that looks random by itself (the folder's own name too), and it is taken out as ever.
 */
const onlyOwnFolder = (run: string, shadow: string): boolean =>
  run !== shadow && !/\d/.test(shadow) && !run.split(/[^A-Za-z0-9]+/).some((piece) => looksLikeCredential(piece));

/** String rules, applied in this order after runtime secrets. */
export const STRING_RULES: readonly StringRule[] = [
  rule("url-userinfo", "user:password@ in a URL becomes [redacted]@", /\b([a-z][a-z0-9+.-]*:\/\/)[^\s/?#@:]+:[^\s/?#@]+@/gi, "$1[redacted]@"),
  rule(
    "url-query-credential",
    "Credential query or fragment parameters (token, access_token, refresh_token, id_token, code, state, client_secret, secret, key, api_key, apikey, password, pwd, auth, sig, signature): the value becomes [redacted]. Covers the overlay URL's ?token=",
    /([?&#;](?:access_token|refresh_token|id_token|token|code|state|client_secret|secret|key|api_key|apikey|password|pwd|auth|sig|signature)=)[^&#\s"'<>]*/gi,
    "$1[redacted]",
  ),
  rule("twitch-oauth", "Twitch chat tokens oauth:<token> become oauth:[redacted]", /\boauth:[a-z0-9]{8,}/gi, "oauth:[redacted]"),
  rule(
    "auth-scheme",
    "Bearer / Basic / OAuth followed by a credential of 16+ characters: the credential becomes [redacted]",
    /\b(Bearer|Basic|OAuth)(\s+)[A-Za-z0-9\-._~+/]{16,}=*/gi,
    "$1$2[redacted]",
  ),
  rule(
    "jwt",
    "JWT-shaped strings (eyJ<header>.<payload>.<signature>) become [redacted:jwt]",
    /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g,
    "[redacted:jwt]",
  ),
  rule(
    "key-value-in-text",
    'In free text, <word ending in token|secret|password|passwd|apikey|api_key|authorization> followed by = or : and a value of 8+ characters: the value becomes [redacted]. Also catches JSON text such as {"access_token":"..."}',
    /\b([A-Za-z_-]*(?:token|secret|password|passwd|apikey|api_key|authorization))(["']?\s*[=:]\s*)(["']?)(?!(?:Bearer|Basic|OAuth)\b|\[redacted)([^\s"'&,;)}\]]{8,})/gi,
    "$1$2$3[redacted]",
  ),
  rule("email", "Email addresses become [redacted:email]", /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g, "[redacted:email]"),
  rule(
    "windows-user-path",
    "Windows profile folders C:\\Users\\<name> (any drive, either slash) become C:\\Users\\<user>",
    /\b([A-Za-z]:[\\/]+(?:Users|Documents and Settings)[\\/]+)(?:[^\\/\r\n"'<>|:*?]{1,64}(?=[\\/])|[^\s\\/"'<>|:*?]+)/gi,
    "$1<user>",
  ),
  rule(
    "unix-user-path",
    "macOS and Linux home folders /Users/<name> and /home/<name> become /Users/<user> and /home/<user> (not inside a web URL path)",
    /(?<![\w.%-])(\/(?:Users|home)\/)[^/\s"'<>]+/g,
    "$1<user>",
  ),
  {
    id: "high-entropy",
    description:
      "Long random-looking strings (32+ hex characters; 20+ letters and digits switching between the two at least 4 times; or 32+ base64 characters mixing both cases and digits) become [redacted:token]. UUIDs, all-digit IDs, words and names with a number in them are kept, and so are paths whose only digits are in the names of ShowSteward's own folders",
    apply: (text, ownFolder) => {
      const shadow = ownFolder ? text.replace(ownFolder, (folder) => folder.replace(/\d/g, "x")) : text;
      return text.replace(/[A-Za-z0-9+/_=-]{20,}/g, (run, at: number) =>
        looksLikeCredential(run) && !onlyOwnFolder(run, shadow.slice(at, at + run.length)) ? "[redacted:token]" : run,
      );
    },
  },
];

/** One line per rule, for review and for the support bundle manifest. */
export const REDACTION_RULES: readonly { id: string; description: string }[] = [
  {
    id: "secret-keys",
    description: `Values under keys ending in ${SECRET_KEY_SUFFIXES.join(", ")} or named ${SECRET_KEY_EXACT.join(", ")} become [redacted:secret]`,
  },
  {
    id: "personal-keys",
    description: `Values under keys ending in ${PERSONAL_KEY_SUFFIXES.join(", ")}, named ${PERSONAL_KEY_EXACT.join(", ")}, or starting with ${PERSONAL_KEY_PREFIXES.join(", ")} become [redacted:personal]`,
  },
  {
    id: "runtime-secrets",
    description: `Exact values registered at runtime (${MIN_RUNTIME_SECRET}+ characters), also URL-encoded or JSON-escaped, become [redacted:secret]`,
  },
  ...STRING_RULES.map(({ id, description }) => ({ id, description })),
];

const normaliseKey = (key: string): string => key.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Which kind of data a key holds, by name alone. */
export function classifyKey(key: string): "secret" | "personal" | null {
  const k = normaliseKey(key);
  if (!k) return null;
  if (SECRET_KEY_EXACT.includes(k) || SECRET_KEY_SUFFIXES.some((s) => k.endsWith(s))) return "secret";
  if (PERSONAL_KEY_EXACT.includes(k) || PERSONAL_KEY_SUFFIXES.some((s) => k.endsWith(s)) || PERSONAL_KEY_PREFIXES.some((p) => k.startsWith(p))) {
    return "personal";
  }
  return null;
}

const LIMITS = { depth: 8, arrayItems: 200, objectKeys: 200, stringChars: 8192, runtimeSecrets: 500 };

export interface Redactor {
  /** Register an exact secret (a token as it is loaded, a password as it is saved) to scrub everywhere. */
  addSecret(value: string | null | undefined): void;
  /** Redact one string. */
  string(text: string): string;
  /** Only the runtime-secret step, for text that is already redacted (a whole serialised bundle). */
  secretsOnly(text: string): string;
  /** A JSON-safe, redacted deep copy: Errors become {name, message, stack, code?, cause?}, cycles and depth are cut. */
  value(input: unknown): unknown;
  /** How many runtime secrets are registered (the values themselves are never exposed). */
  secretCount(): number;
}

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Finds the path of `folder`, or as many of its first folders as there are, written with forward slashes: as it is, and as
 * in a file: address. (With backslashes no two folders are in one run, so nothing is lost.) It looks for the path as the
 * rules before "high-entropy" leave it, so a user name in it is out already. Null when there is no such path.
 */
function ownFolderPattern(folder: string): RegExp | null {
  const windows = /^[A-Za-z]:[\\/]/.test(folder);
  if (!windows && !/^\/[^/]/.test(folder)) return null;
  const forms = [windows ? folder.replaceAll("\\", "/") : folder, pathToFileURL(folder, { windows }).pathname.slice(windows ? 1 : 0)];
  const patterns = forms.map((form) => {
    const seen = STRING_RULES.filter((r) => r.id !== "high-entropy").reduce((text, r) => r.apply(text), `${withoutTail(form, "/")}/`);
    const [root = "", ...folders] = seen.slice(0, -1).split("/");
    return escapeRegExp(root) + folders.reduceRight((inner, name) => `/${escapeRegExp(name)}${inner && `(?:${inner})?`}`, "");
  });
  return new RegExp(`(?<![\\w.%-])(?:${patterns.join("|")})(?=/)`, "gi");
}

/** `codeFolder`: where ShowSteward's own code is. Default: this file's folder. */
export function createRedactor({ codeFolder = path.dirname(fileURLToPath(import.meta.url)) }: { codeFolder?: string } = {}): Redactor {
  const ownFolder = ownFolderPattern(codeFolder);
  const secrets = new Set<string>(); // every form (raw, URL-encoded, JSON-escaped) of every value
  const registered = new Set<string>();
  let secretPattern: RegExp | null = null;
  let dirty = false;

  const secretsOnly = (text: string): string => {
    if (secrets.size === 0) return text;
    if (dirty) {
      const alternatives = [...secrets].sort((a, b) => b.length - a.length).map(escapeRegExp);
      secretPattern = new RegExp(alternatives.join("|"), "g");
      dirty = false;
    }
    return secretPattern ? text.replace(secretPattern, "[redacted:secret]") : text;
  };

  const string = (text: string): string => {
    let out = text.length > LIMITS.stringChars ? `${text.slice(0, LIMITS.stringChars)}…[truncated ${text.length - LIMITS.stringChars} chars]` : text;
    out = secretsOnly(out);
    if (out.length < 6) return out;
    for (const r of STRING_RULES) out = r.apply(out, ownFolder);
    return out;
  };

  const placeholder = (kind: "secret" | "personal", v: unknown): unknown => {
    if (v === null || v === undefined || typeof v === "boolean" || v === "") return v;
    return `[redacted:${kind}]`;
  };

  const walk = (v: unknown, depth: number, seen: WeakSet<object>): unknown => {
    switch (typeof v) {
      case "string":
        return string(v);
      case "number":
        return Number.isFinite(v) ? v : String(v);
      case "boolean":
      case "undefined":
        return v;
      case "bigint":
        return string(v.toString());
      case "symbol":
        return string(v.toString());
      case "function":
        return "[function]";
    }
    if (v === null) return null;
    const obj = v as object;
    if (seen.has(obj)) return "[circular]";
    if (depth >= LIMITS.depth) return "[too deep]";
    seen.add(obj);
    try {
      if (obj instanceof Date) return Number.isNaN(obj.getTime()) ? "Invalid Date" : obj.toISOString();
      if (obj instanceof Error) return walkError(obj, depth, seen);
      if (ArrayBuffer.isView(obj) || obj instanceof ArrayBuffer) return `[binary ${obj.byteLength} bytes]`;
      if (obj instanceof Map)
        return walkEntries(
          [...obj.entries()].map(([k, val]) => [String(k), val]),
          depth,
          seen,
        );
      if (obj instanceof Set) return walkArray([...obj], depth, seen);
      if (Array.isArray(obj)) return walkArray(obj, depth, seen);
      return walkEntries(Object.entries(obj), depth, seen);
    } finally {
      seen.delete(obj);
    }
  };

  const walkArray = (arr: readonly unknown[], depth: number, seen: WeakSet<object>): unknown[] => {
    const out = arr.slice(0, LIMITS.arrayItems).map((item) => walk(item, depth + 1, seen));
    if (arr.length > LIMITS.arrayItems) out.push(`[${arr.length - LIMITS.arrayItems} more items]`);
    return out;
  };

  const walkEntries = (entries: [string, unknown][], depth: number, seen: WeakSet<object>): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    for (const [key, val] of entries.slice(0, LIMITS.objectKeys)) {
      const kind = classifyKey(key);
      out[string(key)] = kind ? placeholder(kind, val) : walk(val, depth + 1, seen);
    }
    if (entries.length > LIMITS.objectKeys) out["[more keys]"] = entries.length - LIMITS.objectKeys;
    return out;
  };

  const walkError = (err: Error, depth: number, seen: WeakSet<object>): Record<string, unknown> => {
    const out: Record<string, unknown> = { name: string(err.name), message: string(err.message) };
    if (err.stack) out.stack = string(err.stack);
    const code = (err as { code?: unknown }).code;
    if (typeof code === "string" || typeof code === "number") out.code = walk(code, depth + 1, seen);
    if (err.cause !== undefined) out.cause = walk(err.cause, depth + 1, seen);
    if (err instanceof AggregateError) out.errors = walkArray(err.errors as unknown[], depth, seen);
    return out;
  };

  return {
    addSecret(value) {
      if (typeof value !== "string" || value.length < MIN_RUNTIME_SECRET) return;
      registered.add(value);
      if (registered.size > LIMITS.runtimeSecrets) registered.delete(registered.values().next().value as string);
      const forms = new Set([value, encodeURIComponent(value), JSON.stringify(value).slice(1, -1)]);
      for (const form of forms) {
        if (secrets.has(form)) continue;
        if (secrets.size >= LIMITS.runtimeSecrets) secrets.delete(secrets.values().next().value as string);
        secrets.add(form);
        dirty = true;
      }
    },
    string: (text) => string(String(text)),
    secretsOnly,
    value: (input) => walk(input, 0, new WeakSet()),
    secretCount: () => registered.size,
  };
}
