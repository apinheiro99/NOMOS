import { BlockList, isIP } from "node:net";

/** Turns "203.0.113.0/24, 127.0.0.1" into a matcher for socket addresses. An empty list matches nobody. */
export function parseAllowlist(raw: string): (address: string | undefined) => boolean {
  const list = new BlockList();
  for (const entry of raw.split(",").map((x) => x.trim()).filter(Boolean)) {
    const [address, prefix, extra] = entry.split("/");
    const family = isIP(address);
    const bits = prefix === undefined ? undefined : Number(prefix);
    const max = family === 4 ? 32 : 128;
    if (family === 0 || extra !== undefined || (bits !== undefined && (!/^\d+$/.test(prefix) || bits > max))) {
      throw new Error(`NOMOS_ADMIN_ALLOW_FROM: "${entry}" is not an IP address or CIDR range`);
    }
    const type = family === 4 ? "ipv4" : "ipv6";
    if (bits === undefined) list.addAddress(address, type);
    else list.addSubnet(address, bits, type);
  }
  return (address) => {
    if (!address) return false;
    // A dual-stack socket reports IPv4 peers as ::ffff:a.b.c.d
    const plain = address.replace(/^::ffff:(?=\d+\.)/i, "");
    const family = isIP(plain);
    return family !== 0 && list.check(plain, family === 4 ? "ipv4" : "ipv6");
  };
}

export const isLoopback = (host: string): boolean => host === "127.0.0.1" || host === "localhost" || host === "::1" || host === "[::1]";

/**
 * Host header check against DNS rebinding: an attacker's domain can be made to resolve to this server, an IP literal cannot.
 * So IP literals and localhost pass, and any other name must be configured.
 */
export function isTrustedHost(header: string | undefined, names: readonly string[]): boolean {
  if (!header) return false;
  try {
    const { hostname } = new URL(`http://${header}`);
    return hostname === "localhost" || isIP(hostname.replace(/^\[|\]$/g, "")) !== 0 || names.includes(hostname);
  } catch {
    return false;
  }
}
