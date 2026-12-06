import type { NextConfig } from 'next';

// KINELIGHT_EXPORT=1 builds plain static files (used by the Mac app); otherwise the normal dev/server build.
const nextConfig: NextConfig = process.env.KINELIGHT_EXPORT ? { output: 'export' } : {};

export default nextConfig;
