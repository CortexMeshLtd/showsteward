/**
 * The one answer of Twitch's an install needs (GET /oauth2/validate), on a free port of this computer: any token
 * "streamer-<user id>" is a sign-in of that user's, made by ShowSteward. The tests about signing in itself, scopes
 * and Helix use the whole stand-in (twitch-stand-in.ts).
 */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

export interface TwitchVoucher {
  /** For `LocalRelayOptions.twitch`. */
  url: string;
  clientId: string;
  close(): Promise<void>;
}

export async function startTwitchVoucher(): Promise<TwitchVoucher> {
  const clientId = "showstewardvouchertest00000000";
  const server = createServer((request, response) => {
    const userId = /^OAuth streamer-(\d{1,20})$/.exec(request.headers.authorization ?? "")?.[1];
    const known = request.url === "/oauth2/validate" && userId !== undefined;
    response
      .writeHead(known ? 200 : 401, { "content-type": "application/json" })
      .end(
        JSON.stringify(
          known
            ? { client_id: clientId, login: `streamer_${userId}`, user_id: userId, scopes: ["chat:read"], expires_in: 5_000_000 }
            : { status: 401, message: "invalid access token" },
        ),
      );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    clientId,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
