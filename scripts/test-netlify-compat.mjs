import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { register } from '../instrumentation.js';
import { register as srcRegister } from '../src/instrumentation.js';
import { getAdminSessionSecret } from '../src/lib/auth.js';
import { getStorageStatus, uploadProductImage } from '../src/lib/storage.js';
import { normalizeOrigin, resolveSiteOrigin } from '../src/lib/requestOrigin.js';

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    console.log(`PASS: ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`FAIL: ${name}\n  ${err.message}`);
    failed += 1;
  }
}

async function withEnv(overrides, fn) {
  const prev = {};
  for (const key of Object.keys(overrides)) {
    prev[key] = process.env[key];
    if (overrides[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = overrides[key];
    }
  }
  try {
    return await fn();
  } finally {
    for (const key of Object.keys(overrides)) {
      if (prev[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = prev[key];
      }
    }
  }
}

await test('next.config.mjs loads without ADMIN_SESSION_SECRET and supports opt-in standalone output', async () => {
  await withEnv({ ADMIN_SESSION_SECRET: undefined, NEXT_OUTPUT_STANDALONE: undefined }, async () => {
    const configUrl = `${pathToFileURL(path.resolve(process.cwd(), 'next.config.mjs')).href}?t=${Date.now()}-a`;
    const mod = await import(configUrl);
    assert.ok(mod.default);
    assert.equal(mod.default.output, undefined);
    assert.equal(mod.default.experimental?.serverActions?.bodySizeLimit, '10mb');
    const hostnames = mod.default.images.remotePatterns.map((p) => p.hostname);
    assert.ok(hostnames.includes('**.supabase.co'));
    assert.ok(hostnames.includes('**.public.blob.vercel-storage.com'));
  });

  await withEnv({ ADMIN_SESSION_SECRET: undefined, NEXT_OUTPUT_STANDALONE: 'true' }, async () => {
    const configUrl = `${pathToFileURL(path.resolve(process.cwd(), 'next.config.mjs')).href}?t=${Date.now()}-b`;
    const mod = await import(configUrl);
    assert.equal(mod.default.output, 'standalone');
  });
});

await test('instrumentation.js throws fatally at runtime when ADMIN_SESSION_SECRET is missing or blank', async () => {
  await withEnv(
    { NEXT_RUNTIME: 'nodejs', NEXT_PHASE: 'phase-production-server', ADMIN_SESSION_SECRET: undefined },
    async () => {
      await assert.rejects(() => register(), /FATAL: ADMIN_SESSION_SECRET/);
    }
  );
  await withEnv(
    { NEXT_RUNTIME: 'nodejs', NEXT_PHASE: 'phase-production-server', ADMIN_SESSION_SECRET: '   ' },
    async () => {
      await assert.rejects(() => register(), /FATAL: ADMIN_SESSION_SECRET/);
    }
  );
});

await test('instrumentation.js allows build phase without ADMIN_SESSION_SECRET and passes runtime with secret', async () => {
  await withEnv(
    { NEXT_RUNTIME: 'nodejs', NEXT_PHASE: 'phase-production-build', ADMIN_SESSION_SECRET: undefined },
    async () => {
      await register();
    }
  );
  await withEnv(
    { NEXT_RUNTIME: 'nodejs', NEXT_PHASE: 'phase-production-server', ADMIN_SESSION_SECRET: 'test-runtime-secret-value' },
    async () => {
      await register();
    }
  );
  assert.equal(srcRegister, register);
});

await test('src/lib/auth.js refuses missing ADMIN_SESSION_SECRET', async () => {
  await withEnv({ ADMIN_SESSION_SECRET: undefined }, async () => {
    assert.throws(() => getAdminSessionSecret(), /ADMIN_SESSION_SECRET/);
  });
});

await test('src/lib/storage.js selects Supabase -> Vercel Blob -> local-fs (dev/opt-in) and blocks unconfigured prod writes', async () => {
  const supa = getStorageStatus({
    NODE_ENV: 'production',
    SUPABASE_STORAGE_BUCKET: 'product-images',
    NEXT_PUBLIC_SUPABASE_URL: 'https://demo.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
    BLOB_READ_WRITE_TOKEN: 'vercel_blob_token',
  });
  assert.equal(supa.provider, 'supabase-storage');
  assert.equal(supa.configured, true);

  const blob = getStorageStatus({
    NODE_ENV: 'production',
    BLOB_READ_WRITE_TOKEN: 'vercel_blob_token',
  });
  assert.equal(blob.provider, 'vercel-blob');
  assert.equal(blob.configured, true);

  const unconfiguredProd = getStorageStatus({ NODE_ENV: 'production' });
  assert.equal(unconfiguredProd.provider, 'unconfigured');
  assert.equal(unconfiguredProd.configured, false);

  const vpsLocal = getStorageStatus({ NODE_ENV: 'production', ALLOW_LOCAL_IMAGE_STORAGE: 'true' });
  assert.equal(vpsLocal.provider, 'local-fs');
  assert.equal(vpsLocal.configured, true);

  await withEnv(
    {
      NODE_ENV: 'production',
      SUPABASE_STORAGE_BUCKET: undefined,
      BLOB_READ_WRITE_TOKEN: undefined,
      PUBLIC_BLOB_READ_WRITE_TOKEN: undefined,
      ALLOW_LOCAL_IMAGE_STORAGE: undefined,
    },
    async () => {
      await assert.rejects(
        () => uploadProductImage(Buffer.from('img'), { fileName: 'tee.jpg', contentType: 'image/jpeg' }),
        /Cloud image storage is not configured/
      );
    }
  );
});

await test('src/lib/requestOrigin.js resolves site origin across proxies, platforms, and rejects 0.0.0.0', async () => {
  assert.equal(normalizeOrigin('http://0.0.0.0:3000'), null);
  assert.equal(normalizeOrigin('klasik.example.com/'), 'https://klasik.example.com');

  assert.equal(
    resolveSiteOrigin(null, 'http://0.0.0.0:3000/api/paystack/verify', {
      NEXT_PUBLIC_SITE_URL: 'https://shop.klasikwardrobe.com/',
    }),
    'https://shop.klasikwardrobe.com'
  );

  const proxyHeaders = new Headers({
    'x-forwarded-proto': 'https',
    'x-forwarded-host': 'klasik.up.railway.app',
  });
  assert.equal(
    resolveSiteOrigin(proxyHeaders, 'http://0.0.0.0:3000/api/paystack/verify', {}),
    'https://klasik.up.railway.app'
  );

  assert.equal(
    resolveSiteOrigin(null, null, { URL: 'https://klasik.netlify.app' }),
    'https://klasik.netlify.app'
  );
  assert.equal(
    resolveSiteOrigin(null, null, { RAILWAY_PUBLIC_DOMAIN: 'klasik-prod.up.railway.app' }),
    'https://klasik-prod.up.railway.app'
  );
  assert.equal(
    resolveSiteOrigin(null, 'http://0.0.0.0:3000', {}),
    'http://localhost:3000'
  );
});

await test('zero committed secrets, zero hardcoded Supabase fallbacks, and zero Vercel telemetry packages remain', async () => {
  const analyzeSrc = fs.readFileSync(path.resolve(process.cwd(), 'app/api/admin/analyze-product/route.js'), 'utf8');
  assert.doesNotMatch(analyzeSrc, /Buffer\.from\(['"][A-Za-z0-9+/=]{20,}['"],\s*['"]base64['"]\)/);

  const verifyLiveSrc = fs.readFileSync(path.resolve(process.cwd(), 'scripts/verify-live.mjs'), 'utf8');
  assert.match(verifyLiveSrc, /process\.env\.ADMIN_PASSPHRASE/);
  assert.doesNotMatch(verifyLiveSrc, /const PASSPHRASE\s*=\s*['"][^'"]+['"]/);

  for (const relPath of ['utils/supabase/client.js', 'utils/supabase/server.js', 'utils/supabase/admin.js']) {
    const src = fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
    assert.doesNotMatch(src, /LIVE_FALLBACK_URL|LIVE_FALLBACK_KEY|sb_publishable_/);
  }

  const pkg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8'));
  assert.equal(pkg.dependencies['@vercel/analytics'], undefined);
  assert.equal(pkg.dependencies['@vercel/speed-insights'], undefined);
  assert.ok(pkg.engines?.node);

  const layoutSrc = fs.readFileSync(path.resolve(process.cwd(), 'app/layout.jsx'), 'utf8');
  assert.doesNotMatch(layoutSrc, /@vercel\/analytics|@vercel\/speed-insights/);

  assert.equal(fs.existsSync(path.resolve(process.cwd(), 'gitpush.bat')), false);
  assert.equal(fs.existsSync(path.resolve(process.cwd(), 'Dockerfile')), true);
  assert.equal(fs.existsSync(path.resolve(process.cwd(), 'netlify.toml')), true);
});

console.log(`\nPlatform portability test summary: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
