import "server-only";
import dns from "node:dns";
import net from "node:net";
import { Agent, fetch } from "undici";

export class PrivateAddressError extends Error {
  constructor() {
    super("That link points at a private address, so it was not fetched.");
  }
}

/**
 * Every range a download must never reach: loopback, private, link-local (including the cloud metadata address), carrier-grade
 * NAT, multicast and reserved IPv4; and IPv6 loopback, unique-local, link-local, multicast, plus the transition forms that can
 * carry an IPv4 address inside an IPv6 one (IPv4-compatible, NAT64, 6to4, Teredo) and the documentation range. A `BlockList`
 * compares an IPv4-mapped IPv6 address (`::ffff:7f00:1`, which is how the URL parser writes `[::ffff:127.0.0.1]`) with the IPv4
 * rules, so that spelling cannot slip past a pattern that expected the dotted one.
 */
const BLOCKED = new net.BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24],
  ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) BLOCKED.addSubnet(network, prefix, "ipv4");
for (const [network, prefix] of [
  ["::", 96], ["64:ff9b::", 96], ["64:ff9b:1::", 48], ["100::", 64], ["2001::", 32], ["2001:db8::", 32], ["2002::", 16],
  ["fc00::", 7], ["fe80::", 10], ["ff00::", 8],
] as const) BLOCKED.addSubnet(network, prefix, "ipv6");

/** True for an address that must not be fetched, and for anything that is not an address (it is refused, not guessed at). */
export function isPrivateAddress(address: string): boolean {
  const family = net.isIPv4(address) ? "ipv4" : net.isIPv6(address) ? "ipv6" : null;
  if (family === null) return true;
  return BLOCKED.check(address, family);
}

const guardedLookup: typeof dns.lookup = ((hostname: string, options: dns.LookupOptions, callback: (...args: unknown[]) => void) => {
  dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error);
    const list = addresses as dns.LookupAddress[];
    if (list.length === 0 || list.some((entry) => isPrivateAddress(entry.address))) {
      return callback(new PrivateAddressError());
    }
    if (options.all) return callback(null, list);
    return callback(null, list[0]!.address, list[0]!.family);
  });
}) as typeof dns.lookup;

const agent = new Agent({ connect: { lookup: guardedLookup } });

/** Check literals here and hostnames when Undici opens the connection. Callers handle redirects. */
export function guardedFetch(url: URL, init: Parameters<typeof fetch>[1]) {
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(hostname) && isPrivateAddress(hostname)) throw new PrivateAddressError();
  return fetch(url, { ...init, dispatcher: agent });
}
