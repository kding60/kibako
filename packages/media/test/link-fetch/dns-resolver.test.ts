// The c-ares resolver (spec 08 §4): A + AAAA in parallel, per-query timeouts, cancelled by the
// fetch's deadline, never the libuv threadpool. A tiny DNS server on loopback stands in for the
// network: no real lookups.
import { createSocket, type Socket } from "node:dgram";
import { afterEach, describe, expect, it } from "vitest";
import { createDnsResolver, createSafeLinkFetcher, isLocalhostName } from "../../src/index.ts";

type Answers = { a?: string[]; aaaa?: string[] };

/**
 * Answers A/AAAA queries from `zone`; a name missing from it gets NXDOMAIN; `silent` never answers
 * (`true`: nothing; a list of QTYPEs: those, e.g. `[28]` for a nameserver that drops AAAA).
 */
async function dnsServer(
  zone: Record<string, Answers>,
  silent: boolean | number[] = false,
): Promise<{ server: Socket; port: number }> {
  const server = createSocket("udp4");
  server.on("message", (msg, rinfo) => {
    if (silent === true) return;
    // Question: labels from byte 12, then QTYPE (2) and QCLASS (2).
    let i = 12;
    const labels: string[] = [];
    while (msg[i] !== 0) {
      const len = msg[i] as number;
      labels.push(msg.subarray(i + 1, i + 1 + len).toString("latin1"));
      i += len + 1;
    }
    const qEnd = i + 5;
    const qtype = msg.readUInt16BE(i + 1);
    if (Array.isArray(silent) && silent.includes(qtype)) return;
    const entry = zone[labels.join(".").toLowerCase()];
    const addresses = entry ? ((qtype === 1 ? entry.a : qtype === 28 ? entry.aaaa : []) ?? []) : [];
    const answers = addresses.map((addr) => {
      const rdata =
        qtype === 1
          ? Buffer.from(addr.split(".").map(Number))
          : Buffer.from(
              addr
                .split(":")
                .flatMap((h) => (h === "" ? [] : [h]))
                .flatMap((h) => [
                  Number.parseInt(h.padStart(4, "0").slice(0, 2), 16),
                  Number.parseInt(h.padStart(4, "0").slice(2), 16),
                ]),
            );
      const rr = Buffer.alloc(12);
      rr.writeUInt16BE(0xc00c, 0); // name: pointer to the question
      rr.writeUInt16BE(qtype, 2);
      rr.writeUInt16BE(1, 4); // IN
      rr.writeUInt32BE(60, 6);
      rr.writeUInt16BE(rdata.length, 10);
      return Buffer.concat([rr, rdata]);
    });
    const header = Buffer.alloc(12);
    msg.copy(header, 0, 0, 2); // id
    header.writeUInt16BE(0x8180 | (entry ? 0 : 3), 2); // response, RD+RA, rcode NOERROR / NXDOMAIN
    header.writeUInt16BE(1, 4);
    header.writeUInt16BE(answers.length, 6);
    server.send(Buffer.concat([header, msg.subarray(12, qEnd), ...answers]), rinfo.port, rinfo.address);
  });
  await new Promise<void>((resolve) => server.bind(0, "127.0.0.1", resolve));
  return { server, port: server.address().port };
}

const servers: Socket[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
});

async function resolverFor(
  zone: Record<string, Answers>,
  silent: boolean | number[] = false,
  timeoutMs = 200,
) {
  const { server, port } = await dnsServer(zone, silent);
  servers.push(server);
  return createDnsResolver({ servers: [`127.0.0.1:${port}`], timeoutMs, tries: 1 });
}

describe("createDnsResolver", () => {
  it("asks A and AAAA in parallel; IPv4 answers first; either may be empty", async () => {
    const resolve = await resolverFor({
      "both.test": { a: ["93.184.216.34"], aaaa: ["2606:2800:220:1:248:1893:25c8:1946"] },
      "v6only.test": { aaaa: ["2606:2800:220:1:248:1893:25c8:1946"] },
    });
    expect(await resolve("both.test")).toEqual([
      { address: "93.184.216.34", family: 4 },
      { address: "2606:2800:220:1:248:1893:25c8:1946", family: 6 },
    ]);
    expect(await resolve("v6only.test")).toEqual([
      { address: "2606:2800:220:1:248:1893:25c8:1946", family: 6 },
    ]);
  });

  it("one family silent (AAAA never answered): the A answers are used after a short grace, well under 1 s", async () => {
    const resolve = await resolverFor({ "noaaaa.test": { a: ["93.184.216.34"] } }, [28], 5000);
    const started = Date.now();
    expect(await resolve("noaaaa.test")).toEqual([{ address: "93.184.216.34", family: 4 }]);
    expect(Date.now() - started).toBeLessThan(1000);
    // and the other way round
    const resolve6 = await resolverFor(
      { "noa.test": { aaaa: ["2606:2800:220:1:248:1893:25c8:1946"] } },
      [1],
      5000,
    );
    const t6 = Date.now();
    expect(await resolve6("noa.test")).toEqual([
      { address: "2606:2800:220:1:248:1893:25c8:1946", family: 6 },
    ]);
    expect(Date.now() - t6).toBeLessThan(1000);
  });

  it("through the fetcher: a silent AAAA does not hold the page fetch; the A answer is vetted and pinned", async () => {
    const resolve = await resolverFor({ "slow6.test": { a: ["93.184.216.34"] } }, [28], 5000);
    const pinned: string[] = [];
    const fetcher = createSafeLinkFetcher({
      resolve,
      transport: async (req) => {
        pinned.push(req.address);
        async function* body() {
          yield new TextEncoder().encode("<title>ok</title>");
        }
        return {
          status: 200,
          headers: { "content-type": "text/html" },
          body: body(),
          destroy: () => undefined,
        };
      },
    });
    const started = Date.now();
    expect((await fetcher.fetchPage("https://slow6.test/")).ok).toBe(true);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(pinned).toEqual(["93.184.216.34"]);
  });

  it("an unknown name rejects (the fetcher reports `dns`)", async () => {
    const resolve = await resolverFor({});
    await expect(resolve("nope.test")).rejects.toThrow();
  });

  it("a nameserver that never answers times out per query, well inside the fetch deadline", async () => {
    const resolve = await resolverFor({}, true, 150);
    const started = Date.now();
    await expect(resolve("slow.test")).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("the fetch's abort signal cancels the lookup at once", async () => {
    const resolve = await resolverFor({}, true, 5000);
    const controller = new AbortController();
    const started = Date.now();
    const pending = resolve("slow.test", controller.signal);
    setTimeout(() => controller.abort(), 50);
    await expect(pending).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("every answer is still vetted: a private AAAA beside a public A is blocked", async () => {
    const resolve = await resolverFor({
      "mixed.test": { a: ["93.184.216.34"], aaaa: ["fd00:0:0:0:0:0:0:1"] },
    });
    const fetcher = createSafeLinkFetcher({
      resolve,
      transport: async () => {
        throw new Error("must not connect");
      },
    });
    expect(await fetcher.fetchPage("https://mixed.test/")).toEqual({
      ok: false,
      failure: { code: "blocked" },
    });
  });
});

describe("localhost names", () => {
  it("are refused before any lookup, whatever DNS would say", async () => {
    expect(isLocalhostName("localhost")).toBe(true);
    expect(isLocalhostName("LOCALHOST.")).toBe(true);
    expect(isLocalhostName("api.localhost")).toBe(true);
    expect(isLocalhostName("localhost.example.com")).toBe(false);
    let asked = 0;
    const fetcher = createSafeLinkFetcher({
      resolve: async () => {
        asked += 1;
        return [{ address: "93.184.216.34", family: 4 }];
      },
    });
    for (const url of ["http://localhost/", "https://app.localhost/x", "http://LOCALHOST./"]) {
      expect(await fetcher.fetchPage(url)).toEqual({ ok: false, failure: { code: "blocked" } });
    }
    expect(asked).toBe(0);
  });
});
