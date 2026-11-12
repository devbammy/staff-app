import net from 'node:net';

/**
 * Is `ip` inside any of `networks` (single addresses or CIDR ranges)?
 * IPv4-mapped IPv6 addresses ('::ffff:1.2.3.4') are treated as IPv4.
 */
export const ipInNetworks = (ip: string | undefined, networks: string[]): boolean => {
  if (!ip || networks.length === 0) return false;
  const address = ip.startsWith('::ffff:') ? ip.slice(7) : ip;
  const family = net.isIPv4(address) ? 'ipv4' : net.isIPv6(address) ? 'ipv6' : null;
  if (!family) return false;

  const list = new net.BlockList();
  for (const entry of networks) {
    const [addr, bits] = entry.split('/');
    const entryFamily = net.isIPv4(addr) ? 'ipv4' : net.isIPv6(addr) ? 'ipv6' : null;
    if (!entryFamily) continue;
    if (bits === undefined) list.addAddress(addr, entryFamily);
    else list.addSubnet(addr, Number(bits), entryFamily);
  }
  return list.check(address, family);
};
