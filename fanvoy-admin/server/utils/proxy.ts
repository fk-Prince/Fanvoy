import { BlockList, isIP } from 'node:net';
import { getRequestHeader, getRequestIP, type RequestEvent } from 'nuxt/server';

/** An IPv4 address that arrived over IPv6 is still that IPv4 address. */
const plain = (address: string) => address.trim().replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/i, '');
const family = (address: string) => (isIP(address) === 6 ? 'ipv6' : 'ipv4');

/** Reads "10.0.0.5, 172.18.0.0/16". Null when a part of it is no address: then the website does not start. */
export function readProxies(text: string): BlockList | null {
  const list = new BlockList();
  for (const part of text.split(',').map((one) => one.trim()).filter(Boolean)) {
    const [address = '', bits, ...rest] = part.split('/');
    const longest = isIP(address) === 6 ? 128 : 32;
    // A range of everybody would let every visitor choose an address.
    if (!isIP(address) || rest.length || (bits !== undefined && (!/^\d{1,3}$/.test(bits) || Number(bits) < 1 || Number(bits) > longest))) return null;
    if (bits === undefined) list.addAddress(address, family(address));
    else list.addSubnet(address, Number(bits), family(address));
  }
  return list;
}

/**
 * Whose request this is. `X-Forwarded-For` is only read when the connection itself comes from a trusted proxy. Each proxy adds
 * the address it saw at the end, so it is read from the end: the first one that is no trusted proxy is the visitor.
 * Everything before that was written by the visitor and is never believed.
 */
export function visitorAddress(connection: string | undefined, forwarded: string | undefined, proxies: BlockList): string | undefined {
  if (!connection) return undefined;
  let visitor = plain(connection);
  for (const next of (forwarded ?? '').split(',').map(plain).reverse()) {
    if (!isIP(visitor) || !proxies.check(visitor, family(visitor)) || !isIP(next)) break;
    visitor = next;
  }
  return visitor;
}

let known: { text: string; list: BlockList } | undefined;

export function visitorOf(event: RequestEvent): string | undefined {
  const { trustedProxy } = settings();
  if (known?.text !== trustedProxy) known = { text: trustedProxy, list: readProxies(trustedProxy) ?? new BlockList() };
  return visitorAddress(getRequestIP(event), getRequestHeader(event, 'x-forwarded-for') ?? undefined, known!.list);
}
