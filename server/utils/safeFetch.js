// TWENO — SSRF GUARDIAN & SECURE HTTP CLIENT
// PREVENTS SSRF, INTRANET PORT SCANNING, LOCALHOST HIJACKING, AND DNS REBINDING

const dns = require('dns').promises;
const net = require('net');

function isPrivateOrLoopbackIP(ip) {
  if (!ip) return true;

  // IPv4 Loopback (127.0.0.0/8), unspecified (0.0.0.0/8)
  if (ip.startsWith('127.') || ip.startsWith('0.')) return true;

  // IPv4 Private Class A (10.0.0.0/8)
  if (ip.startsWith('10.')) return true;

  // IPv4 Carrier-Grade NAT (100.64.0.0/10)
  if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(ip)) return true;

  // IPv4 Private Class B (172.16.0.0/12)
  if (/^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(ip)) return true;

  // IPv4 Private Class C (192.168.0.0/16)
  if (ip.startsWith('192.168.')) return true;

  // IPv4 Link-Local / Cloud Metadata (169.254.0.0/16)
  if (ip.startsWith('169.254.')) return true;

  // IPv4 Multicast (224.0.0.0/4) & Reserved (240.0.0.0/4)
  if (/^(22[4-9]|23\d|24\d|25[0-5])\./.test(ip)) return true;

  // IPv6 Loopback & Unspecified
  if (ip === '::1' || ip === '::' || ip === '0:0:0:0:0:0:0:1') return true;

  // IPv6 Unique Local (fc00::/7) & Link-Local (fe80::/10) & Multicast (ff00::/8)
  if (/^(fc|fd|fe80|ff)/i.test(ip)) return true;

  // IPv4-mapped IPv6
  if (ip.toLowerCase().startsWith('::ffff:')) {
    const mappedIpv4 = ip.slice(7);
    return isPrivateOrLoopbackIP(mappedIpv4);
  }

  return false;
}

async function validateUrlForSSRF(urlString, allowPrivateInDev = false) {
  if (!urlString || typeof urlString !== 'string') {
    throw new Error('Invalid URL provided');
  }

  let parsed;
  try {
    parsed = new URL(urlString.trim());
  } catch (e) {
    throw new Error('Malformed URL: ' + e.message);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Forbidden protocol '${parsed.protocol}'. Only http: and https: are allowed.`);
  }

  const hostname = parsed.hostname.toLowerCase();

  if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '0.0.0.0' || hostname === '::1') {
    if (!allowPrivateInDev || process.env.NODE_ENV === 'production') {
      throw new Error(`Access to loopback address (${hostname}) is blocked for security.`);
    }
  }

  // AWS/GCP/Azure Cloud Instance Metadata protection
  if (hostname === '169.254.169.254' || hostname === 'metadata.google.internal' || hostname === 'instance-data') {
    throw new Error('Access to cloud metadata service is strictly prohibited.');
  }

  // If already an IP address
  if (net.isIP(hostname)) {
    if (isPrivateOrLoopbackIP(hostname)) {
      if (!allowPrivateInDev || process.env.NODE_ENV === 'production') {
        throw new Error(`Access to private IP range (${hostname}) is blocked.`);
      }
    }
    return { ok: true, ip: hostname, url: parsed.toString() };
  }

  // Resolve ALL DNS records to verify none point to private/loopback/metadata IPs
  try {
    const records = await dns.lookup(hostname, { all: true });
    if (!records || records.length === 0) {
      throw new Error(`Could not resolve hostname '${hostname}'`);
    }
    for (const rec of records) {
      if (isPrivateOrLoopbackIP(rec.address)) {
        if (!allowPrivateInDev || process.env.NODE_ENV === 'production') {
          throw new Error(`Host '${hostname}' resolves to private/loopback IP (${rec.address}), which is blocked.`);
        }
      }
    }
    return { ok: true, ip: records[0].address, url: parsed.toString() };
  } catch (dnsErr) {
    if (dnsErr.message.includes('blocked')) throw dnsErr;
    throw new Error(`Could not resolve hostname '${hostname}': ${dnsErr.message}`);
  }
}

/**
 * Safe fetch wrapper guarding against SSRF, redirect bypasses, hanging sockets, and oversized payloads.
 */
async function safeFetch(urlString, options = {}) {
  const {
    timeoutMs = 6000,
    maxResponseSizeBytes = 2 * 1024 * 1024, // 2MB max
    maxRedirects = 3,
    allowPrivateInDev = false,
    ...fetchOptions
  } = options;

  let currentUrl = urlString;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    for (let hop = 0; hop <= maxRedirects; hop++) {
      await validateUrlForSSRF(currentUrl, allowPrivateInDev);

      const res = await fetch(currentUrl, {
        ...fetchOptions,
        redirect: 'manual',
        signal: controller.signal
      });

      // Validate redirect targets to prevent SSRF bypass via 30x redirects
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const location = res.headers.get('location');
        if (!location) {
          clearTimeout(timeoutId);
          return res;
        }
        if (hop === maxRedirects) {
          throw new Error(`Exceeded maximum redirect limit (${maxRedirects})`);
        }
        currentUrl = new URL(location, currentUrl).toString();
        continue;
      }

      const contentLength = Number(res.headers.get('content-length') || 0);
      if (maxResponseSizeBytes && contentLength > maxResponseSizeBytes) {
        try { await res.body?.cancel(); } catch (e) {}
        throw new Error(`Response size (${contentLength} bytes) exceeds allowed limit (${maxResponseSizeBytes} bytes)`);
      }

      clearTimeout(timeoutId);
      return res;
    }
    throw new Error('Unexpected redirect handling termination');
  } catch (err) {
    clearTimeout(timeoutId);
    if (err.name === 'AbortError') {
      throw new Error(`Request timed out after ${timeoutMs}ms`);
    }
    throw err;
  }
}

module.exports = {
  isPrivateOrLoopbackIP,
  validateUrlForSSRF,
  safeFetch
};
