import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Keep development and production artifacts separate. Reusing one build
  // directory caused stale chunks when the dev server and a build overlapped.
  distDir: process.env.NODE_ENV === "development" ? ".next-dev" : ".next-prod",
};

export default nextConfig;
