export interface RemoteFallbackSafetyResult {
  allowed: boolean;
  reason?: string;
}

const SENSITIVE_QUERY_PARAM_RE =
  /(?:^|[_-])(token|access[_-]?token|auth|api[_-]?key|key|secret|sig|signature|session|sid|jwt|password|passwd|credential|x-amz-signature|x-goog-signature)(?:$|[_-])/i;

const PRIVATE_HOST_SUFFIXES = [
  ".localhost",
  ".local",
  ".internal",
  ".lan",
  ".home",
  ".corp",
  ".intranet",
];

function isPrivateIpv4(host: string): boolean {
  const parts = host.split(".");
  if (parts.length !== 4 || !parts.every((part) => /^\d+$/.test(part))) {
    return false;
  }
  const octets = parts.map((part) => Number(part));
  if (octets.some((octet) => octet < 0 || octet > 255)) {
    return false;
  }
  const [a, b] = octets;
  if (a === 0 || a === 10 || a === 127) {
    return true;
  }
  if (a === 169 && b === 254) {
    return true;
  }
  if (a === 172 && b >= 16 && b <= 31) {
    return true;
  }
  if (a === 192 && b === 168) {
    return true;
  }
  if (a === 100 && b >= 64 && b <= 127) {
    return true;
  }
  return false;
}

function isPrivateIpv6(hostname: string): boolean {
  const unbracketed = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!unbracketed.includes(":")) {
    return false;
  }
  if (unbracketed === "::1" || unbracketed === "::" || unbracketed === "0:0:0:0:0:0:0:1") {
    return true;
  }
  if (/^(?:fc|fd)[0-9a-f]{2}:/i.test(unbracketed) || /^fe[89ab][0-9a-f]:/i.test(unbracketed)) {
    return true;
  }
  const v4Mapped = unbracketed.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (v4Mapped?.[1]) {
    return isPrivateIpv4(v4Mapped[1]);
  }
  const v4MappedHex = unbracketed.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
  if (v4MappedHex?.[1] && v4MappedHex?.[2]) {
    const hi = Number.parseInt(v4MappedHex[1], 16);
    const lo = Number.parseInt(v4MappedHex[2], 16);
    const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
    return isPrivateIpv4(ipv4);
  }
  return false;
}

export function isSafeForRemoteFallback(rawUrl: string | URL): RemoteFallbackSafetyResult {
  let parsed: URL;
  try {
    parsed = rawUrl instanceof URL ? rawUrl : new URL(rawUrl);
  } catch {
    return { allowed: false, reason: "Invalid URL" };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { allowed: false, reason: `Unsupported protocol: ${parsed.protocol}` };
  }

  if (parsed.username || parsed.password) {
    return { allowed: false, reason: "URL contains embedded credentials" };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname) {
    return { allowed: false, reason: "Missing hostname" };
  }

  if (hostname === "localhost" || PRIVATE_HOST_SUFFIXES.some((suffix) => hostname.endsWith(suffix))) {
    return { allowed: false, reason: `Local or private hostname: ${hostname}` };
  }

  if (isPrivateIpv6(hostname)) {
    return { allowed: false, reason: `Private or loopback IPv6 address: ${hostname}` };
  }

  if (isPrivateIpv4(hostname)) {
    return { allowed: false, reason: `Private or loopback IPv4 address: ${hostname}` };
  }

  if (!hostname.includes(".") && !hostname.startsWith("[")) {
    return { allowed: false, reason: `Single-label internal hostname: ${hostname}` };
  }

  for (const key of parsed.searchParams.keys()) {
    if (SENSITIVE_QUERY_PARAM_RE.test(key)) {
      return { allowed: false, reason: `URL contains sensitive query parameter: ${key}` };
    }
  }

  return { allowed: true };
}

export function normalizeUrl(input: string): URL {
  try {
    return new URL(input);
  } catch {
    throw new Error(`Invalid URL: ${input}`);
  }
}

export function sanitizeFilename(input: string): string {
  return input.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "document";
}

