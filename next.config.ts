import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // Dev only: lets a second browser session on 127.0.0.1 act as another trip member.
  allowedDevOrigins: ["127.0.0.1"],
  // Trip screens load live data in the browser (Supabase Realtime), so they aren't
  // "instant" by design. Only validate segments that opt in with `export const instant`.
  experimental: {
    instantInsights: { validationLevel: "manual-warning" },
  },
  partialPrefetching: true,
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
