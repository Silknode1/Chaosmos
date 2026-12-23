import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ['@chaosmos/contracts', '@chaosmos/orchestration', '@chaosmos/telemetry'],
  poweredByHeader: false,
  devIndicators: false,
  experimental: {
    agentUpgrade: 'security',
  },
  async redirects() {
    return [{ source: '/', destination: '/overview', permanent: false }];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'same-origin' },
        ],
      },
    ];
  },
};

export default nextConfig;
