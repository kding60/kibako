// The fetcher's address policy (spec 08 §4): every blocked class, embedded IPv4 forms, parsing edge cases.
import { describe, expect, it } from "vitest";
import { classifyAddress, ipLiteral, parseIPv4, parseIPv6 } from "../../src/index.ts";

const blocked = (a: string) => expect(classifyAddress(a).allowed, a).toBe(false);
const allowed = (a: string) => expect(classifyAddress(a).allowed, a).toBe(true);

describe("IPv4", () => {
  it.each([
    ["0.0.0.0", "unspecified"],
    ["0.1.2.3", "this network"],
    ["10.0.0.1", "private"],
    ["10.255.255.255", "private"],
    ["100.64.0.1", "CGNAT"],
    ["100.127.255.254", "CGNAT"],
    ["127.0.0.1", "loopback"],
    ["127.255.255.254", "loopback"],
    ["169.254.169.254", "cloud metadata"],
    ["169.254.0.1", "link-local"],
    ["172.16.0.1", "private"],
    ["172.31.255.255", "private"],
    ["192.0.0.170", "special"],
    ["192.0.2.10", "documentation"],
    ["192.88.99.1", "6to4 relay"],
    ["192.168.1.1", "private"],
    ["198.18.0.1", "benchmark"],
    ["198.19.255.255", "benchmark"],
    ["198.51.100.7", "documentation"],
    ["203.0.113.9", "documentation"],
    ["224.0.0.1", "multicast"],
    ["239.255.255.250", "multicast"],
    ["240.0.0.1", "reserved"],
    ["255.255.255.255", "broadcast"],
  ])("blocks %s (%s)", (address) => blocked(address));

  it.each([
    "8.8.8.8",
    "1.1.1.1",
    "93.184.216.34",
    "172.15.255.255",
    "172.32.0.1",
    "100.63.255.255",
    "100.128.0.1",
    "198.20.0.1",
  ])("allows public %s", (address) => allowed(address));

  it("parses only strict dotted quads", () => {
    for (const bad of [
      "127.1",
      "0x7f.0.0.1",
      "0177.0.0.1",
      "2130706433",
      "1.2.3.256",
      "1.2.3",
      "1.2.3.4.5",
      "01.2.3.4",
      "",
    ]) {
      expect(parseIPv4(bad), bad).toBeUndefined();
      expect(classifyAddress(bad).allowed, bad).toBe(false);
    }
  });
});

describe("IPv6", () => {
  it.each([
    ["::", "unspecified"],
    ["::1", "loopback"],
    ["0:0:0:0:0:0:0:1", "loopback (long form)"],
    ["fe80::1", "link-local"],
    ["febf::1", "link-local"],
    ["fec0::1", "site-local"],
    ["fc00::1", "unique local"],
    ["fd00:ec2::254", "cloud metadata (AWS IPv6)"],
    ["fdff:ffff::1", "unique local"],
    ["ff02::1", "multicast"],
    ["2001:db8::1", "documentation"],
    ["2001:0:4136:e378:8000:63bf:3fff:fdd2", "Teredo"],
    ["100::1", "discard"],
    ["64:ff9b:1::1", "NAT64 local-use"],
    ["::ffff:127.0.0.1", "IPv4-mapped loopback"],
    ["::ffff:7f00:1", "IPv4-mapped loopback (hex)"],
    ["::ffff:169.254.169.254", "IPv4-mapped metadata"],
    ["::ffff:10.0.0.1", "IPv4-mapped private"],
    ["0:0:0:0:0:ffff:192.168.0.1", "IPv4-mapped private (long)"],
    ["::127.0.0.1", "IPv4-compatible"],
    ["::8.8.8.8", "IPv4-compatible (deprecated, even public)"],
    ["64:ff9b::127.0.0.1", "NAT64 of loopback"],
    ["64:ff9b::a9fe:a9fe", "NAT64 of metadata"],
    ["2002:7f00:1::1", "6to4 of loopback"],
    ["2002:a9fe:a9fe::", "6to4 of metadata"],
    ["4000::1", "outside global unicast"],
    ["fe80::1%eth0", "zone id"],
    ["[::1]", "bracketed loopback"],
  ])("blocks %s (%s)", (address) => blocked(address));

  it.each([
    "2606:4700:4700::1111",
    "2a00:1450:4001:82a::200e",
    "::ffff:8.8.8.8",
    "64:ff9b::808:808",
    "2002:808:808::1",
  ])("allows public %s", (address) => allowed(address));

  it("parses compression, embedded IPv4 and refuses malformed text", () => {
    expect(parseIPv6("::ffff:1.2.3.4")?.slice(10)).toEqual([0xff, 0xff, 1, 2, 3, 4]);
    expect(parseIPv6("1::")?.[1]).toBe(1);
    for (const bad of ["1:2:3:4:5:6:7:8:9", "1::2::3", "12345::", "g::1", ":::", "1.2.3.4", "::1.2.3"]) {
      expect(parseIPv6(bad), bad).toBeUndefined();
    }
  });

  it("ipLiteral recognises URL host literals only", () => {
    expect(ipLiteral("[::1]")).toBe("::1");
    expect(ipLiteral("127.0.0.1")).toBe("127.0.0.1");
    expect(ipLiteral("example.com")).toBeUndefined();
  });
});
