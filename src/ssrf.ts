import dns from 'node:dns/promises';
import net from 'node:net';
import type { DnsLookupFn } from './types.js';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata.goog',
]);

export function isPrivateOrReservedIp(ip: string): boolean {
  const cleaned = ip.trim().toLowerCase();
  if (cleaned.startsWith('::ffff:')) {
    const mapped = cleaned.slice(7);
    if (net.isIPv4(mapped)) return isPrivateOrReservedIp(mapped);
  }

  if (net.isIPv4(cleaned)) {
    const parts = cleaned.split('.').map((p) => Number.parseInt(p, 10));
    if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }

  if (net.isIPv6(cleaned)) {
    if (cleaned === '::' || cleaned === '::1') return true;
    if (cleaned.startsWith('fc') || cleaned.startsWith('fd')) return true;
    if (cleaned.startsWith('fe8') || cleaned.startsWith('fe9') || cleaned.startsWith('fea') || cleaned.startsWith('feb')) {
      return true;
    }
    if (cleaned.startsWith('ff')) return true;
    return false;
  }

  return true;
}

export function isBlockedHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/\.$/, '');
  if (!host) return true;
  if (BLOCKED_HOSTNAMES.has(host)) return true;
  if (host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    return true;
  }
  if (net.isIP(host)) return isPrivateOrReservedIp(host);
  if (!host.includes('.')) return true;
  return false;
}

export async function defaultDnsLookup(hostname: string): Promise<string[]> {
  const records = await dns.lookup(hostname, { all: true, verbatim: true });
  return records.map((r) => r.address);
}

export async function assertSafePublicHost(
  hostname: string,
  lookupFn: DnsLookupFn = defaultDnsLookup,
): Promise<{ safe: boolean; reason?: string }> {
  const host = hostname.trim().toLowerCase();
  if (isBlockedHostname(host)) {
    return { safe: false, reason: `Blocked private or invalid hostname "${host}"` };
  }
  try {
    const addresses = await lookupFn(host);
    if (!addresses || addresses.length === 0) {
      return { safe: false, reason: `DNS resolution returned no addresses for "${host}"` };
    }
    for (const addr of addresses) {
      if (isPrivateOrReservedIp(addr)) {
        return { safe: false, reason: `Hostname "${host}" resolved to private/reserved IP ${addr}` };
      }
    }
    return { safe: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { safe: false, reason: `DNS lookup failed for "${host}": ${msg}` };
  }
}
