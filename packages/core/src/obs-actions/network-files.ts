/**
 * Files on another computer. Windows signs in to whatever server a path like \\server\share names, so a
 * rule that came from somebody else could send the streamer's sign-in anywhere on the internet.
 */
import { serverOf } from "@showsteward/protocol";

function isOnOwnNetwork(server: string): boolean {
  const name = (server.split("@")[0] ?? "").toLowerCase(); // "server@SSL" is a web address's way to say it
  const numbers = name.split(".");
  if (numbers.length === 4 && numbers.every((n) => /^(?:0|[1-9]\d{0,2})$/.test(n) && Number(n) <= 255)) {
    const [a, b] = numbers.map(Number) as [number, number];
    return a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254);
  }
  // A name with no dots is a computer at home, unless it is an address written as one number.
  if (/^[a-z0-9_-]+$/.test(name)) return /[a-z]/.test(name) && !/^0x/.test(name);
  return /^[a-z0-9_.-]+\.(?:local|lan|home|internal|home\.arpa)$/.test(name);
}

/** Whether opening `file` would reach a computer that is not on the streamer's own network. */
export function isFarAway(file: string, platform: NodeJS.Platform = process.platform): boolean {
  if (platform !== "win32") return false;
  const server = serverOf(file);
  return server !== null && !isOnOwnNetwork(server);
}
