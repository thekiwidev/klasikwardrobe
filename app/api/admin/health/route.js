import { NextResponse } from 'next/server.js';
import { cookies } from 'next/headers.js';
import { verifyAdminSessionToken, verifyAdminPassphrase } from '../../../../src/lib/auth.js';
import { getRedis, REDIS_HASH_KEY, parseRedisProduct } from '../../../../src/lib/db.js';
import { getAnalyticsMetrics } from '../../../../src/lib/analytics.js';
import { getStorageStatus } from '../../../../src/lib/storage.js';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

async function isAuthorized(request) {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get('admin_auth')?.value;
    if (token && verifyAdminSessionToken(token)) return true;
  } catch {}

  const authHeader = request.headers.get('authorization') || '';
  if (authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (verifyAdminSessionToken(bearer) || verifyAdminPassphrase(bearer)) {
      return true;
    }
  }

  const passphraseHeader = request.headers.get('x-admin-passphrase');
  if (passphraseHeader && verifyAdminPassphrase(passphraseHeader)) {
    return true;
  }

  return false;
}

export async function GET(request) {
  const authorized = await isAuthorized(request);
  if (!authorized) {
    return NextResponse.json(
      { success: false, error: 'Unauthorized: Admin authentication required.' },
      { status: 401 }
    );
  }

  let redisConnected = false;
  let productCount = 0;
  let newestUpdatedAt = 0;
  let legacyImageProductsCount = 0;

  try {
    const redis = getRedis();
    if (redis) {
      const pingRes = await redis.ping();
      if (pingRes === 'PONG' || pingRes) {
        redisConnected = true;
        const count = await redis.hlen(REDIS_HASH_KEY);
        productCount = Number(count || 0);

        const allValues = await redis.hvals(REDIS_HASH_KEY);
        if (Array.isArray(allValues)) {
          const hasInvalidUrl = (url) => {
            if (!url || typeof url !== 'string') return false;
            const lower = url.trim().toLowerCase();
            return lower.startsWith('data:') || lower.startsWith('blob:');
          };

          for (const raw of allValues) {
            const prod = parseRedisProduct(raw);
            if (!prod) continue;

            const isLegacy = 
              hasInvalidUrl(prod.image) ||
              hasInvalidUrl(prod.fallbackImage) ||
              (Array.isArray(prod.gallery) && prod.gallery.some(hasInvalidUrl)) ||
              (Array.isArray(prod.colors) && prod.colors.some((c) => c && hasInvalidUrl(c.image)));

            if (isLegacy) {
              legacyImageProductsCount++;
            }

            if (prod.updatedAt) {
              const time = new Date(prod.updatedAt).getTime();
              if (!isNaN(time) && time > newestUpdatedAt) {
                newestUpdatedAt = time;
              }
            }
          }
        }
      }
    }
  } catch (err) {
    redisConnected = false;
  }

  let analytics = null;
  if (redisConnected) {
    try {
      const metrics = await getAnalyticsMetrics();
      analytics = {
        totalVisitors: metrics.totalVisitors,
        todayVisitors: metrics.todayVisitors,
        totalPageViews: metrics.totalPageViews,
        todayPageViews: metrics.todayPageViews,
        onlineNow: metrics.onlineNow,
      };
    } catch (err) {
      analytics = { error: err.message || 'Analytics unavailable' };
    }
  }

  const storageStatus = getStorageStatus();
  const blobEnvPresent = storageStatus.vercelBlobConfigured || storageStatus.supabaseConfigured;

  const platform = process.env.VERCEL
    ? 'vercel'
    : process.env.NETLIFY
      ? 'netlify'
      : process.env.RAILWAY_ENVIRONMENT
        ? 'railway'
        : process.env.RENDER
          ? 'render'
          : process.env.FLY_APP_NAME
            ? 'fly'
            : process.env.AWS_EXECUTION_ENV
              ? 'aws'
              : 'node';

  const deployEnv =
    process.env.VERCEL_ENV ||
    process.env.CONTEXT ||
    process.env.RAILWAY_ENVIRONMENT ||
    (process.env.NODE_ENV === 'production' ? 'production' : 'development');

  return NextResponse.json({
    redisConnected,
    productCount,
    newestUpdatedAt,
    legacyImageProductsCount,
    productsWithLegacyImages: legacyImageProductsCount,
    invalidImageProductsCount: legacyImageProductsCount,
    blobEnvPresent,
    storageConfigured: storageStatus.configured,
    storageProvider: storageStatus.provider,
    platform,
    deployEnv,
    vercelEnv: deployEnv,
    VERCEL_ENV: deployEnv,
    analytics,
  });
}
