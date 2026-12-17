import type { OpDef } from '../engine/types';

const C = 'Networking';

function ipToInt(ip: string): number {
  const p = ip.trim().split('.').map(Number);
  if (p.length !== 4 || p.some((x) => !(x >= 0 && x <= 255))) throw new Error(`Invalid IPv4 address '${ip}'`);
  return ((p[0] << 24) | (p[1] << 16) | (p[2] << 8) | p[3]) >>> 0;
}
const intToIp = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');

export const networkingOps: OpDef[] = [
  {
    name: 'Defang URL', category: C, inputType: 'string', outputType: 'string', tags: ['ioc', 'threat intel', 'safe'],
    description: 'Makes URLs safe to share: http → hxxp, "." → "[.]", "://" → "[://]".',
    args: [
      { name: 'Escape dots', type: 'boolean', value: true }, { name: 'Escape http', type: 'boolean', value: true },
      { name: 'Escape ://', type: 'boolean', value: true },
      { name: 'Process', type: 'option', value: 'Valid domains and full URLs', options: ['Valid domains and full URLs', 'Only full URLs', 'Everything'] },
    ],
    run: (s: string, [dots, http, slashes, mode]) => {
      const fix = (u: string) => {
        let r = u;
        if (dots) r = r.replace(/\./g, '[.]');
        if (http) r = r.replace(/^http/i, (m) => (m[0] === 'H' ? 'HXXP' : 'hxxp'));
        if (slashes) r = r.replace('://', '[://]');
        return r;
      };
      if (mode === 'Everything') return fix(s);
      const urlRe = /\b(?:https?|ftp):\/\/[^\s"'<>]+/gi;
      let out = s.replace(urlRe, fix);
      if (mode === 'Valid domains and full URLs') {
        out = out.replace(/(?<![\w[\].\/:-])(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}\b(?![\w[\]-])/gi, (m) => (dots ? m.replace(/\./g, '[.]') : m));
      }
      return out;
    },
  },
  {
    name: 'Fang URL', category: C, inputType: 'string', outputType: 'string', tags: ['ioc', 'refang'],
    description: 'Reverses defanging: hxxp → http, [.] / (.) / [dot] → ".", [://] → "://".', args: [],
    run: (s: string) => s.replace(/hxxp/gi, (m) => (m[0] === 'H' ? 'HTTP' : 'http')).replace(/\[:\/\/\]/g, '://').replace(/\[:\]/g, ':')
      .replace(/\[\.\]|\(\.\)|\{\.\}|\[dot\]|\(dot\)/gi, '.').replace(/\[@\]|\[at\]/gi, '@'),
  },
  {
    name: 'Defang IP Addresses', category: C, inputType: 'string', outputType: 'string', tags: ['ioc'],
    description: 'Replaces dots (IPv4) and colons (IPv6) in IP addresses with bracketed versions.', args: [],
    run: (s: string) => s.replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, (m) => m.replace(/\./g, '[.]'))
      .replace(/\b(?:[0-9a-f]{1,4}:){2,7}[0-9a-f]{1,4}\b/gi, (m) => m.replace(/:/g, '[:]')),
  },
  {
    name: 'Fang IP Addresses', category: C, inputType: 'string', outputType: 'string', tags: ['ioc', 'refang'],
    description: 'Restores defanged IP addresses.', args: [],
    run: (s: string) => s.replace(/\[\.\]|\(\.\)/g, '.').replace(/\[:\]/g, ':'),
  },
  {
    name: 'Parse URI', category: C, inputType: 'string', outputType: 'string', tags: ['url'],
    description: 'Splits a URI into its components and decodes the query string.', args: [],
    run: (s: string) => {
      const u = new URL(s.trim());
      const lines = [
        `Protocol:  ${u.protocol}`, u.username && `Username:  ${decodeURIComponent(u.username)}`, u.password && `Password:  ${decodeURIComponent(u.password)}`,
        `Hostname:  ${u.hostname}`, u.port && `Port:      ${u.port}`, `Path:      ${decodeURIComponent(u.pathname)}`,
        u.hash && `Fragment:  ${decodeURIComponent(u.hash.slice(1))}`,
      ].filter(Boolean) as string[];
      const params = [...u.searchParams.entries()];
      if (params.length) {
        lines.push('Arguments:');
        const w = Math.max(...params.map(([k]) => k.length));
        for (const [k, v] of params) lines.push(`  ${k.padEnd(w)} = ${v}`);
      }
      return lines.join('\n');
    },
  },
  {
    name: 'Parse IP range', category: C, inputType: 'string', outputType: 'string', tags: ['cidr', 'subnet'],
    description: 'Expands CIDR blocks (10.0.0.0/24) or ranges (10.0.0.1-10.0.0.9) into details or full lists.',
    args: [
      { name: 'Include network info', type: 'boolean', value: true },
      { name: 'Enumerate addresses', type: 'boolean', value: false },
      { name: 'Allow large lists (> 65 536)', type: 'boolean', value: false },
    ],
    run: (s: string, [info, enumerate, large]) => s.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((line) => {
      let first: number, last: number, extra: string[] = [];
      const cidr = line.match(/^([\d.]+)\/(\d{1,2})$/);
      const range = line.match(/^([\d.]+)\s*-\s*([\d.]+)$/);
      if (cidr) {
        const bits = Number(cidr[2]);
        const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
        first = (ipToInt(cidr[1]) & mask) >>> 0; last = (first | (~mask >>> 0)) >>> 0;
        extra = [`Netmask:   ${intToIp(mask)}`, `Wildcard:  ${intToIp(~mask >>> 0)}`, `Network:   ${intToIp(first)}/${bits}`, `Broadcast: ${intToIp(last)}`,
          bits < 31 ? `Usable:    ${intToIp(first + 1)} - ${intToIp(last - 1)}` : ''];
      } else if (range) { first = ipToInt(range[1]); last = ipToInt(range[2]); }
      else throw new Error(`Unrecognised range '${line}'`);
      const count = last - first + 1;
      const out: string[] = [];
      if (info) out.push(`Range:     ${intToIp(first)} - ${intToIp(last)}`, `Addresses: ${count}`, ...extra.filter(Boolean));
      if (enumerate) {
        if (count > 65536 && !large) throw new Error(`Range has ${count} addresses — enable "Allow large lists" to enumerate.`);
        const ips = new Array<string>(count);
        for (let i = 0; i < count; i++) ips[i] = intToIp(first + i);
        out.push(...(info ? [''] : []), ips.join('\n'));
      }
      return out.join('\n');
    }).join('\n\n'),
  },
  {
    name: 'Change IP format', category: C, inputType: 'string', outputType: 'string', tags: ['decimal ip', 'obfuscation'],
    description: 'Converts IPv4 addresses between dotted decimal, integer, hex and octal (one per line).',
    args: [
      { name: 'Input format', type: 'option', value: 'Dotted Decimal', options: ['Dotted Decimal', 'Decimal', 'Hex', 'Octal'] },
      { name: 'Output format', type: 'option', value: 'Decimal', options: ['Dotted Decimal', 'Decimal', 'Hex', 'Octal'] },
    ],
    run: (s: string, [inF, outF]) => s.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
      let n: number;
      if (inF === 'Dotted Decimal') n = ipToInt(l);
      else if (inF === 'Decimal') n = Number(l) >>> 0;
      else if (inF === 'Hex') n = parseInt(l.replace(/^0x|\./gi, ''), 16) >>> 0;
      else n = l.includes('.') ? ipToInt(l.split('.').map((p) => String(parseInt(p, 8))).join('.')) : parseInt(l, 8) >>> 0;
      if (outF === 'Dotted Decimal') return intToIp(n);
      if (outF === 'Decimal') return String(n);
      if (outF === 'Hex') return '0x' + n.toString(16).padStart(8, '0');
      return intToIp(n).split('.').map((p) => '0' + Number(p).toString(8)).join('.');
    }).join('\n'),
  },
  {
    name: 'Format MAC addresses', category: C, inputType: 'string', outputType: 'string', tags: ['mac'],
    description: 'Normalises MAC addresses (one per line) into a chosen style.',
    args: [
      { name: 'Style', type: 'option', value: 'aa:bb:cc:dd:ee:ff', options: ['aa:bb:cc:dd:ee:ff', 'aa-bb-cc-dd-ee-ff', 'aabb.ccdd.eeff', 'aabbccddeeff'] },
      { name: 'Upper case', type: 'boolean', value: false },
    ],
    run: (s: string, [style, up]) => s.split(/\r?\n/).map((l) => l.replace(/[^0-9a-f]/gi, '')).filter((h) => h.length === 12).map((h) => {
      const x = up ? h.toUpperCase() : h.toLowerCase();
      const pairs = x.match(/../g)!;
      if (style.includes(':')) return pairs.join(':');
      if (style.includes('-')) return pairs.join('-');
      if (style.includes('.')) return x.match(/..../g)!.join('.');
      return x;
    }).join('\n'),
  },
];
