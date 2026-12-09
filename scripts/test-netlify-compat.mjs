import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { register } from '../instrumentation.js';
import { register as srcRegister } from '../src/instrumentation.js';
import { getAdminSessionSecret } from '../src/lib/auth.js';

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

await test('next.config.mjs loads without ADMIN_SESSION_SECRET set', async () => {
  await withEnv({ ADMIN_SESSION_SECRET: undefined }, async () => {
    const configUrl = `${pathToFileURL(path.resolve(process.cwd(), 'next.config.mjs')).href}?t=${Date.now()}`;
    const mod = await import(configUrl);
    assert.ok(mod.default);
    assert.equal(mod.default.experimental?.serverActions?.bodySizeLimit, '10mb');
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

await test('upload route treats both VERCEL and NETLIFY as serverless', async () => {
  const src = fs.readFileSync(path.resolve(process.cwd(), 'app/api/admin/upload/route.js'), 'utf8');
  assert.match(src, /process\.env\.VERCEL\s*\|\|\s*process\.env\.NETLIFY/);
  assert.doesNotMatch(src, /if\s*\(\s*!process\.env\.VERCEL\s*\)/);
});

await test('paystack action includes Netlify URL and DEPLOY_PRIME_URL fallbacks', async () => {
  const src = fs.readFileSync(path.resolve(process.cwd(), 'app/actions/paystack.js'), 'utf8');
  assert.match(src, /process\.env\.URL/);
  assert.match(src, /process\.env\.DEPLOY_PRIME_URL/);
});

await test('health route checks Netlify CONTEXT/NETLIFY and layout gates Vercel telemetry', async () => {
  const healthSrc = fs.readFileSync(path.resolve(process.cwd(), 'app/api/admin/health/route.js'), 'utf8');
  assert.match(healthSrc, /process\.env\.CONTEXT/);
  assert.match(healthSrc, /process\.env\.NETLIFY/);

  const layoutSrc = fs.readFileSync(path.resolve(process.cwd(), 'app/layout.jsx'), 'utf8');
  assert.match(layoutSrc, /Boolean\(process\.env\.VERCEL\)/);
  assert.match(layoutSrc, /\{isVercel && <SpeedInsights \/>\}/);
  assert.match(layoutSrc, /\{isVercel && <Analytics \/>\}/);
});

console.log(`\nNetlify compat test summary: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
