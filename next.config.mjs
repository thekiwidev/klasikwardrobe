/** @type {import('next').NextConfig} */

// Runtime ADMIN_SESSION_SECRET enforcement lives in instrumentation.js and src/lib/auth.js
// so next build does not require runtime secrets in CI/Netlify build environments.

const nextConfig = {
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
    ],
  },
};

export default nextConfig;
