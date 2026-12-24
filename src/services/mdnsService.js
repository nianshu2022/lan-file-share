'use strict';

const dgram = require('dgram');
const os = require('os');

const MDNS_MULTICAST_ADDR = '224.0.0.251';
const MDNS_PORT = 5353;
const TYPE_A = 1;
const TYPE_ANY = 255;

function sanitizeMdnsHostname(rawHost = os.hostname()) {
  const cleaned = String(rawHost || 'lan-share')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return cleaned || 'lan-share';
}

function encodeDnsName(fqdn) {
  const labels = fqdn.replace(/\.$/, '').split('.').filter(Boolean);
  const parts = [];
  for (const label of labels) {
    const buf = Buffer.from(label, 'utf8');
    const len = Buffer.alloc(1);
    len.writeUInt8(buf.length, 0);
    parts.push(len, buf);
  }
  parts.push(Buffer.from([0]));
  return Buffer.concat(parts);
}

function decodeDnsName(buf, startOffset) {
  const labels = [];
  let offset = startOffset;
  let jumped = false;
  let endOffset = startOffset;
  let hops = 0;

  while (offset < buf.length && hops < 20) {
    hops++;
    const len = buf.readUInt8(offset);
    if (len === 0) {
      if (!jumped) endOffset = offset + 1;
      break;
    }
    if ((len & 0xc0) === 0xc0) {
      if (offset + 1 >= buf.length) return null;
      if (!jumped) endOffset = offset + 2;
      offset = ((len & 0x3f) << 8) | buf.readUInt8(offset + 1);
      jumped = true;
      continue;
    }
    offset += 1;
    if (offset + len > buf.length) return null;
    labels.push(buf.slice(offset, offset + len).toString('utf8'));
    offset += len;
    if (!jumped) endOffset = offset;
  }

  return {
    name: labels.join('.').toLowerCase(),
    nextOffset: endOffset
  };
}

function buildMdnsAResponse(fqdn, ipv4, ttlSec = 120) {
  const octets = ipv4.split('.').map((n) => parseInt(n, 10));
  if (octets.length !== 4 || octets.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return null;
  }

  const header = Buffer.alloc(12);
  header.writeUInt16BE(0, 0); // Transaction ID = 0 for mDNS
  header.writeUInt16BE(0x8400, 2); // Standard query response, authoritative
  header.writeUInt16BE(0, 4); // QDCOUNT
  header.writeUInt16BE(1, 6); // ANCOUNT
  header.writeUInt16BE(0, 8); // NSCOUNT
  header.writeUInt16BE(0, 10); // ARCOUNT

  const nameBuf = encodeDnsName(fqdn);
  const rrMeta = Buffer.alloc(10);
  rrMeta.writeUInt16BE(TYPE_A, 0);
  rrMeta.writeUInt16BE(0x8001, 2); // IN + cache-flush
  rrMeta.writeUInt32BE(ttlSec, 4);
  rrMeta.writeUInt16BE(4, 8); // RDLENGTH = 4 bytes IPv4

  const rdata = Buffer.from(octets);
  return Buffer.concat([header, nameBuf, rrMeta, rdata]);
}

function parseMdnsQuestions(msg) {
  if (!Buffer.isBuffer(msg) || msg.length < 12) return [];
  const flags = msg.readUInt16BE(2);
  // Ignore responses (QR bit 1)
  if ((flags & 0x8000) !== 0) return [];

  const qdCount = msg.readUInt16BE(4);
  if (qdCount === 0 || qdCount > 32) return [];

  const questions = [];
  let offset = 12;
  for (let i = 0; i < qdCount; i++) {
    const decoded = decodeDnsName(msg, offset);
    if (!decoded) break;
    offset = decoded.nextOffset;
    if (offset + 4 > msg.length) break;
    const qtype = msg.readUInt16BE(offset);
    const qclass = msg.readUInt16BE(offset + 2) & 0x7fff;
    offset += 4;
    questions.push({ name: decoded.name, qtype, qclass });
  }
  return questions;
}

function createMdnsService({ enabled = true, getPrimaryIp }) {
  const hostLabel = sanitizeMdnsHostname(os.hostname());
  const hostDomain = `${hostLabel}.local`;
  const aliasDomain = 'lan-share.local';
  const supportedNames = new Set([hostDomain, aliasDomain]);

  let socket = null;
  let active = false;

  function getDomains() {
    return Array.from(supportedNames);
  }

  function start() {
    if (!enabled || socket) return;
    try {
      const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });

      sock.on('error', () => {
        active = false;
        try {
          sock.close();
        } catch (_) {}
        socket = null;
      });

      sock.on('message', (msg, rinfo) => {
        const questions = parseMdnsQuestions(msg);
        if (questions.length === 0) return;

        const ip = typeof getPrimaryIp === 'function' ? getPrimaryIp() : '';
        if (!ip || ip === '127.0.0.1') return;

        for (const q of questions) {
          if (q.qclass !== 1) continue;
          if (q.qtype !== TYPE_A && q.qtype !== TYPE_ANY) continue;
          if (!supportedNames.has(q.name)) continue;

          const packet = buildMdnsAResponse(q.name, ip);
          if (!packet) continue;
          try {
            sock.send(packet, 0, packet.length, MDNS_PORT, MDNS_MULTICAST_ADDR);
            if (rinfo && rinfo.port && rinfo.port !== MDNS_PORT) {
              sock.send(packet, 0, packet.length, rinfo.port, rinfo.address);
            }
          } catch (_) {}
        }
      });

      sock.bind(MDNS_PORT, '0.0.0.0', () => {
        try {
          sock.addMembership(MDNS_MULTICAST_ADDR);
          sock.setMulticastTTL(255);
          sock.setMulticastLoopback(true);
          active = true;
        } catch (_) {
          active = false;
        }
      });

      sock.unref?.();
      socket = sock;
    } catch (_) {
      socket = null;
      active = false;
    }
  }

  function stop() {
    active = false;
    if (socket) {
      try {
        socket.close();
      } catch (_) {}
      socket = null;
    }
  }

  return {
    hostDomain,
    aliasDomain,
    getDomains,
    isActive: () => active,
    start,
    stop
  };
}

module.exports = {
  sanitizeMdnsHostname,
  encodeDnsName,
  decodeDnsName,
  buildMdnsAResponse,
  parseMdnsQuestions,
  createMdnsService
};
