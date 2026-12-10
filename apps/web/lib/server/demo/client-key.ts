import { createHmac } from "node:crypto";

/**
 * The address a demo session is counted under (spec 09 D8). Demo session rows never hold a raw
 * address: they hold `h:` + an HMAC of the visitor's network, keyed with `BETTER_AUTH_SECRET`. The
 * rate limit only needs equality, and a leaked row reveals nothing about who visited.
 *
 * The network is the IPv4 address itself, or the /64 prefix of an IPv6 address (one subscriber
 * usually holds a whole /64, so counting single IPv6 addresses would not limit anyone).
 */
export const CLIENT_KEY_PREFIX = "h:";

const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const HEXTET = /^[0-9a-f]{1,4}$/;

/** "203.0.113.7" → itself; an IPv6 literal → its /64 ("2001:db8:0:1::/64"); anything else → null. */
export function clientNetwork(raw: string): string | null {
  const value = raw.trim().toLowerCase();
  if (IPV4.test(value)) return value;
  if (!value.includes(":") || value.length > 45) return null;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(value)?.[1];
  if (mapped) return IPV4.test(mapped) ? mapped : null;
  const halves = value.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  if (![...head, ...tail].every((h) => HEXTET.test(h))) return null;
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const full = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill("0"), ...tail];
  return `${full
    .slice(0, 4)
    .map((h) => h.replace(/^0+(?=.)/, ""))
    .join(":")}::/64`;
}

/** The stored key for a raw address, or null when the address is missing or not an IP literal. */
export function clientKey(secret: string, raw: string | null | undefined): string | null {
  const network = raw ? clientNetwork(raw) : null;
  if (!network) return null;
  return (
    CLIENT_KEY_PREFIX + createHmac("sha256", secret).update(`demo-client:${network}`).digest("base64url")
  );
}

/**
 * The visitor's address from the platform's headers: the first `X-Forwarded-For` entry, else
 * `X-Real-IP`. Trust assumption (docs/public-demo.md): on Vercel the edge sets these and overwrites
 * what the client sent; self-hosted, they must come from your own trusted proxy.
 */
export function clientAddress(headers: Headers): string | null {
  for (const raw of [headers.get("x-forwarded-for")?.split(",")[0], headers.get("x-real-ip")]) {
    const value = raw?.trim();
    if (value && clientNetwork(value)) return value;
  }
  return null;
}
