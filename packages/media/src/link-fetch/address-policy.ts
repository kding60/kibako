// Which IP addresses the link fetcher may connect to (spec 08 §4). Pure: an allow-list of global
// unicast space minus every special-purpose block, with embedded IPv4 checked inside IPv4-mapped,
// IPv4-compatible, NAT64 and 6to4 IPv6 forms. Anything that does not parse is blocked.

/** 4 bytes, or undefined unless `text` is a strict dotted quad (no octal, hex or short forms). */
export function parseIPv4(text: string): number[] | undefined {
  const parts = text.split(".");
  if (parts.length !== 4) return undefined;
  const out: number[] = [];
  for (const p of parts) {
    if (!/^(0|[1-9][0-9]{0,2})$/.test(p)) return undefined;
    const n = Number(p);
    if (n > 255) return undefined;
    out.push(n);
  }
  return out;
}

/** 16 bytes, or undefined. Accepts `::` compression and a trailing dotted quad; refuses zone ids. */
export function parseIPv6(input: string): number[] | undefined {
  let text = input;
  if (text.startsWith("[") && text.endsWith("]")) text = text.slice(1, -1);
  if (text.includes("%") || !text.includes(":")) return undefined;
  let tailV4: number[] | undefined;
  const lastColon = text.lastIndexOf(":");
  const last = text.slice(lastColon + 1);
  if (last.includes(".")) {
    tailV4 = parseIPv4(last);
    if (!tailV4) return undefined;
    text = `${text.slice(0, lastColon + 1)}0:0`;
  }
  const halves = text.split("::");
  if (halves.length > 2) return undefined;
  const parseGroups = (s: string): number[] | undefined => {
    if (s === "") return [];
    const groups = s.split(":");
    const out: number[] = [];
    for (const g of groups) {
      if (!/^[0-9a-f]{1,4}$/i.test(g)) return undefined;
      out.push(Number.parseInt(g, 16));
    }
    return out;
  };
  const head = parseGroups(halves[0] ?? "");
  const tail = halves.length === 2 ? parseGroups(halves[1] ?? "") : [];
  if (!head || !tail) return undefined;
  let groups: number[];
  if (halves.length === 2) {
    const missing = 8 - head.length - tail.length;
    if (missing < 1) return undefined;
    groups = [...head, ...new Array<number>(missing).fill(0), ...tail];
  } else {
    groups = head;
  }
  if (groups.length !== 8) return undefined;
  const bytes = groups.flatMap((g) => [g >> 8, g & 0xff]);
  if (tailV4) bytes.splice(12, 4, ...tailV4);
  return bytes;
}

type Block = { bytes: number[]; bits: number; why: string };

const v4 = (cidr: string, why: string): Block => {
  const [addr, bits] = cidr.split("/");
  const bytes = parseIPv4(addr ?? "");
  if (!bytes) throw new Error(`bad CIDR ${cidr}`);
  return { bytes, bits: Number(bits), why };
};

const v6 = (cidr: string, why: string): Block => {
  const [addr, bits] = cidr.split("/");
  const bytes = parseIPv6(addr ?? "");
  if (!bytes) throw new Error(`bad CIDR ${cidr}`);
  return { bytes, bits: Number(bits), why };
};

function inBlock(bytes: readonly number[], block: Block): boolean {
  let bits = block.bits;
  for (let i = 0; bits > 0; i++, bits -= 8) {
    const mask = bits >= 8 ? 0xff : (0xff << (8 - bits)) & 0xff;
    if (((bytes[i] ?? 0) & mask) !== ((block.bytes[i] ?? 0) & mask)) return false;
  }
  return true;
}

const V4_BLOCKS: readonly Block[] = [
  v4("0.0.0.0/8", "unspecified"),
  v4("10.0.0.0/8", "private"),
  v4("100.64.0.0/10", "cgnat"),
  v4("127.0.0.0/8", "loopback"),
  v4("169.254.0.0/16", "link-local"), // incl. 169.254.169.254 (cloud metadata)
  v4("172.16.0.0/12", "private"),
  v4("192.0.0.0/24", "special"),
  v4("192.0.2.0/24", "documentation"),
  v4("192.88.99.0/24", "6to4-relay"),
  v4("192.168.0.0/16", "private"),
  v4("198.18.0.0/15", "benchmark"),
  v4("198.51.100.0/24", "documentation"),
  v4("203.0.113.0/24", "documentation"),
  v4("224.0.0.0/4", "multicast"),
  v4("240.0.0.0/4", "reserved"), // incl. 255.255.255.255
];

const V6_BLOCKS: readonly Block[] = [
  v6("::/128", "unspecified"),
  v6("::1/128", "loopback"),
  v6("64:ff9b:1::/48", "nat64-local"),
  v6("100::/64", "discard"),
  v6("2001::/32", "teredo"),
  v6("2001:db8::/32", "documentation"),
  v6("fc00::/7", "unique-local"), // incl. fd00:ec2::254 (cloud metadata)
  v6("fe80::/10", "link-local"),
  v6("fec0::/10", "site-local"),
  v6("ff00::/8", "multicast"),
];

const GLOBAL_UNICAST = v6("2000::/3", "global");
const MAPPED = v6("::ffff:0:0/96", "mapped");
const COMPATIBLE = v6("::/96", "compatible");
const NAT64 = v6("64:ff9b::/96", "nat64");
const SIX_TO_FOUR = v6("2002::/16", "6to4");

export type AddressVerdict = { allowed: true; family: 4 | 6 } | { allowed: false; reason: string };

function verdictV4(bytes: readonly number[]): AddressVerdict {
  const hit = V4_BLOCKS.find((b) => inBlock(bytes, b));
  return hit ? { allowed: false, reason: hit.why } : { allowed: true, family: 4 };
}

/**
 * Whether the fetcher may connect to `address` (an IPv4 dotted quad or IPv6 text, as DNS returns it
 * or as a URL's host). Unparseable input is refused.
 */
export function classifyAddress(address: string): AddressVerdict {
  const four = parseIPv4(address);
  if (four) return verdictV4(four);
  const six = parseIPv6(address);
  if (!six) return { allowed: false, reason: "unparseable" };
  // IPv4 embedded in IPv6: judged as the IPv4 address it carries.
  for (const [block, offset] of [
    [MAPPED, 12],
    [NAT64, 12],
  ] as const) {
    if (inBlock(six, block)) {
      const inner = verdictV4(six.slice(offset, offset + 4));
      return inner.allowed
        ? { allowed: true, family: 6 }
        : { allowed: false, reason: `${block.why}:${inner.reason}` };
    }
  }
  if (inBlock(six, COMPATIBLE)) {
    // ::/96 also covers :: and ::1, refused above via the V6 list; any other value is deprecated.
    const special = V6_BLOCKS.find((b) => inBlock(six, b));
    if (special) return { allowed: false, reason: special.why };
    return { allowed: false, reason: "ipv4-compatible" };
  }
  if (inBlock(six, SIX_TO_FOUR)) {
    const inner = verdictV4(six.slice(2, 6));
    return inner.allowed ? { allowed: true, family: 6 } : { allowed: false, reason: `6to4:${inner.reason}` };
  }
  const hit = V6_BLOCKS.find((b) => inBlock(six, b));
  if (hit) return { allowed: false, reason: hit.why };
  if (!inBlock(six, GLOBAL_UNICAST)) return { allowed: false, reason: "not-global" };
  return { allowed: true, family: 6 };
}

/** The literal IP of a URL hostname (`[::1]` → `::1`), or undefined for a name. */
export function ipLiteral(hostname: string): string | undefined {
  const host = hostname.startsWith("[") && hostname.endsWith("]") ? hostname.slice(1, -1) : hostname;
  if (parseIPv4(host) || parseIPv6(host)) return host;
  return undefined;
}
