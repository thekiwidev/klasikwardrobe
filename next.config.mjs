/** @type {import('next').NextConfig} */

// Runtime ADMIN_SESSION_SECRET enforcement lives in instrumentation.js and src/lib/auth.js
// so next build does not require runtime secrets in CI/container/Netlify build environments.

const extraImageHosts = (process.env.NEXT_PUBLIC_IMAGE_HOSTS || '')
  .split(',')
  .map((host) => host.trim())
  .filter(Boolean)
  .map((hostname) => ({ protocol: 'https', hostname }));

const nextConfig = {
  ...(process.env.NEXT_OUTPUT_STANDALONE === 'true' ? { output: 'standalone' } : {}),
  experimental: {
    serverActions: {
      bodySizeLimit: '10mb',
    },
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**.public.blob.vercel-storage.com',
      },
      {
        protocol: 'https',
        hostname: '**.supabase.co',
      },
      ...extraImageHosts,
    ],
  },
};

export default nextConfig;
