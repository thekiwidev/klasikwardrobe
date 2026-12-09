function isInternalBindHost(hostname) {
  const lower = (hostname || '').toLowerCase();
  return lower === '0.0.0.0' || lower === '::' || lower === '[::]';
}

export function normalizeOrigin(rawValue) {
  const trimmed = rawValue?.trim();
  if (!trimmed) return null;

  const hasProtocol = /^https?:\/\//i.test(trimmed);
  const isLocalHost = /^(localhost|127\.0\.0\.1)(:|\/|$)/i.test(trimmed);
  const candidate = hasProtocol ? trimmed : `${isLocalHost ? 'http' : 'https'}://${trimmed}`;

  try {
    const parsed = new URL(candidate);
    if (isInternalBindHost(parsed.hostname)) {
      return null;
    }
    return parsed.origin.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

function readHeader(headerStore, name) {
  if (!headerStore) return '';
  if (typeof headerStore.get === 'function') {
    return headerStore.get(name) || '';
  }
  return headerStore[name] || headerStore[name.toLowerCase()] || '';
}

export function resolveSiteOrigin(headerStore = null, fallbackRequestUrl = null, env = process.env) {
  // 1. Explicit site URL override
  const explicitOrigin =
    normalizeOrigin(env.NEXT_PUBLIC_SITE_URL) ||
    normalizeOrigin(env.SITE_URL);
  if (explicitOrigin) return explicitOrigin;

  // 2. Proxy / Host request headers (works behind Netlify, Vercel, Railway, Render, Fly, Nginx, AWS ALB)
  const forwardedHost = readHeader(headerStore, 'x-forwarded-host').split(',')[0]?.trim();
  const host = forwardedHost || readHeader(headerStore, 'host').split(',')[0]?.trim();
  if (host) {
    const forwardedProto = readHeader(headerStore, 'x-forwarded-proto').split(',')[0]?.trim().toLowerCase();
    const proto =
      forwardedProto === 'http' || forwardedProto === 'https'
        ? forwardedProto
        : /^(localhost|127\.0\.0\.1)(:|$)/i.test(host)
          ? 'http'
          : 'https';
    const headerOrigin = normalizeOrigin(`${proto}://${host}`);
    if (headerOrigin) return headerOrigin;
  }

  // 3. Platform auto-injected URL fallbacks
  const platformCandidates = [
    env.NEXT_PUBLIC_VERCEL_URL,
    env.VERCEL_URL,
    env.URL,
    env.DEPLOY_PRIME_URL,
    env.RAILWAY_PUBLIC_DOMAIN,
    env.RENDER_EXTERNAL_URL,
  ];
  for (const candidate of platformCandidates) {
    const normalized = normalizeOrigin(candidate);
    if (normalized) return normalized;
  }

  // 4. Request URL fallback (only if not internal bind address like 0.0.0.0)
  const requestOrigin = normalizeOrigin(fallbackRequestUrl);
  if (requestOrigin) return requestOrigin;

  return 'http://localhost:3000';
}
