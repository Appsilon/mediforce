import { lookup as lookupCallback, type LookupAddress, type LookupOptions } from 'node:dns';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { Agent, fetch as undiciFetch } from 'undici';

/**
 * Outbound requests to URLs a user typed (MCP tool discovery, webhook
 * receivers) must not reach the deployment's own network: loopback, private
 * ranges, link-local (cloud metadata), CGNAT, unspecified and multicast.
 */
export function isPrivateAddress(address: string): boolean {
  const lower = address.toLowerCase();
  if (lower.startsWith('::ffff:')) return isPrivateAddress(lower.slice(7));
  if (isIP(lower) === 6) {
    return lower === '::1' || lower === '::' || /^f[cd]/.test(lower) || /^fe[89ab]/.test(lower) || /^ff/.test(lower);
  }
  const [first, second] = lower.split('.').map(Number);
  return (
    first === 0 ||
    first === 10 ||
    first === 127 ||
    first >= 224 ||
    (first === 169 && second === 254) ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168) ||
    (first === 100 && second >= 64 && second <= 127)
  );
}

/**
 * Whether every address `rawUrl`'s host resolves to is public. An IP-literal
 * host is checked as is — a connection to one never goes through DNS, so the
 * connect-time check in `publicOnlyFetch` does not see it. A host that does not
 * resolve counts as not public.
 */
export async function resolvesToPublicAddresses(rawUrl: string): Promise<boolean> {
  const hostname = new URL(rawUrl).hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(hostname) !== 0
    ? [hostname]
    : (await lookup(hostname, { all: true }).catch(() => [])).map((record) => record.address);
  return addresses.length > 0 && addresses.some(isPrivateAddress) === false;
}

type LookupCallback = (
  err: NodeJS.ErrnoException | null,
  address: string | LookupAddress[],
  family?: number,
) => void;

/** DNS lookup for the actual connection: a hostname that resolved to a public
 *  address during `resolvesToPublicAddresses` may resolve to a private one now
 *  (DNS rebinding), so the address connected to is checked again here. */
function publicOnlyLookup(hostname: string, options: LookupOptions, callback: LookupCallback): void {
  lookupCallback(hostname, { ...options, all: true }, (err, addresses) => {
    if (err !== null) {
      callback(err, []);
      return;
    }
    if (addresses.length === 0 || addresses.some((record) => isPrivateAddress(record.address))) {
      callback(new Error('Refusing to connect to a private network address'), []);
      return;
    }
    if (options.all === true) {
      callback(null, addresses);
    } else {
      callback(null, addresses[0].address, addresses[0].family);
    }
  });
}

const publicOnlyDispatcher = new Agent({ connect: { lookup: publicOnlyLookup } });

/** `fetch` that refuses to connect to a host resolving to a private address.
 *  Pair it with `resolvesToPublicAddresses` first, for IP-literal hosts. */
export const publicOnlyFetch = (url: string | URL, init?: RequestInit): Promise<Response> =>
  undiciFetch(url, { ...init, dispatcher: publicOnlyDispatcher } as Parameters<typeof undiciFetch>[1]) as unknown as Promise<Response>;
