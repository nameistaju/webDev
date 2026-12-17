import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';

export class CompanionSecurityError extends Error {
  readonly code: string;
  readonly httpStatus: number;

  constructor(code: string, message: string, httpStatus = 400) {
    super(message);
    this.name = 'CompanionSecurityError';
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export function constantTimeTokenEquals(expected: string, actual: string): boolean {
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(actual, 'utf8');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function extractBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader) return null;
  const match = /^Bearer\s+([^\s]+)$/i.exec(authHeader.trim());
  return match?.[1] ?? null;
}

export function isAllowedExtensionOrigin(origin: string | undefined): boolean {
  if (origin === undefined) return true; // Non-CORS local service worker / Node client authenticated with bearer token
  if (!origin.trim()) return false;
  try {
    const parsed = new URL(origin);
    return parsed.protocol === 'chrome-extension:';
  } catch {
    return false;
  }
}

function normalizeIpv4Int(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    const num = Number(part);
    if (num < 0 || num > 255) return null;
    value = (value << 8) | num;
  }
  return value >>> 0;
}

export function isPrivateOrReservedIp(ipRaw: string): boolean {
  const trimmed =
    ipRaw
      .trim()
      .replace(/^\[|\]$/g, '')
      .split('%')[0] ?? '';
  const ipVersion = net.isIP(trimmed);
  if (ipVersion === 0) return false;

  if (ipVersion === 4) {
    const num = normalizeIpv4Int(trimmed);
    if (num === null) return true;
    const first = (num >>> 24) & 0xff;
    const second = (num >>> 16) & 0xff;

    if (first === 0) return true; // 0.0.0.0/8 "this network"
    if (first === 10) return true; // 10.0.0.0/8 RFC1918
    if (first === 100 && second >= 64 && second <= 127) return true; // 100.64.0.0/10 CGNAT
    if (first === 127) return true; // 127.0.0.0/8 loopback
    if (first === 169 && second === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
    if (first === 172 && second >= 16 && second <= 31) return true; // 172.16.0.0/12 RFC1918
    if (first === 192 && second === 168) return true; // 192.168.0.0/16 RFC1918
    if (first === 192 && second === 0 && ((num >>> 8) & 0xff) === 0) return true; // 192.0.0.0/24
    if (first === 192 && second === 0 && ((num >>> 8) & 0xff) === 2) return true; // TEST-NET-1
    if (first === 198 && (second === 18 || second === 19)) return true; // Benchmarking
    if (first >= 224) return true; // Multicast & reserved
    return false;
  }

  const lower = trimmed.toLowerCase();
  if (lower === '::' || lower === '::1') return true;
  if (lower.startsWith('::ffff:')) {
    const embedded = lower.slice('::ffff:'.length);
    return isPrivateOrReservedIp(embedded);
  }
  if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // fc00::/7 Unique Local
  if (/^fe[89ab][0-9a-f]:/i.test(lower)) return true; // fe80::/10 Link-local
  if (lower.startsWith('ff')) return true; // Multicast
  return false;
}

export function isRestrictedHostname(hostnameRaw: string): boolean {
  const host = hostnameRaw
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.arpa')
  ) {
    return true;
  }
  return isPrivateOrReservedIp(host);
}

export function parseAndValidateUrlSyntax(rawUrl: string): URL {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) {
    throw new CompanionSecurityError('INVALID_URL', 'URL must be between 1 and 2048 characters.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new CompanionSecurityError('INVALID_URL', 'Invalid URL format.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new CompanionSecurityError(
      'UNSUPPORTED_PROTOCOL',
      `Unsupported URL scheme "${parsed.protocol}". Only http: and https: are allowed.`,
    );
  }

  if (parsed.username || parsed.password) {
    throw new CompanionSecurityError(
      'CREDENTIALS_NOT_ALLOWED',
      'Embedded username/password credentials in URLs are not permitted.',
    );
  }

  return parsed;
}

export type DnsLookupFn = (
  hostname: string,
) => Promise<readonly { readonly address: string; readonly family: number }[]>;

const defaultDnsLookup: DnsLookupFn = async (hostname) => {
  const results = await dns.lookup(hostname, { all: true });
  return results;
};

export interface ValidatedNetworkTarget {
  readonly url: URL;
  readonly resolvedAddresses: readonly { readonly address: string; readonly family: number }[];
  readonly allowPrivateNetworks: boolean;
}

export async function validateNetworkDestinationWithIps(
  rawUrl: string,
  options?: {
    readonly allowPrivateNetworks?: boolean;
    readonly dnsLookup?: DnsLookupFn;
  },
): Promise<ValidatedNetworkTarget> {
  const parsed = parseAndValidateUrlSyntax(rawUrl);
  const allowPrivate = Boolean(options?.allowPrivateNetworks);
  const hostname = parsed.hostname.replace(/^\[|\]$/g, '');

  if (!allowPrivate && isRestrictedHostname(hostname)) {
    throw new CompanionSecurityError(
      'PRIVATE_NETWORK_BLOCKED',
      `Access to local/private network destination "${hostname}" is blocked by default. Enable local development access explicitly only for trusted local targets.`,
      403,
    );
  }

  let resolvedAddresses: readonly { readonly address: string; readonly family: number }[] = [];
  const literalIpFamily = net.isIP(hostname);
  if (literalIpFamily !== 0) {
    resolvedAddresses = [{ address: hostname, family: literalIpFamily }];
  } else if (!allowPrivate) {
    const lookup = options?.dnsLookup ?? defaultDnsLookup;
    let addresses: readonly { readonly address: string; readonly family: number }[];
    try {
      addresses = await lookup(hostname);
    } catch {
      throw new CompanionSecurityError(
        'DNS_RESOLUTION_FAILED',
        `Unable to resolve hostname "${hostname}".`,
        400,
      );
    }
    if (addresses.length === 0) {
      throw new CompanionSecurityError(
        'DNS_RESOLUTION_FAILED',
        `No DNS records found for "${hostname}".`,
        400,
      );
    }
    for (const record of addresses) {
      if (isPrivateOrReservedIp(record.address)) {
        throw new CompanionSecurityError(
          'DNS_REBINDING_BLOCKED',
          `Hostname "${hostname}" resolved to restricted private/loopback IP "${record.address}" and was blocked.`,
          403,
        );
      }
    }
    resolvedAddresses = addresses;
  }

  return {
    url: parsed,
    resolvedAddresses,
    allowPrivateNetworks: allowPrivate,
  };
}

export async function validateNetworkDestination(
  rawUrl: string,
  options?: {
    readonly allowPrivateNetworks?: boolean;
    readonly dnsLookup?: DnsLookupFn;
  },
): Promise<URL> {
  const validated = await validateNetworkDestinationWithIps(rawUrl, options);
  return validated.url;
}

export interface PinnedHttpResponse {
  readonly statusCode: number;
  readonly statusMessage: string;
  readonly headers: Record<string, string>;
  readonly body: Buffer;
}

export async function pinnedHttpFetch(
  target: ValidatedNetworkTarget,
  options?: {
    readonly method?: string;
    readonly headers?: Record<string, string>;
    readonly postData?: Buffer | string;
    readonly timeoutMs?: number;
    readonly maxBytes?: number;
    readonly signal?: AbortSignal;
  },
): Promise<PinnedHttpResponse> {
  const parsed = target.url;
  const timeoutMs = options?.timeoutMs ?? 12_000;
  const maxBytes = options?.maxBytes ?? 15 * 1024 * 1024;
  const pinnedRecord = target.resolvedAddresses[0];
  const reqHeaders: Record<string, string> = {
    ...(options?.headers ?? {}),
    Host: parsed.host,
    'Accept-Encoding': 'identity',
  };
  delete reqHeaders['content-length'];
  delete reqHeaders['Content-Length'];
  if (options?.postData !== undefined) {
    reqHeaders['Content-Length'] = String(
      Buffer.isBuffer(options.postData)
        ? options.postData.byteLength
        : Buffer.byteLength(options.postData),
    );
  }

  return new Promise<PinnedHttpResponse>((resolve, reject) => {
    const client = parsed.protocol === 'https:' ? https : http;
    let settled = false;

    const finishError = (err: unknown) => {
      if (settled) return;
      settled = true;
      reject(err instanceof Error ? err : new Error(String(err)));
    };

    const req = client.request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname.replace(/^\[|\]$/g, ''),
        port: parsed.port ? Number(parsed.port) : parsed.protocol === 'https:' ? 443 : 80,
        path: `${parsed.pathname}${parsed.search}`,
        method: options?.method ?? 'GET',
        headers: reqHeaders,
        ...(parsed.protocol === 'https:'
          ? { servername: parsed.hostname.replace(/^\[|\]$/g, '') }
          : {}),
        ...(!target.allowPrivateNetworks && pinnedRecord
          ? {
              lookup: (_host, lookupOpts, cb) => {
                if (typeof lookupOpts === 'object' && lookupOpts?.all) {
                  cb(null, [{ address: pinnedRecord.address, family: pinnedRecord.family }]);
                  return;
                }
                cb(null, pinnedRecord.address, pinnedRecord.family);
              },
            }
          : {}),
      },
      (res) => {
        const declaredLength = Number(res.headers['content-length'] ?? '0');
        if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
          req.destroy();
          finishError(
            new CompanionSecurityError(
              'PAYLOAD_TOO_LARGE',
              `Remote payload exceeds ${maxBytes} byte limit (${declaredLength} bytes).`,
              413,
            ),
          );
          return;
        }

        const chunks: Buffer[] = [];
        let total = 0;
        res.on('data', (chunk: Buffer | Uint8Array) => {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          total += buf.byteLength;
          if (total > maxBytes) {
            req.destroy();
            finishError(
              new CompanionSecurityError(
                'PAYLOAD_TOO_LARGE',
                `Remote payload exceeded ${maxBytes} byte limit.`,
                413,
              ),
            );
            return;
          }
          chunks.push(buf);
        });
        res.on('end', () => {
          if (settled) return;
          settled = true;
          const flatHeaders: Record<string, string> = {};
          for (const [k, v] of Object.entries(res.headers)) {
            if (typeof v === 'string') {
              flatHeaders[k] = v;
            } else if (Array.isArray(v)) {
              flatHeaders[k] = v.join(', ');
            }
          }
          resolve({
            statusCode: res.statusCode ?? 200,
            statusMessage: res.statusMessage ?? '',
            headers: flatHeaders,
            body: Buffer.concat(chunks),
          });
        });
        res.on('error', finishError);
      },
    );

    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`Pinned request timed out after ${timeoutMs}ms`));
    });
    req.on('error', finishError);

    if (options?.signal) {
      if (options.signal.aborted) {
        req.destroy(new DOMException('Cancelled', 'AbortError'));
        return;
      }
      const onAbort = () => req.destroy(new DOMException('Cancelled', 'AbortError'));
      options.signal.addEventListener('abort', onAbort, { once: true });
      req.on('close', () => options.signal?.removeEventListener('abort', onAbort));
    }

    if (options?.postData !== undefined) {
      req.write(options.postData);
    }
    req.end();
  });
}

export function sanitizeFolderSlug(rawName: string, fallback = 'cloned-website'): string {
  const cleaned = rawName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || fallback;
}

export async function resolveApprovedOutputDirectory(
  approvedRootDir: string,
  requestedDir?: string,
  projectFolderName = 'cloned-website',
): Promise<string> {
  const rootResolved = path.resolve(approvedRootDir);
  await fs.mkdir(rootResolved, { recursive: true });
  const rootReal = await fs.realpath(rootResolved);

  const safeFolder = sanitizeFolderSlug(projectFolderName, 'cloned-website');
  let targetCandidate: string;
  if (!requestedDir || !requestedDir.trim()) {
    targetCandidate = path.join(rootReal, safeFolder);
  } else {
    if (requestedDir.includes('\0')) {
      throw new CompanionSecurityError(
        'PATH_TRAVERSAL_BLOCKED',
        'Invalid null byte in output path.',
        403,
      );
    }
    const rawTarget = path.isAbsolute(requestedDir)
      ? path.resolve(requestedDir)
      : path.resolve(rootReal, requestedDir);
    const relFromRoot = path.relative(rootReal, rawTarget);
    if (relFromRoot.startsWith('..') || path.isAbsolute(relFromRoot)) {
      throw new CompanionSecurityError(
        'OUTPUT_OUTSIDE_APPROVED_ROOT',
        `Output directory "${requestedDir}" must stay inside approved directory "${rootReal}".`,
        403,
      );
    }
    targetCandidate = rawTarget;
  }

  await fs.mkdir(targetCandidate, { recursive: true });
  const targetReal = await fs.realpath(targetCandidate);
  const finalRel = path.relative(rootReal, targetReal);
  if (finalRel.startsWith('..') || path.isAbsolute(finalRel)) {
    throw new CompanionSecurityError(
      'SYMLINK_ESCAPE_BLOCKED',
      'Resolved output path escaped approved directory via symlink.',
      403,
    );
  }

  return targetReal;
}

const SAFE_REL_PATH_RE = /^[a-zA-Z0-9._-]+(?:\/[a-zA-Z0-9._-]+)*$/;

export function resolveSafeProjectFilePath(projectRootDir: string, relativePath: string): string {
  if (!relativePath || relativePath.includes('\0')) {
    throw new CompanionSecurityError(
      'INVALID_FILE_PATH',
      'Invalid empty or null relative path.',
      400,
    );
  }
  const forward = relativePath.replaceAll('\\', '/').replace(/^\/+/, '');
  if (
    !SAFE_REL_PATH_RE.test(forward) ||
    forward.split('/').some((seg) => seg === '..' || seg === '.')
  ) {
    throw new CompanionSecurityError(
      'PATH_TRAVERSAL_BLOCKED',
      `Unsafe project relative path "${relativePath}" blocked.`,
      403,
    );
  }

  const rootResolved = path.resolve(projectRootDir);
  const full = path.resolve(rootResolved, forward);
  const rel = path.relative(rootResolved, full);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new CompanionSecurityError(
      'PATH_TRAVERSAL_BLOCKED',
      `File path "${relativePath}" escaped project directory.`,
      403,
    );
  }
  return full;
}
