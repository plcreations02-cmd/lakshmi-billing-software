import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@pl/shared', '@pl/ui'],
};

export default nextConfig;
