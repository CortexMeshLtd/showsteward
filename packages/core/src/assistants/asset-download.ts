/**
 * One file from the internet for the media library, from an address the streamer said yes to on the PC (add_assets, decision
 * 79). Only https, also where it is sent on to; never this computer or one on the home network, which an assistant must not
 * reach through ShowSteward; no more than ASSISTANT_FILE_LIMITS.downloadBytes. What it is gets checked by the media library.
 */
import { writeFile } from "node:fs/promises";
import { ASSISTANT_FILE_LIMITS } from "@showsteward/protocol";
import { addressesOf, isAtHome, sendTo, type HostAddress } from "../web-and-programs/index.js";

export interface DownloadDeps {
  /** One request to the addresses given and no other. */
  send?: typeof sendTo;
  /** Every address the host of a URL has. */
  addresses?: typeof addressesOf;
}
export type Download = (url: string, to: string) => Promise<void>;

const MB = 1024 * 1024;
const MAX_SENT_ON = 5;

/** What is wrong with an address before anything is asked for, in plain words; null when it can be tried. */
export function downloadProblem(address: string): string | null {
  const url = URL.canParse(address) ? new URL(address) : null;
  if (url?.protocol !== "https:") return "Only a full https:// address can be downloaded.";
  if (url.username || url.password) return "An address with a user name or password in it can't be downloaded.";
  return null;
}

export function createDownload(deps: DownloadDeps = {}): Download {
  const send = deps.send ?? sendTo;
  const lookup = deps.addresses ?? addressesOf;

  /** The addresses judged are the ones asked: a name may give another one a moment later. */
  async function publicAddresses(url: string): Promise<readonly HostAddress[]> {
    const addresses = await lookup(url).catch(() => []);
    if (addresses.length === 0) throw new Error(`ShowSteward couldn't find ${new URL(url).hostname}.`);
    if (addresses.some(({ address }) => isAtHome(address))) throw new Error("That address is on this computer or the home network, not the internet.");
    return addresses;
  }

  return async (address, to) => {
    const signal = AbortSignal.timeout(ASSISTANT_FILE_LIMITS.downloadMs);
    let url = address;
    for (let sentOn = 0; ; sentOn++) {
      const problem = downloadProblem(url);
      if (problem) throw new Error(sentOn === 0 ? problem : "It was sent on to an address that can't be downloaded.");
      const addresses = await publicAddresses(url);
      const { hostname } = new URL(url);
      const couldNot = (): Error => new Error(signal.aborted ? `${hostname} took too long to send it.` : `ShowSteward couldn't download it from ${hostname}.`);
      const response = await send(url, addresses, { method: "GET", headers: [], signal }).catch(() => {
        throw couldNot();
      });
      const next = response.location;
      if (response.status >= 300 && response.status < 400 && next !== null) {
        response.body.destroy();
        if (sentOn >= MAX_SENT_ON || !URL.canParse(next, url)) throw new Error("It was sent on too many times.");
        url = new URL(next, url).href;
        continue;
      }
      if (response.status < 200 || response.status >= 300) {
        response.body.destroy();
        throw new Error(`${hostname} answered ${response.status}, so there was no file.`);
      }
      const chunks: Uint8Array[] = [];
      let bytes = 0;
      try {
        for await (const chunk of response.body as AsyncIterable<Uint8Array>) {
          bytes += chunk.byteLength;
          // Leaving the loop closes the connection.
          if (bytes > ASSISTANT_FILE_LIMITS.downloadBytes) break;
          chunks.push(chunk);
        }
      } catch {
        throw couldNot();
      }
      if (bytes > ASSISTANT_FILE_LIMITS.downloadBytes) throw new Error(`It is bigger than ${ASSISTANT_FILE_LIMITS.downloadBytes / MB} MB.`);
      await writeFile(to, Buffer.concat(chunks));
      return;
    }
  };
}
