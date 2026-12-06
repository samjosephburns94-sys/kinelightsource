import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every page here is per-user (licences, sign-in), so plain dynamic rendering.
  poweredByHeader: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
